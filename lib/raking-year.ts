// raking-year — New Conditions Vol 1, direction 5 (Raking Light) turned onto the hero brief of 6 Nov:
// a year of research growing into the book, in the Layer stack framing. Nothing is animated but the
// light. The camera looks straight at the fore-edge of one tall pile on a dark table: every research
// file of the year is a sheet in date order (copy paper, tracing, card, kraft, toner-edged printouts,
// all different sizes, pushed in at different depths), the eight articles sit inside it as crisp
// inked bands where the work came together, and the bound book is the flush block on top.
// A slit of raking light climbs the pile in story order (Dec 2025 → Nov 2026) while the camera pulls
// back from one sheet to the whole year; at the top the lamp opens up over everything, then goes out
// and the loop dithers back to the first sheet (ordered Bayer, never an alpha fade).
// Counts: data/nc-timeline.json once it lands (weekly counts); until then a plausible placeholder
// (~1,000 files over 49 weeks, sparse in December, dense from spring).
import { existsSync, readFileSync } from 'node:fs';
import { canvas, fbm, hash2, oklch, smoothstep, vn } from './plotter-kit';

export type Props = {
  scene: string; width: number; height: number; frame: number; fps: number; loopSeconds: number; time: number;
  intensity: number; ambient: number; slit: number; exposure: number; seed: number; data: string;
};
type V3 = [number, number, number];

const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGam = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const linOk = (L: number, c: number, h: number): V3 => { const s = oklch(L, c, h); return [toLin(s[0]), toLin(s[1]), toLin(s[2])]; };
const norm = (x: number, y: number, z: number): V3 => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
const easeS = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));

const COPY = linOk(0.93, 0.007, 95);
const CARD = linOk(0.95, 0.01, 85);
const TRACING = linOk(0.8, 0.014, 235);
const KRAFT = linOk(0.68, 0.055, 68);
const PAPER = linOk(0.92, 0.01, 85);
const BOARD = linOk(0.9, 0.008, 85);
const BLACK = linOk(0.2, 0.004, 60);
const SILVER = linOk(0.6, 0.004, 250);
const SPEC: V3 = linOk(0.97, 0.006, 240);
const GROUND = linOk(0.17, 0.006, 60);

// The book's eight pieces (leaf counts as in the page direction) and placeholder weeks where each
// article came together as a proof inside the pile.
const PIECES = [
  { t: 'Human First', pages: 6, ink: 'black', week: 44 },
  { t: 'Being Human Now', pages: 28, ink: 'black', week: 27 },
  { t: 'Resonant Spaces', pages: 20, ink: 'silver', week: 21 },
  { t: 'Agency', pages: 16, ink: 'silver', week: 14 },
  { t: 'Material Library', pages: 24, ink: 'black', week: 18 },
  { t: 'Being There', pages: 16, ink: 'none', week: 31 },
  { t: 'Leave More Gaps', pages: 12, ink: 'none', week: 35 },
  { t: 'Cloud Observatory', pages: 18, ink: 'silver', week: 39 },
];
const WEEKS = 49; // 1 Dec 2025 → 2 Nov 2026

type Kind = 0 | 1 | 2 | 3 | 4 | 5 | 6; // copy, tracing, card, kraft, printout, article proof, book (leaf or board)
type Layer = { y0: number; t: number; e: number; z: number; kind: Kind; ink: number; alb: V3; gap: number; wk: number };
type Pile = { layers: Layer[]; top: number; weekY: number[]; maxE: number; source: string };
const pileCache = new Map<string, Pile>();

function weeklyCounts(dataPath: string, seed: number): { counts: number[]; source: string } {
  try {
    if (dataPath && existsSync(dataPath)) {
      const raw = JSON.parse(readFileSync(dataPath, 'utf8'));
      const arr: unknown[] = Array.isArray(raw) ? raw : Array.isArray(raw?.weeks) ? raw.weeks : [];
      const counts = arr.map((r: any) => Number(r?.count ?? r?.n ?? r?.items ?? r?.total ?? 0)).filter((n) => Number.isFinite(n));
      if (counts.length >= 8 && counts.some((n) => n > 0)) return { counts, source: 'data' };
    }
  } catch { /* fall through to the placeholder */ }
  const counts: number[] = [];
  for (let w = 0; w < WEEKS; w++) {
    // December: a handful of first experiments; spring: the pile takes off; talks make bursts
    const base = 1.5 + 30 * smoothstep(1, 22, w) - 6 * smoothstep(30, 34, w) * smoothstep(38, 34, w);
    const burst = hash2(w * 1.7 + seed, 3.1) > 0.84 ? 14 * hash2(w, seed) : 0;
    counts.push(Math.max(w === 0 ? 1 : 0, Math.round(base * (0.65 + 0.7 * hash2(w + seed, 9.2)) + burst)));
  }
  return { counts, source: 'placeholder' };
}

function buildPile(P: Props): Pile {
  const key = `${P.seed}:${P.data}`;
  if (pileCache.has(key)) return pileCache.get(key)!;
  const { counts, source } = weeklyCounts(P.data, P.seed);
  const layers: Layer[] = [];
  const weekY: number[] = [];
  let y = 0, n = 0;
  const push = (l: Omit<Layer, 'y0'>) => { layers.push({ ...l, y0: y }); y += l.t + l.gap; };
  const W = counts.length;
  for (let w = 0; w < W; w++) {
    weekY.push(y);
    const calm = smoothstep(0, W, w); // early chaos settles a little as the position forms
    for (let i = 0; i < counts[w]; i++, n++) {
      const h = hash2(n * 0.731 + P.seed, 1.37), h2 = hash2(n * 1.913, P.seed + 4.2), h3 = hash2(n * 0.377 + 9, P.seed);
      const kind: Kind = h < 0.5 ? 0 : h < 0.62 ? 1 : h < 0.72 ? 2 : h < 0.77 ? 3 : 4;
      const t = [0.1, 0.06, 0.28, 0.16, 0.1][kind];
      // sheet sizes: cards fall short, A3 and wide prints stand out past the book's edge
      const size = h2 < 0.12 ? 3 + 7 * h3 : h2 < 0.5 ? -1 - 4 * h3 : -4 - 14 * h3 ** 1.5;
      const e = size * (1 - 0.35 * calm) + (hash2(n, 5.5) - 0.5) * 6;
      const z = 6 * hash2(w * 3.7 + P.seed, 2.2) ** 1.5 * (1 - 0.4 * calm) + 1.4 * hash2(n * 2.1, 7.7) ** 2;
      const alb = [COPY, TRACING, CARD, KRAFT, COPY][kind];
      push({ t, e, z, kind, ink: kind === 4 ? 1 : 0, alb, gap: 0.004 + 0.05 * hash2(n, 3.3) ** 4 * (1 - 0.5 * calm), wk: w });
    }
    // an article comes together: its proof leaves sit square, inked to the edge
    PIECES.forEach((p, pi) => {
      if (p.week !== Math.min(w, W - 1) || W === 0) return;
      const leaves = 6;
      for (let k = 0; k < leaves; k++) push({ t: 0.1, e: -0.6 + (hash2(pi, k) - 0.5) * 0.5, z: 0.4 * hash2(k, pi), kind: 5, ink: p.ink === 'black' ? 1 : p.ink === 'silver' ? 2 : 0, alb: PAPER, gap: 0.006, wk: w });
    });
  }
  weekY.push(y);
  // the bound book on top, flush and square
  y += 0.4;
  push({ t: 1.2, e: 0, z: 0, kind: 6, ink: 0, alb: BOARD, gap: 0.01, wk: W });
  PIECES.forEach((p) => {
    for (let k = 0; k < p.pages / 2; k++) push({ t: 0.1, e: 0.15 * (hash2(k, p.pages) - 0.5), z: 0.08 * hash2(p.pages, k), kind: 6, ink: p.ink === 'black' && hash2(k, 4.4) < 0.5 ? 1 : p.ink === 'silver' && hash2(k, 4.4) < 0.5 ? 2 : 0, alb: PAPER, gap: 0.003, wk: W });
  });
  push({ t: 1.2, e: 0, z: 0, kind: 6, ink: 0, alb: BOARD, gap: 0, wk: W });
  weekY.push(y);
  let maxE = -1e9;
  for (const l of layers) maxE = Math.max(maxE, l.e);
  const pile = { layers, top: y, weekY, maxE, source };
  pileCache.set(key, pile);
  return pile;
}

function find(L: Layer[], y: number) {
  let lo = 0, hi = L.length - 1;
  if (y < L[0].y0) return -1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (L[m].y0 <= y) lo = m; else hi = m - 1; }
  return lo;
}

const LDIR = norm(-0.22, 0.93, 0.3); // the lamp: above, slightly left, grazing the face
const VDIR: V3 = [0, 0, 1];
const HV = norm(LDIR[0] + VDIR[0], LDIR[1] + VDIR[1], LDIR[2] + VDIR[2]);

/** Linear radiance at a point on the face (mm). `light(y)` is the beam on that height. */
function shade(p: Pile, x: number, y: number, P: Props, light: (y: number, x: number) => number, sweep: number, out: number[], lod = 0, cut = Infinity) {
  const s = P.seed * 3.1;
  // the pile leans and breathes a little: loose sheets never stack plumb
  const loose = 1 - smoothstep(p.weekY[p.weekY.length - 2] - 2, p.weekY[p.weekY.length - 2] + 0.5, y);
  const yy = y + (fbm(x * 0.015 + s, y * 0.012, 2) - 0.5) * 0.8 * loose * smoothstep(0, 6, y);
  const i = find(p.layers, yy);
  if (i < 0) {
    // the table, seen low: dark, a little sheen where the slit spills
    const m = fbm(x * 0.08 + 9, y * 0.6, 3);
    const a = 0.7 + 0.6 * m, I = light(0, x) * 0.25 * smoothstep(-6, 0, y);
    out[0] = GROUND[0] * a * (P.ambient + I); out[1] = GROUND[1] * a * (P.ambient + I); out[2] = GROUND[2] * a * (P.ambient + I);
    return;
  }
  const l = p.layers[i];
  const f = (yy - l.y0) / l.t;
  const endRough = (vn(yy * 3 + i * 0.37, s) - 0.5) * (l.kind >= 5 ? 0.15 : 1.4);
  if (x > l.e + endRough || l.y0 > cut) {
    // past a sheet's end: the room behind, nearly black
    out[0] = GROUND[0] * 0.08 * P.ambient; out[1] = GROUND[1] * 0.08 * P.ambient; out[2] = GROUND[2] * 0.08 * P.ambient;
    return;
  }
  if (f > 1) {
    // air between loose sheets: the sheet's own top face, receding into shadow under the next one
    const g = (yy - l.y0 - l.t) / Math.max(1e-4, l.gap), k = (0.05 + 0.18 * (1 - g)) * (P.ambient * 4 + P.intensity * light(yy, x) * 0.35);
    out[0] = l.alb[0] * k; out[1] = l.alb[1] * k; out[2] = l.alb[2] * k;
    return;
  }
  // leaf edge: rounded across its thickness, wavy and fibrous along x
  const wav = (fbm(x * 0.09 + i * 3.1, i * 1.7 + s, 2) - 0.5) * (l.kind >= 5 ? 0.25 : 0.7);
  const k = (f - 0.5) * (l.kind === 2 || l.kind === 6 && l.t > 1 ? 0.7 : 1.2) * (1 - lod * 0.8) + wav;
  const fib = vn(x * 7 + i * 13, yy * 40);
  const fx = (fib - 0.5) * (l.kind === 1 ? 0.15 : 0.55);
  let [nx, ny, nz] = norm(fx, k, 1);
  let crev = 1 - 0.75 * (1 - lod * 0.85) * smoothstep(l.kind >= 5 ? 0.18 : 0.28, 0, Math.min(f, 1 - f));
  // a leaf set back from the face sits in the shadow of the one above it standing proud
  const above = i + 1 < p.layers.length ? p.layers[i + 1] : null;
  if (above && x < above.e) {
    const proud = l.z - above.z;
    if (proud > 0 && (1 - f) * l.t < proud * (LDIR[1] / LDIR[2]) * 0.06) crev *= 0.2;
  }
  crev *= Math.exp(-l.z * 0.38); // deep in the pile less light gets in
  let a: V3 = [l.alb[0] * crev, l.alb[1] * crev, l.alb[2] * crev];
  let ks = 0.02, sh = 8;
  if (l.kind === 1) ks = 0.06; // tracing has a little gloss
  if (l.ink === 1) {
    const cov = l.kind === 4 ? smoothstep(0.55, 0.62, fbm(x * 0.05 + i, i * 0.3, 2)) : smoothstep(0.45, 0.55, fbm(x * 0.2 + i * 2.3, i * 0.7, 3));
    for (let c = 0; c < 3; c++) a[c] = a[c] * (1 - cov) + BLACK[c] * 0.25 * cov;
    ks += 0.08 * cov; sh = 20;
  } else if (l.ink === 2) {
    const cov = smoothstep(0.42, 0.52, fbm(x * 0.2 + i * 2.3, i * 0.7, 3));
    for (let c = 0; c < 3; c++) a[c] = a[c] * (1 - cov) + SILVER[c] * 0.3 * cov;
    ks += 6 * cov; sh = 34;
    const ang = vn(x * 4 + i, i * 0.3) * 6.283, t = vn(x * 4, i + 0.5) * 0.3 * cov;
    [nx, ny, nz] = norm(nx * 0.5 + Math.cos(ang) * t, ny * 0.5 + Math.sin(ang) * t, 1);
  }
  const I = P.intensity * light(yy, x);
  let r = a[0] * P.ambient, g = a[1] * P.ambient, b = a[2] * P.ambient;
  if (I > 0) {
    const lx = LDIR[0] + sweep, ly = LDIR[1], lz = LDIR[2];
    const ll = Math.hypot(lx, ly, lz);
    const ndl = Math.max(0, (nx * lx + ny * ly + nz * lz) / ll);
    r += a[0] * ndl * I; g += a[1] * ndl * I; b += a[2] * ndl * I;
    const hx = lx / ll + VDIR[0], hy = ly / ll + VDIR[1], hz = lz / ll + VDIR[2], hl = Math.hypot(hx, hy, hz);
    const ndh = Math.max(0, (nx * hx + ny * hy + nz * hz) / hl);
    const sp = ks * ndh ** sh * I * Math.min(1, ndl * 5);
    r += sp * SPEC[0]; g += sp * SPEC[1]; b += sp * SPEC[2];
  }
  void HV;
  out[0] = r; out[1] = g; out[2] = b;
}

/* ---------------- timeline ---------------- */
const BAYER8 = (() => {
  const m = [[0, 2], [3, 1]];
  let b = m;
  for (let n = 2; n < 8; n *= 2) {
    const nb: number[][] = [];
    for (let y = 0; y < n * 2; y++) { nb.push([]); for (let x = 0; x < n * 2; x++) nb[y].push(4 * b[y % n][x % n] + m[Math.floor(y / n)][Math.floor(x / n)]); }
    b = nb;
  }
  return b.map((r) => r.map((v) => (v + 0.5) / 64));
})();

const CLIMB_END = 0.76, HOLD_END = 0.93;

/** Camera and light at loop time u (0..1). */
function state(p: Pile, u: number, P: Props) {
  const wy = p.weekY, last = wy.length - 1;
  const climb = Math.min(1, Math.max(0, (u - 0.03) / (CLIMB_END - 0.03)));
  // story order, one week after another; slow start (the first sheets), the book in the last stretch
  const g = (climb ** 1.25) * last;
  const gi = Math.min(last - 1, Math.floor(g)), gf = g - gi;
  const yc = wy[gi] + (wy[gi + 1] - wy[gi]) * gf;
  const zoomTo = Math.max(4, yc * 1.32 + 1.2);
  const full = p.top * 1.3 + 2;
  const open = smoothstep(CLIMB_END, CLIMB_END + 0.06, u);
  const Hv = zoomTo + (full - zoomTo) * open;
  const Wv = Hv * 0.8;
  const e0 = p.layers[0].e;
  const xr = (e0 + Wv * 0.38) + (p.maxE + Wv * 0.12 - (e0 + Wv * 0.38)) * smoothstep(4, 40, Hv);
  const bottom = -Hv * 0.1;
  const on = smoothstep(0.0, 0.04, u) * smoothstep(0.99, HOLD_END, u);
  const half = Math.max(0.35, Hv * P.slit);
  const wide = open; // the lamp opens over the whole pile at the top
  const light = (y: number, x = 0) => {
    const d = Math.abs(y - (yc - half * 0.6));
    const slit = smoothstep(half * 1.8, half * 0.4, d);
    const trail = y < yc ? 0.06 : 0; // what has been lit keeps a little of it
    const pool = 0.06 + 0.94 * Math.exp(-(((x - (xr - Wv * 0.95)) / (Wv * 0.42)) ** 2)) * (0.55 + 0.45 * smoothstep(p.top * 0.1, p.top, y));
    return on * Math.max(slit * (1 - wide * 0.6), trail, wide * 0.9 * smoothstep(-2, 2, y) * pool);
  };
  const sweep = (u - (CLIMB_END + HOLD_END) / 2) * 1.4 * wide; // a slow pan of the lamp at the top: the silver flashes
  return { Hv, Wv, xr, bottom, light, sweep, cut: u >= CLIMB_END ? Infinity : yc };
}

export function pileSource(P: Props) { return buildPile(P).source; }

export async function renderFrame(P: Props) {
  const W = Math.max(16, P.width), H = Math.max(16, P.height), n = W * H;
  const frames = Math.max(1, Math.round(P.loopSeconds * P.fps));
  const f = ((Math.round(P.frame) % frames) + frames) % frames;
  const u = P.time >= 0 ? P.time : f / frames;
  const p = buildPile(P);

  const draw = (uu: number) => {
    const st = state(p, uu, P);
    const img = new Float32Array(n * 3);
    const mmpp = st.Hv / H;
    const ss = mmpp > 0.04 ? 4 : 2; const lod = smoothstep(0.03, 0.14, mmpp);
    const o = [0, 0, 0];
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
        const x = st.xr - st.Wv + (px + (sx + hash2(px * 1.3 + sy, py * 0.7 + sx * 3.1)) / ss) * mmpp;
        const y = st.bottom + st.Hv - (py + (sy + hash2(py * 0.9 + sx, px * 1.1 + sy * 2.7)) / ss) * mmpp;
        shade(p, x, y, P, st.light, st.sweep, o, lod, st.cut);
        r += o[0]; g += o[1]; b += o[2];
      }
      const j = (py * W + px) * 3, k = ss * ss;
      img[j] = r / k; img[j + 1] = g / k; img[j + 2] = b / k;
    }
    return img;
  };

  let img = draw(u);
  if (P.scene === 'loop' && u > HOLD_END + 0.02) {
    // in the dark, the pile dithers back to the first sheet
    const q = smoothstep(HOLD_END + 0.02, 1, u);
    const alt = draw(0);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (BAYER8[(y >> 1) & 7][(x >> 1) & 7] < q) { const j = (y * W + x) * 3; img[j] = alt[j]; img[j + 1] = alt[j + 1]; img[j + 2] = alt[j + 2]; }
    }
  }

  const { cv, g } = canvas(W, H);
  const id = g.createImageData(W, H);
  const d = id.data as Uint8ClampedArray;
  for (let i = 0; i < n; i++) {
    const dn = (hash2(i * 0.0137 + 0.5, f * 0.71 + 0.3) - 0.5) / 255;
    for (let c = 0; c < 3; c++) d[i * 4 + c] = Math.round(Math.min(1, Math.max(0, toGam(1 - Math.exp(-img[i * 3 + c] * P.exposure)) + dn)) * 255);
    d[i * 4 + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  return cv;
}
