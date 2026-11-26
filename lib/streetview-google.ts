// streetview-google — the Google Maps calls the Street View nodes make, each behind a disk cache in
// cache/streetview/ so a recook never asks Google twice: the route (Routes API, falling back to the
// legacy Directions API when the key's project has only that), Street View metadata (free) and the
// Street View Static image by panorama id. Ported from Cairn's streetview plugin (cairn main 4ac8683,
// plugins/streetview/src/google.ts). `fetch` is injected so the tests never touch the network.
//
// The key is sealed: GOOGLE_MAPS_API_KEY from the environment, else from the project .env, else the shared commons/.env (gitignored).
// It is read only on a cache miss, and nothing this file throws, logs or returns carries a URL,
// a header or the key.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveKey } from '@field/cascade-kit/keys';
import { decodePolyline, imageKey, joinPaths, type LatLng } from './streetview-geo';

// Nodes are bundled into <project>/.cascade-cache/nodes/<id>.mjs; the project root sits above that.
const here = fileURLToPath(import.meta.url);
export const ROOT = here.includes('/.cascade-cache/') ? here.slice(0, here.indexOf('/.cascade-cache/')) : join(dirname(here), '..');

export type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean; status: number; headers: { get(name: string): string | null };
  json(): Promise<any>; arrayBuffer(): Promise<ArrayBuffer>;
}>;
export type TravelMode = 'walking' | 'driving';
export interface Meta { status: string; pano_id?: string; location?: LatLng; date?: string; copyright?: string }

const MAPS = 'https://maps.googleapis.com/maps/api';
const ROUTES = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const KEY = 'GOOGLE_MAPS_API_KEY';

/** An error safe to print: a fixed sentence and a status, never the request. */
export class GoogleError extends Error {
  constructor(message: string, readonly status: number, readonly retryable: boolean) { super(message); }
}

/** The key (environment, then `<root>/.env`, then the shared commons/.env), or a sentence saying where to put it. Never printed. */
export function mapsKey(root: string, env: Record<string, string | undefined> = process.env, shared?: string): string {
  const found = resolveKey(KEY, { project: root, env, shared });
  if (found) return found.value;
  throw new GoogleError(`streetview: no ${KEY} (set it in the environment, in the project's .env, or in the shared commons/.env)`, 0, false);
}

/** Lazily reads the key once, only when a call misses the cache. */
export function lazyKey(root: string): () => string {
  let key: string | null = null;
  return () => (key ??= mapsKey(root));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Runs `call` with up to `tries` attempts on 429, 5xx and network failures, doubling the wait. */
async function withRetry<T>(call: () => Promise<T>, what: string, tries = 4, baseMs = 500): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try { return await call(); } catch (e) {
      const retryable = e instanceof GoogleError ? e.retryable : true;
      if (!retryable || attempt >= tries) {
        if (e instanceof GoogleError) throw e;
        throw new GoogleError(`${what}: network error after ${attempt} tries`, 0, false); // the cause may quote the URL
      }
      await sleep(baseMs * 2 ** (attempt - 1));
    }
  }
}

function httpError(what: string, status: number): GoogleError {
  const hint = status === 403 ? ' (is this API enabled for the key, and the key unrestricted for it?)' : '';
  return new GoogleError(`${what}: HTTP ${status}${hint}`, status, status === 429 || status >= 500);
}

const qs = (params: Record<string, string | number>) => new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
const place = (w: LatLng | string) => (typeof w === 'string' ? w : `${w.lat},${w.lng}`);
const sha = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 16);

/** A small JSON/bytes store under `<root>/cache/streetview/`; writes are atomic. */
export class DiskCache {
  constructor(readonly dir: string) {}
  path(key: string) { return join(this.dir, key); }
  has(key: string) { return existsSync(this.path(key)); }
  getJson<T>(key: string): T | null { const p = this.path(key); return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) as T : null; }
  put(key: string, data: string | Uint8Array) {
    const p = this.path(key);
    mkdirSync(dirname(p), { recursive: true });
    const part = `${p}.${process.pid}.${Math.random().toString(36).slice(2)}.part`;
    writeFileSync(part, data);
    renameSync(part, p);
  }
}

export function streetviewCache(root: string) { return new DiskCache(join(root, 'cache', 'streetview')); }

/** The route's detailed polyline (every step's, joined), cached by waypoints and mode. */
export async function routePath(cache: DiskCache, fetch: Fetch, key: () => string, waypoints: readonly (LatLng | string)[], mode: TravelMode)
  : Promise<{ path: LatLng[]; api: 'routes' | 'directions'; cached: boolean; requests: number }> {
  const ck = `route/${sha(JSON.stringify({ waypoints, mode }))}.json`;
  const hit = cache.getJson<{ path: LatLng[]; api: 'routes' | 'directions' }>(ck);
  if (hit) return { ...hit, cached: true, requests: 0 };
  let result: { path: LatLng[]; api: 'routes' | 'directions' }, requests = 1;
  try {
    result = { path: await viaRoutes(fetch, key(), waypoints, mode), api: 'routes' };
  } catch (e) {
    if (!(e instanceof GoogleError) || e.status !== 403) throw e;
    requests++;
    try {
      result = { path: await viaDirections(fetch, key(), waypoints, mode), api: 'directions' };
    } catch (d) {
      if (d instanceof GoogleError && d.status === 403) throw new GoogleError('Route: HTTP 403 from both the Routes API and the Directions API (enable one of them for the key, or give a polyline)', 403, false);
      throw d;
    }
  }
  cache.put(ck, JSON.stringify(result));
  return { ...result, cached: false, requests };
}

async function viaRoutes(fetch: Fetch, key: string, waypoints: readonly (LatLng | string)[], mode: TravelMode): Promise<LatLng[]> {
  const wp = (w: LatLng | string, via = false) => ({
    ...(typeof w === 'string' ? { address: w } : { location: { latLng: { latitude: w.lat, longitude: w.lng } } }),
    ...(via ? { via: true } : {}),
  });
  // A via point keeps the route on the street without a stop; Routes accepts it for DRIVE only.
  const body = {
    origin: wp(waypoints[0]), destination: wp(waypoints[waypoints.length - 1]),
    intermediates: waypoints.slice(1, -1).map((w) => wp(w, mode === 'driving')),
    travelMode: mode === 'walking' ? 'WALK' : 'DRIVE', polylineQuality: 'HIGH_QUALITY',
  };
  const json = await withRetry(async () => {
    const res = await fetch(ROUTES, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'routes.legs.steps.polyline.encodedPolyline,routes.polyline.encodedPolyline' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw httpError('Routes API', res.status);
    return res.json();
  }, 'Routes API');
  const route = json?.routes?.[0];
  if (!route) throw new GoogleError('Routes API: no route between those waypoints', 200, false);
  const steps: string[] = (route.legs ?? []).flatMap((l: any) => (l.steps ?? []).map((s: any) => s.polyline?.encodedPolyline).filter(Boolean));
  const encoded = steps.length ? steps : [route.polyline?.encodedPolyline].filter(Boolean);
  return joinPaths(encoded.map((p: string) => decodePolyline(p)));
}

async function viaDirections(fetch: Fetch, key: string, waypoints: readonly (LatLng | string)[], mode: TravelMode): Promise<LatLng[]> {
  const mid = waypoints.slice(1, -1).map((w) => `via:${place(w)}`).join('|');
  const url = `${MAPS}/directions/json?${qs({ origin: place(waypoints[0]), destination: place(waypoints[waypoints.length - 1]), mode, ...(mid ? { waypoints: mid } : {}), key })}`;
  const json = await withRetry(async () => {
    const res = await fetch(url);
    if (!res.ok) throw httpError('Directions API', res.status);
    return res.json();
  }, 'Directions API');
  if (json?.status === 'REQUEST_DENIED') throw new GoogleError('Directions API: REQUEST_DENIED', 403, false);
  if (json?.status !== 'OK') throw new GoogleError(`Directions API: ${String(json?.status ?? 'no answer').slice(0, 40)}`, 200, json?.status === 'OVER_QUERY_LIMIT');
  const steps: string[] = (json.routes[0].legs ?? []).flatMap((l: any) => (l.steps ?? []).map((s: any) => s.polyline?.points).filter(Boolean));
  return joinPaths(steps.map((p) => decodePolyline(p)));
}

/** Street View metadata near a point (free; no image quota), outdoor panoramas only, cached by point and radius. */
export async function metadata(cache: DiskCache, fetch: Fetch, key: () => string, at: LatLng, radius: number): Promise<{ meta: Meta; cached: boolean }> {
  const ck = `meta/${at.lat.toFixed(6)}_${at.lng.toFixed(6)}_r${radius}.json`;
  const hit = cache.getJson<Meta>(ck);
  if (hit) return { meta: hit, cached: true };
  const url = `${MAPS}/streetview/metadata?${qs({ location: place(at), radius, source: 'outdoor', key: key() })}`;
  const json = await withRetry(async () => {
    const res = await fetch(url);
    if (!res.ok) throw httpError('Street View metadata', res.status);
    const body = await res.json();
    if (body?.status === 'OVER_QUERY_LIMIT') throw new GoogleError('Street View metadata: over query limit', 429, true);
    return body;
  }, 'Street View metadata');
  if (json?.status === 'REQUEST_DENIED') throw new GoogleError('Street View metadata: REQUEST_DENIED (is the Street View Static API enabled for the key?)', 403, false);
  const meta: Meta = { status: String(json?.status ?? 'UNKNOWN'), pano_id: json?.pano_id, location: json?.location, date: json?.date, copyright: json?.copyright };
  // OK and ZERO_RESULTS are answers worth keeping; anything else is asked again next time.
  if (meta.status === 'OK' || meta.status === 'ZERO_RESULTS') cache.put(ck, JSON.stringify(meta));
  return { meta, cached: false };
}

/** One Street View Static JPEG by panorama id, into the cache. `return_error_code` turns "no image" into a 404, not a grey tile. */
export async function staticImage(cache: DiskCache, fetch: Fetch, key: () => string, shot: { pano_id: string; heading: number; fov: number; pitch: number; size: string }): Promise<{ path: string; cached: boolean }> {
  const ck = `img/${imageKey(shot)}`;
  if (cache.has(ck)) return { path: cache.path(ck), cached: true };
  const url = `${MAPS}/streetview?${qs({ size: shot.size, pano: shot.pano_id, heading: shot.heading, fov: shot.fov, pitch: shot.pitch, return_error_code: 'true', key: key() })}`;
  const bytes = await withRetry(async () => {
    const res = await fetch(url);
    if (!res.ok) throw httpError('Street View Static', res.status);
    const type = res.headers.get('content-type') ?? '';
    if (!type.startsWith('image/')) throw new GoogleError(`Street View Static: answered ${type.slice(0, 40) || 'no content type'}, not an image`, res.status, false);
    return new Uint8Array(await res.arrayBuffer());
  }, 'Street View Static');
  cache.put(ck, bytes);
  return { path: cache.path(ck), cached: false };
}

/** The host's fetch, the one network door these nodes use (node files may not touch globals). */
export const liveFetch: Fetch = (url, init) => (globalThis.fetch as unknown as Fetch)(url, init);

/** Runs `fn` over `items` with at most `n` in flight. */
export async function pool<T>(items: readonly T[], n: number, fn: (item: T, i: number) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker));
}
