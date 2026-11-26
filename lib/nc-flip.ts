// nc-flip — shared pieces of the New Conditions book-flip nodes (nc-flip-spreads, -photos, -timeline,
// -book, -dither): the data passed between them, a perspective camera and a supersampled deferred
// z-buffer that rasterises textured quads (the same approach as nc-block's software rasteriser, with
// perspective-correct texture coordinates and Gouraud shade).

export type V3 = [number, number, number];

/** Spreads that never appear (Cloud Observatory personal data: body readings, sleep figures, a
 * home-area caption, a family mention). Hard rule, Marcus 12 Nov 2026. */
export const PRIVATE_SPREADS: readonly number[] = [21, 23, 25];

/** Per-worker caches of decoded images (textures, photos), keyed by file. */
export const imageCache = new Map<string, unknown>();

/** 8×8 Bayer thresholds in (0, 1). */
export const BAYER8: number[][] = (() => {
  let m = [[0]];
  for (let n = 1; n < 8; n *= 2) {
    const s = n * 2, nm: number[][] = Array.from({ length: s }, () => new Array(s).fill(0));
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const v = m[y][x] * 4;
      nm[y][x] = v; nm[y][x + n] = v + 2; nm[y + n][x] = v + 3; nm[y + n][x + n] = v + 1;
    }
    m = nm;
  }
  return m.map((r) => r.map((v) => (v + 0.5) / 64));
})();

/** One page of the spread run: a cropped spread (or the single cover page) on disk. */
export type SpreadPage = { idx: number; file: string; cover: boolean; title: string };
/** The spread run from nc-flip-spreads. total = spreads in the book (for stack thickness). */
export type SpreadSet = { pages: SpreadPage[]; total: number; pageW: number; pageH: number };
/** Jann's shots from nc-flip-photos, cropped to the output aspect. */
export type PhotoSet = { photos: Record<string, string>; width: number; height: number };

export type Cam = { target: V3; yaw: number; pitch: number; roll: number; dist: number; fov: number };
export type Layer = { kind: 'photo'; name: string; zoom: number; fx: number; fy: number } | { kind: 'book' };
/** Everything one frame needs, from nc-flip-timeline. turns[k] = progress 0..1 of leaf k. */
export type FlipState = {
  frame: number; t: number; a: Layer; b: Layer | null; mix: number;
  turns: number[]; cam: Cam; needsBook: boolean;
};

export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (v: V3): V3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => { t = Math.min(1, Math.max(0, t)); return t * t * t * (t * (t * 6 - 15) + 10); };

/** Pinhole camera orbiting a target: yaw about y, pitch above the ground, roll in screen. */
export class Camera {
  eye: V3; r: V3; u: V3; f: V3; F: number; cx: number; cy: number;
  constructor(c: Cam, W: number, H: number) {
    const yaw = (c.yaw * Math.PI) / 180, pit = (Math.min(88, c.pitch) * Math.PI) / 180, rol = (c.roll * Math.PI) / 180;
    this.eye = [c.target[0] + c.dist * Math.sin(yaw) * Math.cos(pit), c.target[1] + c.dist * Math.sin(pit), c.target[2] + c.dist * Math.cos(yaw) * Math.cos(pit)];
    this.f = norm(sub(c.target, this.eye));
    const r0 = norm(cross(this.f, [0, 1, 0])), u0 = cross(r0, this.f);
    const cr = Math.cos(rol), sr = Math.sin(rol);
    this.r = [r0[0] * cr + u0[0] * sr, r0[1] * cr + u0[1] * sr, r0[2] * cr + u0[2] * sr];
    this.u = [u0[0] * cr - r0[0] * sr, u0[1] * cr - r0[1] * sr, u0[2] * cr - r0[2] * sr];
    this.F = H / 2 / Math.tan(((c.fov * Math.PI) / 180) / 2);
    this.cx = W / 2; this.cy = H / 2;
  }
  /** screen x, y and view depth */
  project(p: V3): V3 {
    const d = sub(p, this.eye), z = dot(d, this.f);
    return [this.cx + (this.F * dot(d, this.r)) / z, this.cy - (this.F * dot(d, this.u)) / z, z];
  }
}

/** Deferred z-buffer: per sample a surface id, texture u, v and a shade (L multiplier). */
export class Raster {
  W: number; H: number; w: Float32Array; id: Int16Array; U: Float32Array; V: Float32Array; S: Float32Array; stat: Uint8Array;
  constructor(W: number, H: number) {
    this.W = W; this.H = H;
    const n = W * H;
    this.w = new Float32Array(n); this.id = new Int16Array(n).fill(-1);
    this.U = new Float32Array(n); this.V = new Float32Array(n); this.S = new Float32Array(n); this.stat = new Uint8Array(n);
  }
  /** One triangle; a* = [u, v, shade] per vertex; stat = 1 for surfaces that receive leaf shadows. */
  tri(A: V3, B: V3, C: V3, a: V3, b: V3, c: V3, id: number, stat: number) {
    if (A[2] < 1 || B[2] < 1 || C[2] < 1) return;
    const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    if (Math.abs(area) < 1e-9) return;
    const W = this.W, H = this.H;
    const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
    const y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
    if (x0 > x1 || y0 > y1) return;
    const inv = 1 / area;
    const wa = 1 / A[2], wb = 1 / B[2], wc = 1 / C[2];
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const l0 = ((B[0] - px) * (C[1] - py) - (B[1] - py) * (C[0] - px)) * inv;
        const l1 = ((C[0] - px) * (A[1] - py) - (C[1] - py) * (A[0] - px)) * inv;
        const l2 = 1 - l0 - l1;
        if (l0 < -1e-6 || l1 < -1e-6 || l2 < -1e-6) continue;
        const w = l0 * wa + l1 * wb + l2 * wc;
        const i = y * W + x;
        if (w <= this.w[i]) continue;
        this.w[i] = w; this.id[i] = id; this.stat[i] = stat;
        const k0 = (l0 * wa) / w, k1 = (l1 * wb) / w, k2 = (l2 * wc) / w;
        this.U[i] = k0 * a[0] + k1 * b[0] + k2 * c[0];
        this.V[i] = k0 * a[1] + k1 * b[1] + k2 * c[1];
        this.S[i] = k0 * a[2] + k1 * b[2] + k2 * c[2];
      }
    }
  }
}

/** A grid surface: positions P[j][i] (i along u, j along v), texture coords per side, shade per side.
 * Each triangle picks its side by facing the eye: front = the side whose normal is cross(dv, du). */
export type Grid = {
  P: V3[][]; texF: (u: number, v: number) => [number, number]; texB: (u: number, v: number) => [number, number];
  idF: number; idB: number; stat: number; ao?: (u: number) => number;
};

export function drawGrid(R: Raster, cam: Camera, g: Grid, ld: V3, ss: number) {
  const nv = g.P.length - 1, nu = g.P[0].length - 1;
  // per-vertex normals (front side) by central differences
  const N: V3[][] = [];
  for (let j = 0; j <= nv; j++) {
    const row: V3[] = [];
    for (let i = 0; i <= nu; i++) {
      const du = sub(g.P[j][Math.min(nu, i + 1)], g.P[j][Math.max(0, i - 1)]);
      const dv = sub(g.P[Math.min(nv, j + 1)][i], g.P[Math.max(0, j - 1)][i]);
      row.push(norm(cross(dv, du)));
    }
    N.push(row);
  }
  const k = 1 / (0.7 + 0.32 * ld[1]);
  const shade = (n: V3, u: number) => (0.7 + 0.32 * Math.max(0, dot(n, ld))) * k * (g.ao ? g.ao(u) : 1);
  const S = g.P.map((row) => row.map((p) => { const q = cam.project(p); return [q[0] * ss, q[1] * ss, q[2]] as V3; }));
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const quad: [number, number][][] = [[[i, j], [i + 1, j], [i + 1, j + 1]], [[i, j], [i + 1, j + 1], [i, j + 1]]];
      for (const t of quad) {
        const [p0, p1, p2] = t.map(([a, b]) => g.P[b][a]);
        const n = cross(sub(p2, p0), sub(p1, p0));
        const front = dot(n, sub(cam.eye, p0)) > 0;
        const at = t.map(([a, b]): V3 => {
          const u = a / nu, v = b / nv;
          const tc = front ? g.texF(u, v) : g.texB(u, v);
          const nn = N[b][a];
          return [tc[0], tc[1], shade(front ? nn : [-nn[0], -nn[1], -nn[2]], u)];
        });
        const [s0, s1, s2] = t.map(([a, b]) => S[b][a]);
        R.tri(s0, s1, s2, at[0], at[1], at[2], front ? g.idF : g.idB, g.stat);
      }
    }
  }
}

/** Three-pass box blur of a W×H mask (radius r px). */
export function blur(src: Float32Array, W: number, H: number, r: number) {
  let a = src;
  for (let pass = 0; pass < 3; pass++) {
    const tmp = new Float32Array(W * H), dst = new Float32Array(W * H), n = 2 * r + 1;
    for (let y = 0; y < H; y++) {
      const row = y * W; let s = 0;
      for (let x = -r; x <= r; x++) s += a[row + Math.min(W - 1, Math.max(0, x))];
      for (let x = 0; x < W; x++) { tmp[row + x] = s / n; s += a[row + Math.min(W - 1, x + r + 1)] - a[row + Math.max(0, x - r)]; }
    }
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += tmp[Math.min(H - 1, Math.max(0, y)) * W + x];
      for (let y = 0; y < H; y++) { dst[y * W + x] = s / n; s += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x]; }
    }
    a = dst;
  }
  return a;
}
