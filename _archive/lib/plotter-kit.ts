// plotter-kit — shared helpers for the plotter-social nodes (plotter-source, plotter, social-layout,
// foil, frames-to-video): project paths, @napi-rs/canvas, PNG refs, the HTML tool's noise, OKLCH maths.
// Lives outside nodes/ because a node may not import another node's folder.
import type { ImageRef } from 'cascade/contracts';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Nodes are bundled into <project>/.cascade-cache/nodes/<id>.mjs; the project root sits above that.
const here = fileURLToPath(import.meta.url);
export const ROOT = here.includes('/.cascade-cache/')
  ? here.slice(0, here.indexOf('/.cascade-cache/'))
  : join(dirname(here), '..');

// @napi-rs/canvas ships with Cascade (optional dependency), so resolve it from there.
const req = createRequire(join(ROOT, 'node_modules', 'cascade', 'package.json'));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const C: any = req('@napi-rs/canvas');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Ctx = any;

export const abs = (p: string) => (isAbsolute(p) ? p : join(ROOT, p));
export const rel = (p: string) => (p.startsWith(ROOT + '/') ? p.slice(ROOT.length + 1) : p);
export const WORK = 'renders/plotter-social/_work';
export const ASSETS = 'renders/plotter-social/_assets';

export function canvas(w: number, h: number) {
  const cv = C.createCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  return { cv, g: cv.getContext('2d') as Ctx };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function savePng(cv: any, path: string): ImageRef {
  const file = abs(path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, cv.toBuffer('image/png'));
  return { path: rel(file), size: [cv.width, cv.height], channels: 'rgba', depth: 'u8', space: 'srgb' } as unknown as ImageRef;
}

export async function loadImage(path: string) {
  return C.loadImage(readFileSync(abs(path)));
}
export const refPath = (r: unknown) => (r && typeof r === 'object' && 'path' in r ? String((r as { path: string }).path) : '');
export const exists = (p: string) => !!p && existsSync(abs(p));

/** Fetch a font (or any asset) once into renders/plotter-social/_assets; null when offline. */
export async function asset(urls: string[], name: string): Promise<string | null> {
  const file = abs(join(ASSETS, name));
  if (existsSync(file) && readFileSync(file).length > 1000) return file;
  for (const url of urls) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'cascade-commons' } });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1000) continue;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, buf);
      return file;
    } catch {
      /* try the next source */
    }
  }
  return null;
}

/* ---- the HTML tool's noise (JS + its GLSL, ported 1:1) ---- */
export function hash1(n: number) { const s = Math.sin(n) * 43758.5453123; return s - Math.floor(s); }
export function vnoise1(x: number) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash1(i) * (1 - u) + hash1(i + 1) * u; }
function fract(x: number) { return x - Math.floor(x); }
export function hash2(x: number, y: number) {
  let px = fract(x * 123.34), py = fract(y * 456.21);
  const d = px * (px + 45.32) + py * (py + 45.32);
  px += d; py += d;
  return fract(px * py);
}
export function vn(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
export function fbm(x: number, y: number, oct = 5) {
  let s = 0, a = 0.5;
  for (let i = 0; i < oct; i++) { s += a * vn(x, y); x *= 2.03; y *= 2.03; a *= 0.5; }
  return s;
}

/* ---- colour: hex, sRGB <-> OKLab / OKLCH (Björn Ottosson) ---- */
export function hex(h: string): [number, number, number] {
  const s = (h || '#000').replace('#', '');
  const v = s.length === 3 ? s.split('').map((c) => c + c).join('') : s.padEnd(6, '0');
  return [parseInt(v.slice(0, 2), 16) / 255, parseInt(v.slice(2, 4), 16) / 255, parseInt(v.slice(4, 6), 16) / 255];
}
const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGam = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
export function srgbToOklab(r: number, g: number, b: number): [number, number, number] {
  r = toLin(r); g = toLin(g); b = toLin(b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function oklabToLinear(L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
const fits = (v: number) => v >= -1e-4 && v <= 1.0001;
const out3 = (r: number, g: number, b: number): [number, number, number] =>
  [toGam(Math.min(1, Math.max(0, r))), toGam(Math.min(1, Math.max(0, g))), toGam(Math.min(1, Math.max(0, b)))];
/** OKLCH -> sRGB 0..1. Out-of-gamut colours lose chroma (same L and hue), never get per-channel clipped. */
export function oklch(L: number, Cc: number, hDeg: number): [number, number, number] {
  const h = (hDeg * Math.PI) / 180;
  L = Math.min(1, Math.max(0, L));
  let c = Cc;
  for (let i = 0; i < 10; i++) {
    const [r, g, b] = oklabToLinear(L, c * Math.cos(h), c * Math.sin(h));
    if (fits(r) && fits(g) && fits(b)) return out3(r, g, b);
    c *= 0.75;
  }
  const [r, g, b] = oklabToLinear(L, 0, 0);
  return out3(r, g, b);
}

/* ---- easing for the plot-in ---- */
export function ease(name: string, t: number) {
  t = Math.min(1, Math.max(0, t));
  switch (name) {
    case 'linear': return t;
    case 'in': return t * t * t;
    case 'out': return 1 - (1 - t) ** 3;
    case 'sine': return 0.5 - 0.5 * Math.cos(Math.PI * t);
    default: return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2; // in-out cubic
  }
}
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smoothstep = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** The plotter's ink shader (paper-off branch), monochrome: reads the layer's alpha as pen coverage
 * and rewrites it as ink with bleed, dry tooth and edge darkening. `offset` moves the tooth and
 * ink noise, so a boiled drawing gets a fresh sheet. Same maths as nodes/plotter's inkShader. */
export function inkShade(g: Ctx, W: number, H: number, o: { ink: string; bleed: number; tooth: number; offset?: number }) {
  const img = g.getImageData(0, 0, W, H);
  const d = img.data as Uint8ClampedArray;
  const A = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) A[i] = d[i * 4 + 3] / 255;
  const a = (x: number, y: number) => { x = x < 0 ? 0 : x > W - 1 ? W - 1 : x; y = y < 0 ? 0 : y > H - 1 ? H - 1 : y; return A[y * W + x]; };
  const bil = (x: number, y: number) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    return (a(x0, y0) * (1 - fx) + a(x0 + 1, y0) * fx) * (1 - fy) + (a(x0, y0 + 1) * (1 - fx) + a(x0 + 1, y0 + 1) * fx) * fy;
  };
  const ink = hex(o.ink), off = (o.offset ?? 0) % 997;
  const r = 1 + o.bleed * 2.5;
  const out = g.createImageData(W, H);
  const p = out.data as Uint8ClampedArray;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    let m = A[i];
    const near = m > 0 || a(x + 3, y) > 0 || a(x - 3, y) > 0 || a(x, y + 3) > 0 || a(x, y - 3) > 0;
    if (!near) continue;
    if (o.bleed > 0.001) m = Math.max(m, bil(x + r, y) * 0.85, bil(x - r, y) * 0.85, bil(x, y + r) * 0.82, bil(x, y - r) * 0.82, bil(x + r, y + r) * 0.72, bil(x - r, y - r) * 0.72);
    const edge = Math.min(1, (Math.abs(a(x + 1, y) - a(x - 1, y)) + Math.abs(a(x, y + 1) - a(x, y - 1))) * 0.9);
    if (m <= 0 && edge <= 0) continue;
    const gx = x + 0.5 + off, gy = y + 0.5 + off * 0.7;
    const tooth = 1 - o.tooth * smoothstep(0.25, 0.85, vn(gx * 0.6, gy * 0.6));
    const coverage = clamp01(m * tooth + edge * 0.35);
    if (coverage <= 0) continue;
    const n = (fbm(gx * 0.09 + 19, gy * 0.09 + 19) - 0.5) * 0.06 - edge * 0.22;
    const k = i * 4;
    p[k] = clamp01(ink[0] + n) * 255; p[k + 1] = clamp01(ink[1] + n) * 255; p[k + 2] = clamp01(ink[2] + n) * 255; p[k + 3] = coverage * 255;
  }
  g.putImageData(out, 0, 0);
}

/** The HTML tool's paper (as in social-layout): base colour, low mottle, fine grain, soft vignette.
 * `offset` slides the noise so each boiled drawing sits on a different sheet. */
export function paperSheet(g: Ctx, W: number, H: number, colour: string, grain: number, offset = 0) {
  const base = hex(colour);
  const img = g.createImageData(W, H);
  const d = img.data as Uint8ClampedArray;
  const off = offset % 997;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const gx = x + 0.5 + off, gy = y + 0.5 + off * 1.3;
    const mottle = fbm(gx * 0.012, gy * 0.012, 4), fine = vn(gx * 0.85, gy * 0.85);
    const cx = (x + 0.5) / W - 0.5, cy = (y + 0.5) / H - 0.5, vig = 1 - (cx * cx + cy * cy) * 0.18;
    const k = (y * W + x) * 4;
    for (let c = 0; c < 3; c++) d[k + c] = clamp01((base[c] * (0.965 + 0.06 * mottle) - (fine - 0.5) * 0.05 * grain) * vig) * 255;
    d[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}
