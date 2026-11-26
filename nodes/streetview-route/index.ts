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
  description: 'Plans a route and samples it into points every few metres, each with the road bearing. Uses one cached Google Routes request (needs GOOGLE_MAPS_API_KEY) unless an encoded polyline is given.',
  category: 'project',
  tags: ['streetview', 'google', 'route', 'directions'],
  icon: 'Route',
  runsOn: 'server',
  inputs: {},
  outputs: {
    samples: { kind: 'data', type: 'array', description: 'Points along the route at the chosen spacing, each with lat, lng and bearing.' },
    path: { kind: 'data', type: 'array', description: 'The full route path as lat/lng points.' },
    info: { kind: 'data', type: 'object', description: 'Route source API, requests made, path points, length in metres, sample count and spacing.' },
  },
  props: {
    from: { type: 'string', default: '', label: 'From (lat,lng or address)', description: 'Start waypoint as "lat,lng" or an address.' },
    via: { type: 'string', default: '', label: 'Via (one per line or |)', description: 'Intermediate waypoints, one per line or separated by |; empty for none.' },
    to: { type: 'string', default: '', label: 'To (lat,lng or address)', description: 'End waypoint as "lat,lng" or an address.' },
    polyline: { type: 'string', default: '', label: 'Encoded polyline (overrides from/to)', description: 'Google encoded polyline; when set it is used instead of from/via/to and no request is made.' },
    mode: { type: 'string', control: 'select', options: ['walking', 'driving'], default: 'walking', label: 'Travel mode', description: 'Travel mode for the route request: walking or driving.' },
    spacing: { type: 'float', default: 10, min: 1, max: 500, label: 'Sample every (m)', description: 'Distance between sample points along the route, in metres (1-500).' },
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
