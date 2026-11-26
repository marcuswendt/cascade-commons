// pen-geometry — pen strokes for the pen-strokes node: polylines in pixel space, no I/O, no canvas.
// Single-stroke type reads the Hershey-style Helvetica font data from Daan Rongen's Portrait Plotter
// (field/419-New-Conditions-Portrait-Plotter, helvetica.json: `[path, half advance]` per glyph from "!").
// The scanline / outline / quadtree marks themselves are Jack Grafton's plotter tool (see nodes/plotter).
import { Rng } from '@field/cascade-kit/random';
import { valueNoise1 } from '@field/cascade-kit/noise';

export type Pt = [number, number];
export type Stroke = { pts: Pt[]; dot?: boolean };

const TAU = Math.PI * 2;
const polar = (cx: number, cy: number, r: number, a: number): Pt => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];

export function line(a: Pt, b: Pt, steps = 1): Stroke {
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) pts.push([a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps]);
  return { pts };
}
export function circle(cx: number, cy: number, r: number, a0 = 0, a1 = TAU, segs = 0): Stroke {
  const n = segs || Math.max(24, Math.round(r / 2));
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) pts.push(polar(cx, cy, r, a0 + ((a1 - a0) * i) / n));
  return { pts };
}

/** A compass rose: rings, degree ticks, eight points and a tilted needle with its north half hatched. */
export function compass(cx: number, cy: number, R: number, needleDeg: number, hatch: number): Stroke[] {
  const out: Stroke[] = [];
  out.push(circle(cx, cy, R), circle(cx, cy, R * 0.94), circle(cx, cy, R * 0.62));
  for (let d = 0; d < 360; d += 5) {
    const a = ((d - 90) * Math.PI) / 180;
    const len = d % 90 === 0 ? 0.16 : d % 45 === 0 ? 0.11 : d % 15 === 0 ? 0.07 : 0.035;
    out.push({ pts: [polar(cx, cy, R * 0.94, a), polar(cx, cy, R * (0.94 - len), a)] });
  }
  // eight points: thin kites from the centre to the inner ring (long on the cardinals)
  for (let k = 0; k < 8; k++) {
    const a = ((k * 45 - 90) * Math.PI) / 180;
    const tip = k % 2 === 0 ? R * 0.9 : R * 0.62;
    const w = k % 2 === 0 ? 0.085 : 0.05;
    out.push({ pts: [polar(cx, cy, R * 0.16, a - w * 2), polar(cx, cy, tip, a), polar(cx, cy, R * 0.16, a + w * 2)] });
  }
  // needle, off true north: intuition, not a map
  const n = ((needleDeg - 90) * Math.PI) / 180;
  const L = R * 0.8, wd = R * 0.075;
  const tipN = polar(cx, cy, L, n), tipS = polar(cx, cy, L, n + Math.PI);
  const sideA = polar(cx, cy, wd, n + Math.PI / 2), sideB = polar(cx, cy, wd, n - Math.PI / 2);
  out.push({ pts: [tipN, sideA, tipS, sideB, tipN] });
  out.push(line(tipN, tipS));
  // hatch the north half (between needle axis and side B), lines parallel to the axis
  const steps = Math.max(2, Math.round(hatch));
  for (let i = 1; i < steps; i++) {
    const f = i / steps;
    const base = [sideB[0] + (cx - sideB[0]) * 0, sideB[1]];
    void base;
    const p0: Pt = [cx + (sideB[0] - cx) * f, cy + (sideB[1] - cy) * f];
    const p1: Pt = [p0[0] + (tipN[0] - cx) * (1 - f), p0[1] + (tipN[1] - cy) * (1 - f)];
    out.push({ pts: [p0, p1] });
  }
  out.push(circle(cx, cy, R * 0.028), circle(cx, cy, R * 0.012));
  return out;
}

/** Paths that leave a centre and wander outward on a smooth noise field, some ending in a small node. */
export function rays(cx: number, cy: number, count: number, rMin: number, rMax: number, meander: number, seed: number, bound: [number, number, number, number]): Stroke[] {
  const rng = new Rng(seed);
  const out: Stroke[] = [];
  for (let i = 0; i < count; i++) {
    const a0 = (i / count) * TAU + (rng.random() - 0.5) * (TAU / count) * 0.9;
    const len = rMin + (rMax - rMin) * Math.pow(rng.random(), 0.7);
    const nseed = rng.random() * 1000;
    const step = 6;
    let x = cx + Math.cos(a0) * rMin * 0.08, y = cy + Math.sin(a0) * rMin * 0.08, a = a0, s = 0;
    const pts: Pt[] = [[x, y]];
    while (s < len) {
      a += (valueNoise1(s * 0.006 + nseed) - 0.5) * meander * 0.11;
      x += Math.cos(a) * step; y += Math.sin(a) * step; s += step;
      if (x < bound[0] || x > bound[2] || y < bound[1] || y > bound[3]) break;
      pts.push([x, y]);
    }
    out.push({ pts });
    if (rng.random() < 0.55 && pts.length > 2) out.push(circle(pts[pts.length - 1][0], pts[pts.length - 1][1], 5 + rng.random() * 7, 0, TAU, 20));
  }
  return out;
}

/** Wobbling concentric rings, like growth rings or a map of the unknown. */
export function rings(cx: number, cy: number, r0: number, r1: number, n: number, amp: number, seed: number): Stroke[] {
  const out: Stroke[] = [];
  const nseed = new Rng(seed).random() * 500;
  for (let k = 0; k < n; k++) {
    const r = r0 + ((r1 - r0) * k) / Math.max(1, n - 1);
    const pts: Pt[] = [];
    const segs = Math.max(60, Math.round(r / 1.5));
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, a = t * TAU;
      // periodic noise: sample around a circle in noise space so the ring closes
      const q = valueNoise1(Math.cos(a) * 1.6 + nseed + k * 0.11) + valueNoise1(Math.sin(a) * 1.6 + nseed * 1.7 + k * 0.17);
      const rr = r * (1 + amp * (q - 1) * (0.4 + (k / n) * 0.9));
      pts.push(polar(cx, cy, rr, a));
    }
    out.push({ pts });
  }
  return out;
}

/* ---- single-stroke type ---- */
export type Glyph = { strokes: Pt[][]; adv: number };
export function parseFont(json: string): Glyph[] {
  return (JSON.parse(json) as [string, number][]).map(([path, half]) => ({
    adv: half * 2,
    strokes: path.split('M').filter((s) => s.trim()).map((s) => s.replace(/L/g, ' ').trim().split(/\s+/).map((p) => p.split(',').map(Number) as Pt)).filter((l) => l.length > 1),
  }));
}
const CAP = 21, FIRST = 33, SPACE = 10;
export function textWidth(font: Glyph[], text: string, cap: number, track: number) {
  let w = 0;
  for (const c of text) { const g = font[c.charCodeAt(0) - FIRST]; w += (g ? g.adv : SPACE) + track; }
  return (w * cap) / CAP;
}
/** Write a line of text with its baseline at y, left edge at x. Strokes are in reading order. */
export function writeText(font: Glyph[], text: string, x: number, y: number, cap: number, track = 0): Stroke[] {
  const k = cap / CAP, out: Stroke[] = [];
  let cx = 0;
  for (const c of text) {
    const g = font[c.charCodeAt(0) - FIRST];
    if (g) for (const s of g.strokes) out.push({ pts: s.map(([gx, gy]) => [x + (cx + gx) * k, y - cap + (gy - 1) * k] as Pt) });
    cx += (g ? g.adv : SPACE) + track;
  }
  return out;
}
export function strokeLength(s: Stroke) {
  let L = 0;
  for (let i = 1; i < s.pts.length; i++) L += Math.hypot(s.pts[i][0] - s.pts[i - 1][0], s.pts[i][1] - s.pts[i - 1][1]);
  return L;
}
