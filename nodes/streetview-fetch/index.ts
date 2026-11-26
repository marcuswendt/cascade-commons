// streetview-fetch — the paid step: Street View Static images by panorama id, then the frames and a
// manifest.json in `out`. Off until `go` is on: with `go` off a cook only reports how many images it
// would request and what that costs, and makes no call. Every image goes through the disk cache in
// cache/streetview/img/<pano_id>/ keyed by heading, fov, pitch and size, so a recook never fetches an
// image twice; frames in `out` are hard links to the cache. `maxImages` refuses a run that would
// fetch more than it (a spend guard that still holds with `go` on). Key: GOOGLE_MAPS_API_KEY.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { copyFileSync, existsSync, linkSync, mkdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { imageKey, round, STATIC_USD_PER_IMAGE, type Shot } from '../../lib/streetview-geo';
import { GoogleError, lazyKey, pool, ROOT, staticImage, streetviewCache, liveFetch } from '../../lib/streetview-google';

export const definition = {
  apiVersion: 1,
  label: 'Street View Fetch (costs money)',
  icon: 'Download',
  runsOn: 'server',
  inputs: {
    shots: { kind: 'data', type: 'any' },
  },
  outputs: {
    manifest: { kind: 'data', type: 'any' },
    frames: { kind: 'data', type: 'any' },
    info: { kind: 'data', type: 'any' },
  },
  props: {
    go: { type: 'bool', default: false, label: 'Go (fetch, paid)' },
    out: { type: 'string', default: 'renders/streetview/route', label: 'Frames folder' },
    maxImages: { type: 'int', default: 1500, min: 0, max: 20000, label: 'Refuse above (images)' },
    concurrency: { type: 'int', default: 6, min: 1, max: 16, label: 'Requests at once' },
    label: { type: 'string', default: '', label: 'Route name (manifest)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const shots = (context.inputs.shots ?? []) as Shot[];
  const cache = streetviewCache(ROOT);
  const missing = shots.filter((s) => !cache.has(`img/${imageKey(s)}`));
  const plan = { images: shots.length, cached: shots.length - missing.length, to_fetch: missing.length, approx_usd: round(missing.length * STATIC_USD_PER_IMAGE, 2) };

  const failed: Array<{ file: string; error: string }> = [];
  let fetched = 0;
  if (missing.length > 0) {
    if (!P.go) {
      context.outputs.info.set({ ...plan, state: 'waiting', note: `${missing.length} Street View Static requests to make (about $${plan.approx_usd.toFixed(2)}); set go to fetch` });
      context.outputs.manifest.set(null);
      context.outputs.frames.set([]);
      return;
    }
    if (missing.length > P.maxImages) {
      throw new Error(`streetview-fetch: ${missing.length} images to fetch is over the ${P.maxImages} limit; raise maxImages to go ahead`);
    }
    const key = lazyKey(ROOT), fetch = liveFetch;
    await pool(missing, P.concurrency, async (s) => {
      if (context.signal?.aborted) return;
      try {
        await staticImage(cache, fetch, key, s);
        fetched++;
      } catch (e) {
        failed.push({ file: s.file, error: e instanceof GoogleError ? e.message : 'fetch failed' });
      }
    });
  }

  // Frames: every image now in the cache, linked into `out` under its route-order name.
  const outDir = isAbsolute(P.out) ? P.out : join(ROOT, P.out);
  mkdirSync(outDir, { recursive: true });
  const rows: Shot[] = [];
  const frames: string[] = [];
  for (const s of shots) {
    const src = cache.path(`img/${imageKey(s)}`);
    if (!existsSync(src)) continue;
    const dst = join(outDir, s.file);
    if (!existsSync(dst)) { try { linkSync(src, dst); } catch { copyFileSync(src, dst); } }
    rows.push(s);
    frames.push(dst);
  }
  const manifest = {
    route: P.label || null,
    generated: new Date().toISOString(),
    images: rows.length,
    panos: new Set(rows.map((r) => r.pano_id)).size,
    fields: ['file', 'pano_id', 'lat', 'lng', 'heading', 'side', 'fov', 'pitch', 'size', 'distance_m', 'seq', 'date'],
    rows: rows.map(({ file, pano_id, lat, lng, heading, side, fov, pitch, size, distance_m, seq, date }) => ({ file, pano_id, lat, lng, heading, side, fov, pitch, size, distance_m, seq, date })),
  };
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
  context.outputs.manifest.set(manifest);
  context.outputs.frames.set(frames);
  context.outputs.info.set({ ...plan, state: failed.length ? 'partial' : 'done', fetched, failed: failed.length, failures: failed.slice(0, 10), frames: frames.length, out: P.out });
}
