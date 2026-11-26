// streetview-route — a route as points every `spacing` metres, each with the road's bearing there.
// The path comes from an encoded polyline when one is given (no call), else from the Routes API
// (Directions API fallback) between `from`, `via` and `to`: one request, cached in cache/streetview/
// so a recook never asks again. Waypoints are "lat,lng" or an address. Key: GOOGLE_MAPS_API_KEY.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { decodePolyline, haversine, parseWaypoint, resample, round } from '../../lib/streetview-geo';
import { lazyKey, ROOT, routePath, streetviewCache, liveFetch, type TravelMode } from '../../lib/streetview-google';

export const definition = {
  apiVersion: 1,
  label: 'Street View Route',
  icon: 'Route',
  runsOn: 'server',
  inputs: {},
  outputs: {
    samples: { kind: 'data', type: 'any' },
    path: { kind: 'data', type: 'any' },
    info: { kind: 'data', type: 'any' },
  },
  props: {
    from: { type: 'string', default: '', label: 'From (lat,lng or address)' },
    via: { type: 'string', default: '', label: 'Via (one per line or |)' },
    to: { type: 'string', default: '', label: 'To (lat,lng or address)' },
    polyline: { type: 'string', default: '', label: 'Encoded polyline (overrides from/to)' },
    mode: { type: 'string', control: 'select', options: ['walking', 'driving'], default: 'walking', label: 'Travel mode' },
    spacing: { type: 'float', default: 10, min: 1, max: 500, label: 'Sample every (m)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  let path, api: string, requests = 0;
  if (P.polyline.trim()) {
    path = decodePolyline(P.polyline.trim());
    api = 'polyline';
  } else {
    const waypoints = [P.from, ...P.via.split(/[\n|]/), P.to].map((w) => w.trim()).filter(Boolean).map(parseWaypoint);
    if (waypoints.length < 2) throw new Error('streetview-route: give from and to, or a polyline');
    const r = await routePath(streetviewCache(ROOT), liveFetch, lazyKey(ROOT), waypoints, P.mode as TravelMode);
    path = r.path;
    api = r.cached ? `${r.api} (cached)` : r.api;
    requests = r.requests;
  }
  const samples = resample(path, P.spacing);
  let length = 0;
  for (let i = 1; i < path.length; i++) length += haversine(path[i - 1], path[i]);
  context.outputs.samples.set(samples);
  context.outputs.path.set(path);
  context.outputs.info.set({ api, route_requests: requests, points: path.length, length_m: round(length, 1), samples: samples.length, spacing_m: P.spacing });
}
