// streetview-geo — the pure half of the Street View capture nodes: polyline decoding, resampling a
// route every N metres with its local road bearing, headings perpendicular to the road, de-duplication
// by panorama, the shot list and cost. No network, no filesystem. Ported from Cairn's streetview
// plugin (cairn main 4ac8683, plugins/streetview/src/geo.ts), with distance along the route kept on
// every panorama and shot, and a side choice (left, right or both).

export interface LatLng { lat: number; lng: number }
/** One point along the route: where, how far along, and the road's bearing there (degrees from north). */
export interface Sample extends LatLng { seq: number; distance_m: number; bearing: number }
/** A sample whose metadata answered OK: the panorama's own location and capture date. */
export interface PanoHit { sample: Sample; pano_id: string; location: LatLng; date: string | null }
/** One unique panorama in route order, with the bearing recomputed from its neighbours. */
export interface Pano { seq: number; pano_id: string; lat: number; lng: number; date: string | null; bearing: number; distance_m: number }
export type Side = 'left' | 'right';
export interface Shot {
  file: string; pano_id: string; seq: number; lat: number; lng: number; date: string | null;
  distance_m: number; heading: number; side: Side; fov: number; pitch: number; size: string;
}

const R = 6_371_008.8; // mean Earth radius, metres
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const norm360 = (d: number) => ((d % 360) + 360) % 360;
export const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

/** Google's encoded polyline (precision 5) to points. */
export function decodePolyline(encoded: string, precision = 5): LatLng[] {
  const factor = 10 ** precision;
  const out: LatLng[] = [];
  let i = 0, lat = 0, lng = 0;
  const next = (): number => {
    let shift = 0, result = 0, b: number;
    do {
      if (i >= encoded.length) throw new Error('streetview: polyline ends mid-value');
      b = encoded.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < encoded.length) {
    lat += next();
    lng += next();
    out.push({ lat: lat / factor, lng: lng / factor });
  }
  return out;
}

/** Great-circle distance in metres. */
export function haversine(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from a to b, degrees clockwise from north, [0, 360). */
export function bearing(a: LatLng, b: LatLng): number {
  const p1 = rad(a.lat), p2 = rad(b.lat), dl = rad(b.lng - a.lng);
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return norm360(deg(Math.atan2(y, x)));
}

/** The two headings looking off the road: left of travel is bearing − 90, right is bearing + 90. */
export function perpendicularHeadings(roadBearing: number): Record<Side, number> {
  return { left: norm360(roadBearing - 90), right: norm360(roadBearing + 90) };
}

/** Joins point lists end to start, dropping a repeated joint (a route's steps share their ends). */
export function joinPaths(paths: readonly LatLng[][]): LatLng[] {
  const out: LatLng[] = [];
  for (const path of paths) for (const p of path) {
    const last = out[out.length - 1];
    if (!last || haversine(last, p) > 0.01) out.push(p);
  }
  return out;
}

/** A point `d` metres along the path (linear between vertices, fine at street scale). */
function pointAt(path: readonly LatLng[], cum: readonly number[], d: number): LatLng {
  const total = cum[cum.length - 1];
  const t = Math.max(0, Math.min(total, d));
  let k = 1;
  while (k < cum.length - 1 && cum[k] < t) k++;
  const seg = cum[k] - cum[k - 1];
  const f = seg > 0 ? (t - cum[k - 1]) / seg : 0;
  const a = path[k - 1], b = path[k];
  return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f };
}

/**
 * Points every `spacing` metres from the start, plus the end. Each carries the road's bearing over a
 * short window around it (half the spacing either side, at least 5 m), so a sample on a kink between
 * two vertices takes the street's direction rather than a one-metre segment's.
 */
export function resample(path: readonly LatLng[], spacing: number): Sample[] {
  if (!(spacing > 0)) throw new Error('streetview: spacing must be above 0 metres');
  if (path.length === 0) return [];
  if (path.length === 1) return [{ ...path[0], seq: 0, distance_m: 0, bearing: 0 }];
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + haversine(path[i - 1], path[i]));
  const total = cum[cum.length - 1];
  const half = Math.max(5, spacing / 2);
  const at = (d: number): Sample => {
    const p = pointAt(path, cum, d);
    let lo = Math.max(0, d - half), hi = Math.min(total, d + half);
    if (hi - lo < half) { if (lo === 0) hi = Math.min(total, lo + 2 * half); else lo = Math.max(0, hi - 2 * half); }
    return { ...p, seq: 0, distance_m: round(d, 2), bearing: round(bearing(pointAt(path, cum, lo), pointAt(path, cum, hi)), 2) };
  };
  const out: Sample[] = [];
  for (let d = 0; d < total - 1e-6; d += spacing) out.push(at(d));
  if (total - (out[out.length - 1]?.distance_m ?? -Infinity) > spacing * 0.25 || out.length === 0) out.push(at(total));
  return out.map((s, seq) => ({ ...s, seq }));
}

/**
 * Keeps the first hit of each panorama in route order, at the panorama's own location, and gives
 * it the bearing from the previous unique panorama to the next one (one neighbour at the ends). When
 * the neighbours sit closer than `minBaseline` metres the sample's road bearing stands. Distance
 * along the route is the first sample's that found it.
 */
export function dedupePanos(hits: readonly PanoHit[], minBaseline = 3): Pano[] {
  const seen = new Set<string>();
  const unique: PanoHit[] = [];
  for (const h of hits) if (!seen.has(h.pano_id)) { seen.add(h.pano_id); unique.push(h); }
  return unique.map((h, i) => {
    const prev = unique[i - 1]?.location ?? h.location, next = unique[i + 1]?.location ?? h.location;
    const own = haversine(prev, next) >= minBaseline ? bearing(prev, next) : h.sample.bearing;
    return { seq: i + 1, pano_id: h.pano_id, lat: h.location.lat, lng: h.location.lng, date: h.date, bearing: round(own, 2), distance_m: h.sample.distance_m };
  });
}

/** `0007_<pano>_left_fov30.jpg`: sequence, panorama, side, field of view. */
export function shotFile(seq: number, panoId: string, side: Side, fov: number): string {
  return `${String(seq).padStart(4, '0')}_${panoId.replace(/[^A-Za-z0-9_-]/g, '-')}_${side}_fov${fov}.jpg`;
}

export function sidesOf(side: string): Side[] {
  if (side === 'left' || side === 'right') return [side];
  if (side === 'both') return ['left', 'right'];
  throw new Error(`streetview: side "${side}" must be left, right or both`);
}

/** Every image to fetch: per panorama, each side (left first), per field of view. */
export function shotsFor(panos: readonly Pano[], sides: readonly Side[], fovs: readonly number[], pitch: number, size: string): Shot[] {
  const out: Shot[] = [];
  for (const p of panos) {
    const h = perpendicularHeadings(p.bearing);
    for (const side of sides) for (const fov of fovs) {
      out.push({ file: shotFile(p.seq, p.pano_id, side, fov), pano_id: p.pano_id, seq: p.seq, lat: p.lat, lng: p.lng, date: p.date, distance_m: p.distance_m, heading: round(h[side], 2), side, fov, pitch, size });
    }
  }
  return out;
}

/** Street View Static, list price per image in USD (before any free monthly allowance). */
export const STATIC_USD_PER_IMAGE = 7 / 1000;

/** `"51.5,-0.05"` as a point; anything else is an address. */
export function parseWaypoint(text: string): LatLng | string {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  if (!m) return text.trim();
  const lat = Number(m[1]), lng = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error(`streetview: "${text}" is not a lat,lng`);
  return { lat, lng };
}

/** `640x640` checked; Street View Static allows at most 640 a side. */
export function parseSize(text: string): { w: number; h: number } {
  const m = /^(\d{2,4})x(\d{2,4})$/.exec(text.trim());
  const w = Number(m?.[1]), h = Number(m?.[2]);
  if (!m || w < 16 || h < 16 || w > 640 || h > 640) throw new Error(`streetview: size "${text}" must be WxH, each 16-640`);
  return { w, h };
}

/** `"30, 60"` to [30, 60], each 10-120. */
export function parseFovs(text: string): number[] {
  const fovs = String(text).split(/[\s,]+/).filter(Boolean).map(Number);
  if (!fovs.length || fovs.some((f) => !(f >= 10 && f <= 120))) throw new Error(`streetview: fovs "${text}" must be numbers 10-120`);
  return fovs;
}

/** The cache key for one image: everything the bytes depend on. */
export function imageKey(s: { pano_id: string; heading: number; fov: number; pitch: number; size: string }): string {
  return `${s.pano_id.replace(/[^A-Za-z0-9_-]/g, '-')}/h${s.heading.toFixed(2)}_f${s.fov}_p${s.pitch}_${s.size}.jpg`;
}
