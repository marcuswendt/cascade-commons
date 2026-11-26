import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  bearing, decodePolyline, dedupePanos, haversine, imageKey, parseFovs, resample, shotsFor, sidesOf, type PanoHit,
} from '../lib/streetview-geo.ts';
import { DiskCache, GoogleError, mapsKey, metadata, routePath, staticImage, type Fetch } from '../lib/streetview-google.ts';

const SECRET = 'AIzaFAKEKEY_never_print';
const tmp = () => new DiskCache(mkdtempSync(join(tmpdir(), 'svcache-')));

// A straight 200 m line due south along roughly Mare Street's longitude.
const A = { lat: 51.5460, lng: -0.0555 };
const B = { lat: A.lat - 200 / 111_195, lng: A.lng };

function fakeGoogle(opts: { routesStatus?: number } = {}) {
  const calls: string[] = [];
  const fetch: Fetch = async (url, init) => {
    calls.push(url.split('?')[0]);
    const res = (status: number, body: any, type = 'application/json') => ({
      ok: status < 400, status, headers: { get: (n: string) => (n.toLowerCase() === 'content-type' ? type : null) },
      json: async () => body, arrayBuffer: async () => (body as Uint8Array).buffer,
    });
    if (url.includes('routes.googleapis.com')) {
      if (opts.routesStatus) return res(opts.routesStatus, {});
      expect(init?.headers?.['X-Goog-Api-Key']).toBe(SECRET);
      return res(200, { routes: [{ legs: [{ steps: [{ polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' } }] }] }] });
    }
    if (url.includes('/directions/json')) return res(200, { status: 'OK', routes: [{ legs: [{ steps: [{ polyline: { points: '_p~iF~ps|U_ulLnnqC' } }] }] }] });
    const q = new URL(url).searchParams;
    if (url.includes('/streetview/metadata')) {
      const [lat, lng] = q.get('location')!.split(',').map(Number);
      // a panorama every ~25 m: samples 10 m apart share them
      const bucket = Math.round(((A.lat - lat) * 111_195) / 25);
      return res(200, { status: 'OK', pano_id: `P${bucket}`, location: { lat: A.lat - (bucket * 25) / 111_195, lng }, date: '2025-06', copyright: '© Google' });
    }
    if (url.includes('/maps/api/streetview')) {
      expect(q.get('return_error_code')).toBe('true');
      if (q.get('pano') === 'BAD') return res(404, {});
      return res(200, new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]), 'image/jpeg');
    }
    throw new Error('unexpected url');
  };
  return { fetch, calls };
}

describe('geometry', () => {
  test('resample every 10 m on a 200 m line, bearing due south', () => {
    expect(Math.round(haversine(A, B))).toBe(200);
    const s = resample([A, B], 10);
    expect(s.length).toBe(21);
    expect(s[20].distance_m).toBeCloseTo(200, 0);
    for (const p of s) expect(p.bearing).toBeCloseTo(180, 1);
  });
  test('headings perpendicular: travelling south, left looks east, right looks west', () => {
    const panos = dedupePanos([{ sample: { ...A, seq: 0, distance_m: 0, bearing: 180 }, pano_id: 'X', location: A, date: null }]);
    const shots = shotsFor(panos, sidesOf('both'), parseFovs('30, 60'), 8, '640x640');
    expect(shots.map((s) => [s.side, s.fov, s.heading])).toEqual([['left', 30, 90], ['left', 60, 90], ['right', 30, 270], ['right', 60, 270]]);
    expect(shotsFor(panos, sidesOf('left'), [30], 8, '640x640').length).toBe(1);
    expect(() => sidesOf('up')).toThrow();
  });
  test('dedupe keeps route order and distance of first sight', () => {
    const s = resample([A, B], 10);
    const hits: PanoHit[] = s.map((x) => ({ sample: x, pano_id: `P${Math.floor(x.distance_m / 25)}`, location: x, date: null }));
    const panos = dedupePanos(hits);
    expect(panos.map((p) => p.pano_id)).toEqual(['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8']);
    expect(panos[1].distance_m).toBe(30);
    expect(panos[3].bearing).toBeCloseTo(180, 0);
  });
  test('polyline decode matches Google\'s worked example', () => {
    const p = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(p).toEqual([{ lat: 38.5, lng: -120.2 }, { lat: 40.7, lng: -120.95 }, { lat: 43.252, lng: -126.453 }]);
    expect(bearing({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(90, 5);
  });
  test('image key carries pano, heading, fov, pitch and size', () => {
    expect(imageKey({ pano_id: 'ab/c', heading: 90, fov: 30, pitch: 8, size: '640x640' })).toBe('ab-c/h90.00_f30_p8_640x640.jpg');
  });
});

describe('google, with a fake', () => {
  test('route: Routes API, cached on the second call', async () => {
    const g = fakeGoogle(), cache = tmp();
    const r1 = await routePath(cache, g.fetch, () => SECRET, [A, B], 'walking');
    expect(r1.api).toBe('routes');
    expect(r1.path.length).toBe(2);
    const r2 = await routePath(cache, g.fetch, () => { throw new Error('key read on a cache hit'); }, [A, B], 'walking');
    expect(r2.cached).toBe(true);
    expect(g.calls.length).toBe(1);
  });
  test('route: 403 from Routes falls back to Directions', async () => {
    const g = fakeGoogle({ routesStatus: 403 });
    const r = await routePath(tmp(), g.fetch, () => SECRET, [A, B], 'walking');
    expect(r.api).toBe('directions');
    expect(r.requests).toBe(2);
  });
  test('metadata + images: second pass makes no network call', async () => {
    const g = fakeGoogle(), cache = tmp();
    const samples = resample([A, B], 10);
    const hits: PanoHit[] = [];
    for (const s of samples) {
      const { meta } = await metadata(cache, g.fetch, () => SECRET, s, 20);
      hits.push({ sample: s, pano_id: meta.pano_id!, location: meta.location!, date: meta.date ?? null });
    }
    const panos = dedupePanos(hits);
    expect(panos.length).toBe(9); // 200 m / 25 m + 1
    const shots = shotsFor(panos, sidesOf('both'), [30, 60], 8, '640x640');
    expect(shots.length).toBe(36);
    for (const s of shots) await staticImage(cache, g.fetch, () => SECRET, s);
    const n = g.calls.length;
    expect(n).toBe(21 + 36);
    for (const s of samples) expect((await metadata(cache, g.fetch, () => SECRET, s, 20)).cached).toBe(true);
    for (const s of shots) expect((await staticImage(cache, g.fetch, () => SECRET, s)).cached).toBe(true);
    expect(g.calls.length).toBe(n);
    expect(readdirSync(join(cache.dir, 'img')).length).toBe(9);
  });
  test('errors never carry the key or the URL', async () => {
    const g = fakeGoogle();
    try {
      await staticImage(tmp(), g.fetch, () => SECRET, { pano_id: 'BAD', heading: 0, fov: 30, pitch: 8, size: '640x640' });
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(GoogleError);
      expect(String((e as Error).message)).not.toContain(SECRET);
      expect(String((e as Error).message)).not.toContain('http');
    }
  });
  test('key: env first, else .env, else a sentence without a value', () => {
    expect(mapsKey('/nonexistent', { GOOGLE_MAPS_API_KEY: 'k1' })).toBe('k1');
    expect(() => mapsKey('/nonexistent', {}, '/nonexistent/shared.env')).toThrow(/GOOGLE_MAPS_API_KEY/);
  });
});
