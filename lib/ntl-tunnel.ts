// ntl-tunnel — shared pieces for the Nike NTL neon tunnel (P371, the Entrance screen, 16 Nov 2026):
// the data that flows between the nodes, a seeded random, the pinhole camera, and the light model
// that animates a sign without redrawing its type. Host-free (no node:*), so the portable render
// nodes can use it in an exported editor too.

/** One sign on the route, in Marcus's lane order. */
export type RouteSign = {
  slug: string;
  side: 'left' | 'right';
  lane: string;
  order: number;
  /** the rebuilt glowing PNG, absolute */
  png: string;
  /** the graded copy (blue, or true colour for the glare accent), project-relative; set by ntl-sign-grade */
  graded?: string;
  accent?: boolean;
};

export type LightKind = 'neon' | 'led' | 'lightbox';

/** A sign placed in the street: world metres, camera looks down +z, x right, y up from eye height. */
export type PlacedSign = RouteSign & {
  id: number;
  /** centre of the panel */
  x: number; y: number; z: number;
  /** panel width (m); height is width / aspect */
  w: number; aspect: number;
  /** degrees the panel is turned from flat-on-the-wall toward the oncoming camera */
  yaw: number;
  /** light model */
  kind: LightKind;
  intensity: number;
  breathPeriod: number; breathPhase: number;
  /** camera distance (m) at which it strikes up */
  ignite: number;
  /** failing letter: a vertical band of the panel (u0..u1 in 0..1), or none */
  fail: [number, number] | null;
  seed: number;
};

/** What the ride clock tells the layers at one frame. */
export type Ride = {
  frame: number; fps: number; t: number;
  /** camera distance travelled (m) */
  z: number; speed: number;
  bpm: number; beat: number;
  archPeriod: number; archSpacing: number; archZ0: number;
};

/** mulberry32: a small deterministic random from an integer seed. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer hash to 0..1, for per-frame decisions that must not depend on evaluation order. */
export function hashN(a: number, b = 0, c = 0) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Pinhole camera at (0, 0, camZ) looking down +z. */
export type Cam = { W: number; H: number; f: number; cx: number; cy: number; camZ: number; near: number };

export function makeCam(W: number, H: number, focal: number, horizon: number, camZ: number): Cam {
  return { W, H, f: focal * W, cx: W / 2, cy: horizon * H, camZ, near: 0.35 };
}

/** World point to screen; null when behind the near plane. */
export function project(c: Cam, x: number, y: number, z: number): [number, number, number] | null {
  const dz = z - c.camZ;
  if (dz < c.near) return null;
  const s = c.f / dz;
  return [c.cx + x * s, c.cy - y * s, dz];
}

/**
 * How bright a sign is at time t (0..~1.6), before distance falloff: strike-up as the camera comes
 * within `ignite` metres (off the arch clock), then its own kind of life. The type is never redrawn.
 */
export function signLight(s: PlacedSign, ride: Ride): number {
  const dist = s.z - ride.z;
  if (dist > s.ignite) return 0;
  const step = Math.floor(ride.t * 24);
  // strike: the first ~0.4 s after crossing the ignite distance stutters on
  const since = (s.ignite - dist) / Math.max(0.1, ride.speed);
  let v = s.intensity;
  if (since < 0.4) v *= hashN(s.seed, step, 7) < 0.25 + since * 1.6 ? 1 : 0.06;
  const breath = 0.84 + 0.16 * Math.sin((2 * Math.PI * ride.t) / s.breathPeriod + s.breathPhase);
  if (s.kind === 'neon') v *= breath * (hashN(s.seed, step, 3) < 0.012 ? 0.35 : 1);
  else if (s.kind === 'led') v *= (0.92 + 0.08 * breath) * (hashN(s.seed, step, 5) < 0.05 ? 0.2 : 1);
  else v *= (0.9 + 0.1 * hashN(s.seed, step, 11)) * (hashN(s.seed, step >> 1, 13) < 0.03 ? 0.55 : 1);
  return v;
}

/** The failing letter's own factor at time t: lit, or in a stuttering episode, or dead for a beat. */
export function failLight(s: PlacedSign, ride: Ride): number {
  if (!s.fail) return 1;
  const episode = hashN(s.seed, Math.floor(ride.t * 2.5), 17);
  if (episode > 0.55) return 1;
  if (episode < 0.15) return 0.05;
  return hashN(s.seed, Math.floor(ride.t * 18), 19) < 0.5 ? 0.06 : 1;
}

/** Distance falloff into the dark of the tunnel. */
export function fog(dist: number, clear: number, depth: number) {
  return dist <= clear ? 1 : Math.exp(-(dist - clear) / depth);
}
