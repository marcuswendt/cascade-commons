// streetview-panos — the unique Street View panoramas along a route. One metadata request per sample
// (free: no image quota), cached per point in cache/streetview/, then de-duplicated by pano_id in
// route order; each panorama's road bearing comes from its neighbours. User-contributed photospheres
// (copyright not Google's) are left out unless `anySource` is on. Key: GOOGLE_MAPS_API_KEY.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { dedupePanos, type PanoHit, type Sample } from '../../lib/streetview-geo';
import { lazyKey, metadata, pool, ROOT, streetviewCache, liveFetch } from '../../lib/streetview-google';

export const definition = {
  apiVersion: 1,
  label: 'Street View Panoramas',
  icon: 'Camera',
  runsOn: 'server',
  inputs: {
    samples: { kind: 'data', type: 'any' },
  },
  outputs: {
    panos: { kind: 'data', type: 'any' },
    info: { kind: 'data', type: 'any' },
  },
  props: {
    radius: { type: 'int', default: 20, min: 1, max: 100, label: 'Search radius (m)' },
    anySource: { type: 'bool', default: false, label: 'Keep user photospheres' },
    concurrency: { type: 'int', default: 6, min: 1, max: 16, label: 'Requests at once' },
    minDate: { type: 'string', default: '', label: 'Captured on or after (YYYY or YYYY-MM; empty keeps all)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const samples = (context.inputs.samples ?? []) as Sample[];
  const cache = streetviewCache(ROOT), key = lazyKey(ROOT), fetch = liveFetch;
  const hits: Array<PanoHit | null> = new Array(samples.length).fill(null);
  let requests = 0, noImagery = 0, foreign = 0;
  await pool(samples, P.concurrency, async (s, i) => {
    if (context.signal?.aborted) return;
    const { meta, cached } = await metadata(cache, fetch, key, s, P.radius);
    if (!cached) requests++;
    if (meta.status !== 'OK' || !meta.pano_id || !meta.location) { noImagery++; return; }
    if (!P.anySource && meta.copyright && !/google/i.test(meta.copyright)) { foreign++; return; }
    hits[i] = { sample: s, pano_id: meta.pano_id, location: meta.location, date: meta.date ?? null };
  });
  // Dedupe first so each panorama's road bearing still comes from its real neighbours, then drop old ones.
  const all = dedupePanos(hits.filter((h): h is PanoHit => h !== null));
  const min = P.minDate.trim();
  const panos = min ? all.filter((p) => p.date != null && p.date >= min) : all;
  context.outputs.panos.set(panos);
  context.outputs.info.set({ samples: samples.length, metadata_requests: requests, metadata_cached: samples.length - requests, no_imagery: noImagery, user_photospheres_skipped: foreign, older_than_min_date: all.length - panos.length, unique_panos: panos.length });
}
