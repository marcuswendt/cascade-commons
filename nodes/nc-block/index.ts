// nc-block — New Conditions Vol 1 "Human First", motion direction 1, The Block (round 2: toys).
// The book as a stack of ~70 thin sheets (18 × 25 cm, about a 1.5 cm block), seen at an angle. Each
// of the 8 pieces is a band of sheets; its pen colour, plot marks and the silver and black plates
// sit in the paper as a volume, so every face (fore-edge, a cut through the pages, a lifted page)
// shows the print that is really there. A deformation mode plays with the stack and returns it to a
// clean book: shear, twist, riffle (pages flip over the spine and back), wave, explode, or a combo.
// Every mode is stepped: offsets in whole steps, angles in whole increments, sheets in groups.
//
// Rendering: each sheet (or a strip / column of it) is a rigid box. Boxes are rasterised into a
// supersampled z-buffer (deferred: face id + page coordinates per sample), then shaded once per
// sample. Light is per pixel from the geometry: paper and inks take a diffuse term; the silver plate
// and the masthead take a positional specular, so the highlight travels as sheets move or turn.
// All colour is OKLCH: lighting changes L only; inks never blend except by supersample coverage.
//
// Loop: `frame` 1..loopFrames maps to t = 0..1; every mode is the clean book at t = 0 and t = 1.
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { canvas, clamp01, fbm, hash1, oklch, savePng, smoothstep, vn } from '../../lib/plotter-kit';

export const definition = {
  apiVersion: 1,
  label: 'NC Block',
  description: 'Renders one frame of the New Conditions book as a stack of printed sheets that a deformation mode (shear, twist, riffle, wave, explode) plays with and returns to a clean book.',
  category: 'project',
  tags: ['nc', 'block', 'book', 'loop'],
  icon: 'Box',
  runsOn: 'server',
  inputs: {},
  outputs: {
    image: { kind: 'data', type: 'image', description: 'The rendered frame as a PNG.' },
  },
  props: {
    mode: { type: 'string', control: 'select', options: ['shear', 'twist', 'riffle', 'spread', 'wave', 'explode', 'combo'], default: 'shear', label: 'Mode (shear · twist · riffle · spread · wave · explode · combo)', description: 'Deformation the stack plays through over the loop; combo chains the modes in Combo.' },
    combo: { type: 'string', default: 'twist,riffle,explode', label: 'Combo: modes in order', description: 'Comma-separated modes played in order when Mode is combo.' },
    width: { type: 'int', default: 540, label: 'Width (px)', description: 'Frame width in px (minimum 16).' },
    height: { type: 'int', default: 676, label: 'Height (px; even for H.264)', description: 'Frame height in px; keep it even for H.264.' },
    ss: { type: 'int', default: 3, label: 'Supersampling (per axis)', description: 'Supersampling factor per axis, clamped to 1..4.' },
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F; 1 = loop start)', description: 'Frame number, usually $F; 1 is the loop start and it wraps every loopFrames.' },
    loopFrames: { type: 'int', default: 120, label: 'Loop length (frames)', description: 'Loop length in frames (minimum 2); the book is clean at both ends.' },
    amount: { type: 'float', default: 1, label: 'Amount (scales the peak deformation)', description: 'Multiplier on the peak deformation; 1 is the designed amount.' },
    sheetT: { type: 'float', default: 0.021, label: 'Sheet thickness (cm; 0.021 = a 1.6 cm block)', description: 'Thickness of one sheet in cm (0.021 gives a 1.6 cm block).' },
    yaw: { type: 'float', default: 30, label: 'View yaw (deg)', description: 'Orthographic view yaw around the stack, in degrees.' },
    pitch: { type: 'float', default: 17, label: 'View pitch (deg)', description: 'Orthographic view pitch above the ground, in degrees.' },
    fill: { type: 'float', default: 0.94, label: 'Scene size in frame', description: 'Fraction 0..1 of the frame the fitted scene fills.' },
    sheen: { type: 'float', default: 1, label: 'Silver sheen', description: 'Strength of the silver-ink specular highlight; 0 is matte.' },
    seed: { type: 'int', default: 3, label: 'Seed', description: 'Random seed for sheet tone, columns, groups and jitter.' },
    copies: { type: 'int', default: 1, label: 'Copies (1 = one book; 500 = the print run, 36,000 sheets; shear/twist only)', description: 'Number of books; above 1 renders the print run as a stack (shear and twist only).' },
    layout: { type: 'string', control: 'select', options: ['tower', 'pallet'], default: 'tower', label: 'Run layout (tower = one column of books; pallet = a block)', description: 'Print-run layout: tower is one column of books, pallet is a gridX × gridZ block.' },
    gridX: { type: 'int', default: 4, label: 'Pallet: books across', description: 'Books across the pallet (pallet layout only).' },
    gridZ: { type: 'int', default: 5, label: 'Pallet: books deep', description: 'Books deep on the pallet (pallet layout only).' },
    fit: { type: 'string', control: 'select', options: ['loop', 'crop'], default: 'loop', label: 'Framing (loop = fit the whole loop; crop = a window of cropH cm)', description: 'Print-run framing: loop fits the whole loop, crop shows a window cropH cm tall.' },
    cropH: { type: 'float', default: 40, label: 'Crop: visible height (cm)', description: 'Visible stack height in cm when Framing is crop.' },
    cropY: { type: 'float', default: 0.5, label: 'Crop: window centre (fraction of stack height)', description: 'Crop window centre as a 0..1 fraction of the stack height.' },
    twist: { type: 'float', default: 0, label: 'Run: twist on top of the shear (deg peak; mode twist uses 24 if 0)', description: 'Print-run peak twist in degrees on top of the shear; mode twist uses 24 when 0.' },
    jitter: { type: 'float', default: 1, label: 'Run: per-sheet jitter inside groups', description: 'Print-run per-sheet jitter inside groups; 0 keeps groups rigid.' },
    colScale: { type: 'float', default: 1, label: 'Run: shear column width scale', description: 'Print-run multiplier on the shear column widths.' },
    out:{ type: 'string', default: 'renders/page-nc-block/_work', label: 'Work folder', description: 'Folder the frame PNG is written to, named after the node id.' },
  },
} as const satisfies NodeDefinition;

type Props = NodeExecutionContext<typeof definition>['props'];
type RGB = [number, number, number];
type V3 = [number, number, number];
type Sheet = { piece: number; k: number; n: number; t: number; tone: number; cover: boolean; y0: number; band: number };
type Piece = { title: string; pen: RGB; n: number };
/** A rigid box: page-local (px, py, pz) with px in [x0,x1], py in [0,t], pz in [z0,z1]; world = M·local + T. */
type Cell = { s: number; x0: number; x1: number; z0: number; z1: number; M: number[]; T: V3 };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any;

/** The book's fixed facts: page size (fore-edge 25 cm faces the viewer, spine at the back), pieces, inks. */
function book() {
  const pieces: Piece[] = [
    { title: 'Human First', pen: [0.84, 0.17, 95], n: 8 },
    { title: 'Being Human Now', pen: [0.55, 0.2, 262], n: 10 },
    { title: 'Resonant Spaces', pen: [0.64, 0.18, 150], n: 9 },
    { title: 'Agency', pen: [0.6, 0.22, 28], n: 8 },
    { title: 'Material Library', pen: [0.6, 0.12, 115], n: 10 },
    { title: 'Being There', pen: [0.7, 0.18, 52], n: 9 },
    { title: 'Leave More Gaps', pen: [0.66, 0.22, 355], n: 8 },
    { title: 'Cloud Observatory', pen: [0.72, 0.12, 228], n: 8 },
  ];
  return {
    BX: 25, BZ: 18, pieces,
    paper: [0.975, 0.004, 95] as RGB, silver: [0.76, 0.007, 250] as RGB, black: [0.21, 0.004, 60] as RGB,
  };
}
function INK() { return { paper: 0, pen: 1, silver: 2, black: 3 }; }

function buildSheets(pieces: Piece[], sheetT: number, seed: number): Sheet[] {
  const out: Sheet[] = [];
  let y = 0;
  const coverT = sheetT * 1.8;
  // bottom to top: back cover, piece 08 … 01, front cover. band: 0 = back cover … 9 = front cover
  out.push({ piece: -1, k: 0, n: 1, t: coverT, tone: 0, cover: true, y0: y, band: 0 }); y += coverT;
  for (let p = pieces.length - 1; p >= 0; p--) {
    const n = pieces[p].n;
    for (let k = n - 1; k >= 0; k--) {
      const h = hash1(seed * 13.1 + out.length * 7.7);
      out.push({ piece: p, k, n, t: sheetT, tone: (h - 0.5) * 0.03, cover: false, y0: y, band: pieces.length - p });
      y += sheetT;
    }
  }
  out.push({ piece: -2, k: 0, n: 1, t: coverT, tone: 0, cover: true, y0: y, band: pieces.length + 1 });
  return out;
}

function buildColumns(BX: number, seed: number): number[] {
  const widths = [2.2, 3.0, 3.8, 4.6, 2.6, 1.6];
  const xs = [0];
  let x = 0, i = 0;
  while (x < BX - 1.2) {
    const w = widths[Math.floor(hash1(seed * 3.3 + i * 5.1) * widths.length)];
    x = Math.min(BX, x + w);
    if (BX - x < 1.0) x = BX;
    xs.push(x); i++;
  }
  if (xs[xs.length - 1] < BX) xs.push(BX);
  return xs;
}

function fr(v: number) { return v - Math.floor(v); }
/** v into [0, p) */
function wrap(v: number, p: number) { return v - Math.floor(v / p) * p; }
/** v into (0, p]: a far edge (x1, z1) of a tile stays on its own tile */
function wrapUp(v: number, p: number) { return v - Math.ceil(v / p - 1e-6) * p + p; }

/** Each piece's plot, as a field in (x along the page, w across the band of pages). */
function penMark(p: number, x: number, w: number): boolean {
  switch (p) {
    case 0: { const r = Math.hypot(x - 8.5, w - 2.6); return r < 13 && fr(r / 0.95) < 0.34; } // rings
    case 1: return fbm(x * 0.28 + w * 0.16, w * 0.34 - x * 0.05, 3) > 0.6; // brush drawing
    case 2: { const dx = x - 16, dw = w - 2.2, r = Math.hypot(dx, dw); return r < 11 && fr(r / 0.8) < 0.4 && vn(Math.atan2(dw, dx) * 4 + 7, r * 0.9) > 0.36; } // sound rings
    case 3: { const qx = Math.floor(x / 0.42), qw = Math.floor(w / 0.42); const r = Math.hypot((qx * 0.42 - 12) * 0.95, (qw * 0.42 - 2.6) * 1.35); return r < 10 && fr(r / 0.85) < 0.55 && hash1(qx * 12.9898 + qw * 78.233) > 0.22; } // fingerprint pixels
    case 4: { const v = fbm(x * 0.16 + 3, w * 0.2 + 1, 3) * 7; return fr(v) < 0.15; } // contours
    case 5: { const a = Math.atan2(w + 4, x - 12.5), r = Math.hypot(x - 12.5, w + 4); return r > 6.2 && fr(a * 46 / Math.PI) < 0.42; } // sunburst
    case 6: { const row = Math.floor(w / 0.6); if (fr(w / 0.6) > 0.5) return false; const seg = Math.floor(x / 1.5 + hash1(row * 3.7) * 4); return hash1(row * 11.3 + seg * 1.7) > 0.42; } // gaps
    case 7: return fr((w + 0.9 * Math.sin(x * 0.42 + w * 0.25)) / 0.72) < 0.32; // cloud waves
  }
  return false;
}

/** Which ink sits at page point (px, pz) of a sheet. */
function inkAt(sh: Sheet, px: number, pz: number, seed: number): number {
  const { BX, BZ } = book(), I = INK();
  if (sh.cover) return coverInk(sh, px, pz);
  const p = sh.piece, k = sh.k;
  const w = k * 0.62 + (BZ - pz) * 0.55; // the plot runs across the band: the fore-edge shows it page by page
  // black plate: two wavy strokes per band, bleeding off every page so they run down the edge
  for (let j = 0; j < 2; j++) {
    const cx = 2 + hash1(seed + p * 17.3 + j * 5.9) * 21;
    const dx = 1.4 * Math.sin(w * 0.2 + j * 2.1 + p) + 0.35 * Math.sin(pz * 0.3 + j);
    if (Math.abs(px - cx - dx) < 0.3 + 0.08 * j) return I.black;
  }
  // the head edge: one black stroke per band running back along the page
  const cz = 3 + hash1(seed * 2 + p * 5.3) * 12 + 1.2 * Math.sin(k * 0.22 + p * 1.7) + 0.4 * Math.sin(px * 0.5);
  if (px > BX - 2.5 && Math.abs(pz - cz) < 0.32) return I.black;
  // pen bleed bars: the band's colour along the fore-edge and the head (what makes a band read when thin)
  const hb = hash1(seed * 7 + p * 31.1 + k * 3.3);
  if (hb < 0.42 && pz > BZ - 0.8 && hash1(Math.floor(px / 3.1) + hb * 50) > 0.2) return I.pen;
  if (hb > 0.7 && px > BX - 0.8 && hash1(Math.floor(pz / 2.3) + hb * 70) > 0.25) return I.pen;
  // the piece's plot, on its plotted pages, in the part of the page it was plotted on
  const plotted = hash1(seed * 3 + p * 9.1 + k * 1.37) < 0.7;
  const wa = 1 + hash1(seed * 5 + p * 2.7) * 9, wb = wa + 9 + hash1(seed * 9 + p) * 6;
  if (plotted && px > wa && px < wb && penMark(p, px, w)) return I.pen;
  // silver plate: the duotone artwork spread, three pages in the middle of the band
  const a0 = Math.floor(sh.n * 0.35);
  if (k >= a0 && k < a0 + 3 && fbm(px * 0.17 + p * 4.1, pz * 0.17 + k * 0.03, 3) > 0.5) return I.silver;
  if (hb > 0.55 && hb < 0.68 && px > BX - 3 && pz > 6 && pz < 13) return I.silver;
  return I.paper;
}

/** The front cover: paper, the black stone, silver plot pixels across it (masthead set separately). */
function coverInk(sh: Sheet, px: number, pz: number): number {
  const I = INK();
  if (sh.piece === -1) return I.paper; // back cover
  const q = 0.3, qx = Math.floor(px / q) * q, qz = Math.floor(pz / q) * q;
  const ex = (qx - 13.5) / 7.6, ez = (qz - 11.6) / 4.4;
  const rr = Math.hypot(ex * 0.9 + ez * 0.35, ez);
  const lump = (fbm(qx * 0.22 + 4, qz * 0.22 + 9, 3) - 0.5) * 0.7;
  if (rr < 1 + lump) {
    const cell = hash1(Math.floor(qx / q) * 3.1 + Math.floor(qz / q) * 17.7);
    if (cell < 0.6 * smoothstep(0.42, 0.62, fbm(qx * 0.25 + 2, qz * 0.25 + 5, 3))) return I.silver;
    return I.black;
  }
  return I.paper;
}

/* ---- small linear algebra ---- */
function I3() { return [1, 0, 0, 0, 1, 0, 0, 0, 1]; }
function rotY(a: number) { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; }
/** About the x axis, lifting +z toward +y (a page hinged at the spine, fore-edge rising). */
function rotX(a: number) { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, s, 0, -s, c]; }
function mul(A: number[], B: number[]) {
  const o = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j];
  return o;
}
function mv(M: number[], v: number[]): V3 { return [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]]; }
function norm(v: number[]): V3 { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
function dot(a: number[], b: number[]) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
/** Rotation M about pivot C (world), then translate by d: T = C + d - M·C. */
function about(M: number[], C: number[], d: number[]): V3 { const mc = mv(M, C); return [C[0] + d[0] - mc[0], C[1] + d[1] - mc[1], C[2] + d[2] - mc[2]]; }

/* ---- time ---- */
/** 0 → 1 → 0 over the loop: rise between a0..a1, fall between b0..b1. */
function env(t: number, a0 = 0.1, a1 = 0.4, b0 = 0.6, b1 = 0.9) {
  return smoothstep(a0, a1, t) * (1 - smoothstep(b0, b1, t));
}
function qz(v: number, step: number) { return Math.round(v / step) * step; }

/* ---- the modes: each returns the cells at loop time t (clean book at t = 0 and 1) ---- */
type Ctx3 = { sheets: Sheet[]; xs: number[]; BX: number; BZ: number; P: Props; amt: number };

function flat(c: Ctx3, s: number, x0 = 0, x1 = c.BX, z0 = 0, z1 = c.BZ, M = I3(), T: V3 = [0, c.sheets[s].y0, 0]): Cell {
  return { s, x0, x1, z0, z1, M, T };
}

function modeShear(c: Ctx3, t: number): Cell[] {
  const { sheets, xs, BX, P } = c, ns = sheets.length, nc = xs.length - 1;
  const L = 3, step = 1.35 * c.amt;
  const ramp = (a: number, b: number) => -0.35 + 1.75 * clamp01((t - a) / (b - a));
  const fRise = ramp(0.08, 0.42), fSet = ramp(0.56, 0.92);
  const out: Cell[] = [];
  // the stack opens a little where the field is active, so the ledges have air under them
  const lift = new Float32Array(ns);
  for (let s = 1; s < ns; s++) {
    const a = clamp01((fRise - (1 - s / ns)) / 0.3) * (1 - clamp01((fSet - (1 - s / ns)) / 0.3));
    lift[s] = lift[s - 1] + (s % 4 === 0 ? qz(0.11 * c.amt * a, 0.055) : 0);
  }
  for (let k = 0; k < nc; k++) {
    const xc = (xs[k] + xs[k + 1]) / 2;
    const q = [3, 4, 6, 8, 5, 4][Math.floor(hash1(P.seed * 5.7 + k * 2.9) * 6)];
    const off = Math.floor(hash1(P.seed + k * 8.3) * q);
    for (let s = 0; s < ns; s++) {
      const g = Math.floor((s + off) / q);
      const sc = g * q - off + q / 2;
      const sn = 1 - sc / ns + 0.14 * (xc / BX - 0.5);
      const a = clamp01((fRise - sn) / 0.3) * (1 - clamp01((fSet - sn) / 0.3));
      let lv = 0;
      if (a > 0) {
        const n = (vn(k * 0.55 + P.seed * 1.3, g * q * 0.06 - t * 2.2) - 0.5) * 2 * 1.6 + (hash1(k * 7.1 + g * 3.3 + P.seed) - 0.5) * 0.35;
        lv = Math.max(-L, Math.min(L, Math.round(n * L * smoothstep(0, 1, a))));
      }
      out.push(flat(c, s, xs[k], xs[k + 1], 0, c.BZ, I3(), [0, sheets[s].y0 + lift[s], lv * step]));
    }
  }
  return out;
}

/** Twist: sheets turn about the vertical axis in stepped groups, opening into a spiral staircase. */
function modeTwist(c: Ctx3, t: number): Cell[] {
  const { sheets, BX, BZ } = c, ns = sheets.length;
  const q = 4, G = Math.ceil(ns / q);
  const e = qz(env(t, 0.06, 0.44, 0.56, 0.94), 1 / 10); // stepped in tenths
  const turn = (150 * Math.PI / 180) * c.amt, inc = 7.5 * Math.PI / 180;
  const lift = 0.16 * c.amt; // cm opened between groups at full twist
  const out: Cell[] = [];
  for (let s = 0; s < ns; s++) {
    const g = Math.floor(s / q);
    // a stepped spiral: the angle grows with the group, eased so the top turns furthest
    const th = qz(e * turn * Math.pow(g / (G - 1), 1.15), inc);
    const M = rotY(th);
    const y = sheets[s].y0 + g * lift * e;
    out.push({ s, x0: 0, x1: BX, z0: 0, z1: BZ, M, T: about(M, [BX / 2, 0, BZ / 2], [0, y, 0]) });
  }
  return out;
}

/** Riffle: pages flip over the spine (at the back) in stepped groups, pieces flashing past, then
 * flip back in reverse. Pages curl as they go: each page is four strips, the tip lagging. */
function modeRiffle(c: Ctx3, t: number): Cell[] {
  const { sheets, BX, BZ } = c, ns = sheets.length;
  const q = 2, strips = 4, w = 0.22;
  const tt = t < 0.5 ? t : 1 - t; // the return is the flip played backwards
  const f = (-0.02 + (1 + w + 0.06) * clamp01((tt - 0.06) / (0.44 - 0.06))) * Math.min(1, c.amt + 0.001);
  const out: Cell[] = [];
  const topY = sheets[ns - 1].y0 + sheets[ns - 1].t;
  for (let s = 0; s < ns; s++) {
    const sh = sheets[s];
    if (s === 0) { out.push(flat(c, s)); continue; } // the back cover stays down
    const g = Math.floor((ns - 1 - s) / q), G = Math.ceil((ns - 1) / q);
    const r = g / G; // 0 = top group, flips first
    const a = qz(Math.PI * clamp01((f - r) / w), Math.PI / 12); // 15° steps
    // the hinge rides from the page's place in the stack to its place in the flipped pile
    const yFlip = topY - sh.y0 - sh.t + sheets[0].t;
    const yp = sh.y0 + (yFlip - sh.y0) * (a / Math.PI);
    let pivot: V3 = [0, yp, 0];
    const curl = 0.5 * Math.sin(a);
    for (let k = 0; k < strips; k++) {
      const ak = a - curl * (k / strips) * (a < Math.PI / 2 ? 1 : -1) * 0.6;
      const M = rotX(ak);
      const zk = (k * BZ) / strips;
      const mz = mv(M, [0, 0, zk]);
      out.push({ s, x0: 0, x1: BX, z0: zk, z1: zk + BZ / strips, M, T: [pivot[0] - mz[0], pivot[1] - mz[1], pivot[2] - mz[2]] });
      const e = mv(M, [0, 0, BZ / strips]);
      pivot = [pivot[0] + e[0], pivot[1] + e[1], pivot[2] + e[2]];
    }
  }
  return out;
}

/** Spread: the stack slides out across the table like a spread deck, a stepped staircase of sheet
 * groups (every piece's band shows as steps), a ripple running along the stairs, then gathers back. */
function modeSpread(c: Ctx3, t: number): Cell[] {
  const { sheets, BX, BZ } = c, ns = sheets.length;
  const q = 3, G = Math.ceil(ns / q);
  const e = qz(env(t, 0.06, 0.4, 0.6, 0.94), 1 / 8);
  const out: Cell[] = [];
  for (let s = 0; s < ns; s++) {
    const g = Math.floor(s / q);
    const r = g / (G - 1); // 0 bottom .. 1 top
    // the spread: higher groups slide further left and forward; a stepped ripple travels up the stairs
    const ph = 2 * Math.PI * (r * 2.5 - 2 * t);
    // the stairs run mostly toward the viewer (depth reads as height in a 4:5 frame)
    const dx = qz(-e * c.amt * (r * 6 - 3) + e * c.amt * 1.1 * Math.sin(ph), 0.45);
    const dz = qz(e * c.amt * (r * 15 - 7.5) + e * c.amt * 1.2 * Math.cos(ph), 0.45);
    const th = qz(e * c.amt * (r - 0.5) * 16 * Math.PI / 180, 4 * Math.PI / 180);
    const M = rotY(th);
    out.push({ s, x0: 0, x1: BX, z0: 0, z1: BZ, M, T: about(M, [BX / 2, 0, BZ / 2], [dx, sheets[s].y0, dz]) });
  }
  return out;
}

/** Wave: a stepped sine travels down through the stack; groups slide out and back, bulging mid-block. */
function modeWave(c: Ctx3, t: number): Cell[] {
  const { sheets, BX, BZ } = c, ns = sheets.length;
  const q = 3, step = 0.7, e = qz(env(t, 0.05, 0.3, 0.7, 0.95), 1 / 6);
  const out: Cell[] = [];
  for (let s = 0; s < ns; s++) {
    const g = Math.floor(s / q), sc = g * q + q / 2;
    const ph = 2 * Math.PI * (sc / 34 - 2 * t);
    const bulge = 0.45 + 0.55 * Math.sin(Math.PI * sc / ns);
    const dz = qz(5 * c.amt * e * bulge * Math.sin(ph), step);
    const dx = qz(2.4 * c.amt * e * bulge * Math.cos(ph + 0.6), step);
    const dy = e * g * 0.13 * c.amt; // the stack breathes open so the wave has room to show
    out.push(flat(c, s, 0, BX, 0, BZ, I3(), [dx, sheets[s].y0 + dy, dz]));
  }
  return out;
}

/** Explode: each piece's band (and the covers) lifts off on a stepped path, turns, hangs, then
 * drops back into order. Positions move in held steps, like a frame-by-frame machine. */
function modeExplode(c: Ctx3, t: number): Cell[] {
  const { sheets, BX, BZ, P } = c, ns = sheets.length;
  const nb = 10;
  const out: Cell[] = [];
  for (let s = 0; s < ns; s++) {
    const b = sheets[s].band;
    // staggered by band: the top lifts first and lands last
    const lag = (nb - 1 - b) * 0.018;
    const raw = env(t, 0.06 + lag, 0.34 + lag, 0.6 - lag, 0.9 - lag);
    const p = qz(raw, 1 / 5); // five held positions on the way out
    const hx = (hash1(P.seed * 3.1 + b * 7.7) - 0.5) * 2, hz = (hash1(P.seed * 5.3 + b * 3.9) - 0.5) * 2;
    const dy = p * b * 1.55 * c.amt;
    const dx = qz(p * hx * 7 * c.amt, 0.5), dz = qz(p * hz * 6 * c.amt, 0.5);
    const th = qz(p * (hash1(b * 11.1 + P.seed) - 0.5) * 70 * Math.PI / 180 * c.amt, 7.5 * Math.PI / 180);
    const M = rotY(th);
    out.push({ s, x0: 0, x1: BX, z0: 0, z1: BZ, M, T: about(M, [BX / 2, 0, BZ / 2], [dx, sheets[s].y0 + dy, dz]) });
  }
  return out;
}

function cellsAt(c: Ctx3, mode: string, t: number, combo: string[]): Cell[] {
  if (mode === 'combo') {
    const n = Math.max(1, combo.length);
    const i = Math.min(n - 1, Math.floor(t * n));
    return cellsAt(c, combo[i] || 'shear', t * n - i, combo);
  }
  switch (mode) {
    case 'twist': return modeTwist(c, t);
    case 'riffle': return modeRiffle(c, t);
    case 'wave': return modeWave(c, t);
    case 'spread': return modeSpread(c, t);
    case 'explode': return modeExplode(c, t);
    default: return modeShear(c, t);
  }
}

/* ---- the print run: copies × book sheets as one stack of layers (copies > 1) ----
 * Every layer is one book sheet tiled gx × gz across the block (all books lie the same way, so a
 * layer of a pallet is the same page repeated); layer s shows book sheet s mod nb. The field is
 * written relative to a window of height Hf (the whole stack for a pallet, the crop for a tower):
 * ledges are multiples of a base unit of ~2.8% of Hf, offsets in whole output pixels. */
type Run = {
  nb: number; bookH: number; tAvg: number; gx: number; gz: number; gy: number; ns: number;
  bx: number; bz: number; Hf: number; fieldY0: number; up: boolean; anchor: number;
  xs: number[]; S0: number; shearAmt: number; twistRad: number;
};
/** A slab: layers s..e of one column moving together; local y in [0, h]. up/dn: the slab above/below
 * in the same column (index into the cell list, -1 if none). */
type RCell = Cell & { ang: number; dz: number; y: number; e: number; h: number; up: number; dn: number };

function buildColumnsW(BX: number, seed: number, scale: number): number[] {
  const widths = [2.6, 3.4, 4.4, 5.6, 3.0, 2.0, 6.4].map((w) => w * scale);
  const xs = [0];
  let x = 0, i = 0;
  while (x < BX - widths[5] * 0.6) {
    const w = widths[Math.floor(hash1(seed * 3.3 + i * 5.1) * widths.length)];
    x = Math.min(BX, x + w);
    if (BX - x < widths[5] * 0.5) x = BX;
    xs.push(x); i++;
  }
  if (xs[xs.length - 1] < BX) xs.push(BX);
  return xs;
}

/** Slabs for layers s0..s1 (step `stride`). With stride 1, consecutive layers of a column that sit
 * together (same angle, same offset, no air between) merge into one slab. */
function runCells(c: Ctx3, R: Run, t: number, s0: number, s1: number, stride: number): { cells: RCell[] } {
  const { sheets, P } = c, xs = R.xs, nc = xs.length - 1;
  const seed = P.seed;
  const px = 1 / R.S0; // one output pixel in cm
  const ramp = (a: number, b: number) => -0.35 + 1.75 * clamp01((t - a) / (b - a));
  const fRise = ramp(0.08, 0.42), fSet = ramp(0.56, 0.92);
  // clamped: layers beyond the window act like its edge, so the loop is clean at t = 0 and 1
  const act = (h: number, tilt = 0) => { const sn = Math.min(1, Math.max(0, (R.up ? h : 1 - h) + tilt)); return clamp01((fRise - sn) / 0.3) * (1 - clamp01((fSet - sn) / 0.3)); };
  const hl = (s: number) => (s * R.tAvg - R.fieldY0) / R.Hf;
  const qb = Math.max(4, Math.round((R.Hf * 0.028) / R.tAvg)); // base ledge unit, in layers
  const L = 3, step = Math.max(px, Math.round((0.05 * R.Hf * R.shearAmt) / px) * px);
  const jAmp = 2.6 * px * P.jitter, jStep = px;
  // lift: one-pixel air gaps on some base-unit boundaries, accumulated away from the anchor layer
  const lo = Math.min(R.anchor, s0), hi = Math.max(R.anchor, s1);
  const lift = new Float32Array(hi - lo + 1);
  const gapAt = (s: number) => {
    if (s % qb !== 0 || R.shearAmt + R.twistRad <= 0) return 0;
    if (hash1(seed * 1.7 + (s / qb) * 3.31) > 0.45) return 0;
    return Math.round(act(hl(s)) * 1.0) * px * Math.min(2, Math.max(1, Math.round(R.shearAmt + R.twistRad)));
  };
  for (let s = R.anchor + 1; s <= hi; s++) lift[s - lo] = lift[s - 1 - lo] + gapAt(s);
  for (let s = R.anchor - 1; s >= lo; s--) lift[s - lo] = lift[s + 1 - lo] - gapAt(s + 1);
  // per column: group size (a multiple of the base unit) and phase
  const colQ: number[] = [], colOff: number[] = [];
  for (let k = 0; k < nc; k++) {
    const m = [1, 2, 3, 4, 6, 8, 2, 3][Math.floor(hash1(seed * 5.7 + k * 2.9) * 8)];
    colQ.push(m * qb); colOff.push(qb * Math.floor(hash1(seed + k * 8.3) * m));
  }
  const qt = qb * 2, astep = (3.75 * Math.PI) / 180, ID3 = I3();
  const piv: V3 = [R.bx / 2, 0, R.bz / 2];
  const cells: RCell[] = [];
  const open: number[] = new Array(nc).fill(-1); // the slab each column is growing
  for (let s = s0; s < s1; s += stride) {
    const sh = sheets[s % R.nb];
    const y = Math.floor(s / R.nb) * R.bookH + sh.y0 + lift[s - lo];
    // twist: stepped angle per group, a wave travelling through the window, plus a fine fan inside
    let ang = 0;
    if (R.twistRad > 0) {
      const g = Math.floor(s / qt), hc = hl(g * qt + qt / 2), a = act(hc);
      if (a > 0) {
        const w = Math.sin(2 * Math.PI * (hc * 1.15 - t * 2) + seed);
        ang = qz(R.twistRad * smoothstep(0, 1, a) * w, astep);
        const js = Math.max(2, Math.round((2 + hash1(g * 1.3 + seed) * 3) * px / R.tAvg));
        const jn = Math.round((hash1(seed * 2.3 + Math.floor(s / js) * 0.731) - 0.5) * 2.4 * P.jitter * a);
        ang += jn * astep * 0.5;
      }
    }
    const M = ang === 0 ? ID3 : rotY(ang);
    const base = ang === 0 ? ([0, y, 0] as V3) : about(M, piv, [0, y, 0]);
    for (let k = 0; k < nc; k++) {
      let dz = 0;
      if (R.shearAmt > 0) {
        const xc = (xs[k] + xs[k + 1]) / 2, q = colQ[k], off = colOff[k];
        const g = Math.floor((s + off) / q), sc = g * q - off + q / 2;
        const hc = hl(sc);
        const a = act(hc, 0.14 * (xc / R.bx - 0.5));
        if (a > 0) {
          const n = (vn(k * 0.55 + seed * 1.3, hc * 7 - t * 2.2) - 0.5) * 2 * 1.6 + (hash1(k * 7.1 + g * 3.3 + seed) - 0.5) * 0.35;
          const lv = Math.max(-L, Math.min(L, Math.round(n * L * smoothstep(0, 1, a))));
          // fine jitter: sub-groups 2–5 px tall, each nudged by whole pixels
          const js = Math.max(2, Math.round(((2 + hash1(k * 9.7 + g * 1.9 + seed) * 3) * px) / R.tAvg));
          const jn = (hash1(seed * 2.1 + k * 13.7 + Math.floor((s + k * 7) / js) * 1.913) - 0.5) * 2;
          dz = lv * step + qz(jn * jAmp * a, jStep);
        }
      }
      const o = open[k];
      if (stride === 1 && o >= 0) {
        const p = cells[o];
        if (p.ang === ang && p.dz === dz && Math.abs(p.y + p.h - y) < 1e-6) { p.e = s; p.h += sh.t; continue; }
      }
      const T: V3 = [base[0] + M[2] * dz, base[1], base[2] + M[8] * dz];
      const id = cells.length;
      cells.push({ s, e: s, h: sh.t, x0: xs[k], x1: xs[k + 1], z0: 0, z1: R.bz, M, T, ang, dz, y, up: -1, dn: o });
      if (o >= 0) cells[o].up = id;
      open[k] = id;
    }
  }
  return { cells };
}

/** The part of [a, b] not covered by [a + d, b + d]; null when fully covered. */
function exposed(a: number, b: number, d: number): [number, number] | null {
  if (Math.abs(d) < 1e-7) return null;
  if (Math.abs(d) >= b - a) return [a, b];
  return d > 0 ? [a, a + d] : [b + d, b];
}

/* ---- faces ---- */
type Face = {
  cell: Cell; kind: number; // 0 top, 1 bottom, 2 front (z1), 3 back (z0), 4 right (x1), 5 left (x0)
  O: V3; DU: V3; DV: V3; N: V3; light: number;
};
/** page-local point for a face parameter (u, v) */
function faceLocal(kind: number, c: Cell, t: number, u: number, v: number): V3 {
  switch (kind) {
    case 0: return [u, t, v];
    case 1: return [u, 0, v];
    case 2: return [u, v, c.z1];
    case 3: return [u, v, c.z0];
    case 4: return [c.x1, v, u];
    default: return [c.x0, v, u];
  }
}
function faceRange(kind: number, c: Cell, t: number): [number, number, number, number] {
  if (kind <= 1) return [c.x0, c.x1, c.z0, c.z1];
  if (kind <= 3) return [c.x0, c.x1, 0, t];
  return [c.z0, c.z1, 0, t];
}
function localN(k: number): V3 { return ([[0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0]] as V3[])[k]; }

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const B = book(), IK = INK();
  const { BX, BZ, pieces } = B;
  const W = Math.max(16, P.width), H = Math.max(16, P.height), SS = Math.max(1, Math.min(4, P.ss));
  const SW = W * SS, SH = H * SS;
  const LF = Math.max(2, P.loopFrames);
  const fi = (((Math.round(P.frame) - 1) % LF) + LF) % LF;
  const t = fi / LF;
  const sheets = buildSheets(pieces, P.sheetT, P.seed);
  const xs = buildColumns(BX, P.seed);
  const ns = sheets.length;
  const combo = String(P.combo || '').split(',').map((s) => s.trim()).filter(Boolean);
  const C3: Ctx3 = { sheets, xs, BX, BZ, P, amt: P.amount };

  /* camera: orthographic from front-right-above, fitted to the whole loop so it never moves */
  const yaw = (P.yaw * Math.PI) / 180, pit = (P.pitch * Math.PI) / 180;
  const vdir: V3 = [Math.sin(yaw) * Math.cos(pit), Math.sin(pit), Math.cos(yaw) * Math.cos(pit)];
  const r: V3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const up: V3 = [-Math.sin(yaw) * Math.sin(pit), Math.cos(pit), -Math.cos(yaw) * Math.sin(pit)];
  const runMode = Math.max(1, P.copies ?? 1) > 1;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const addPt = (wx: number, wy: number, wz: number) => {
    const sx = wx * r[0] + wz * r[2], sy = -(wx * up[0] + wy * up[1] + wz * up[2]);
    minX = Math.min(minX, sx); maxX = Math.max(maxX, sx); minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
  };
  const addCell = (cl: Cell, th: number) => {
    for (const lx of [cl.x0, cl.x1]) for (const ly of [0, th]) for (const lz of [cl.z0, cl.z1]) {
      const p = mv(cl.M, [lx, ly, lz]);
      addPt(p[0] + cl.T[0], p[1] + cl.T[1], p[2] + cl.T[2]);
    }
  };
  let S: number, ox: number, oy: number;
  let cells: Cell[];
  let R: Run | null = null;
  let topY: number, aim: V3;
  const crop = runMode && P.fit === 'crop';
  if (!runMode) {
    const nSamp = 48;
    for (let i = 0; i <= nSamp; i++) {
      for (const cl of cellsAt(C3, P.mode, i / nSamp, combo)) {
        if (cl.s % 3 !== 0 && cl.s !== ns - 1) continue;
        addCell(cl, sheets[cl.s].t);
      }
    }
    S = Math.min((W * P.fill) / (maxX - minX), (H * P.fill) / (maxY - minY)) * SS;
    ox = SW / 2 - S * (minX + maxX) / 2; oy = SH / 2 - S * (minY + maxY) / 2;
    topY = sheets[ns - 1].y0 + sheets[ns - 1].t;
    aim = [8.5, topY, 4.4];
    cells = cellsAt(C3, P.mode, t, combo);
  } else {
    /* the print run */
    const pallet = P.layout === 'pallet';
    const copies = Math.max(1, P.copies);
    const gx = pallet ? Math.max(1, P.gridX) : 1, gz = pallet ? Math.max(1, P.gridZ) : 1;
    const gy = Math.ceil(copies / (gx * gz));
    const bookH = sheets[ns - 1].y0 + sheets[ns - 1].t;
    const nsR = gy * ns, stackH = gy * bookH;
    const bx = gx * BX, bz = gz * BZ;
    const yc = crop ? clamp01(P.cropY) * stackH : stackH / 2;
    const Hf = crop ? P.cropH : stackH;
    // a first scale estimate (output px per cm) so the field can step in whole pixels
    let S0: number;
    if (crop) S0 = H / P.cropH;
    else {
      for (const X of [0, bx]) for (const Y of [0, stackH]) for (const Z of [0, bz]) addPt(X, Y, Z);
      S0 = Math.min((W * P.fill) / (maxX - minX), (H * P.fill) / (maxY - minY)) * 0.86;
      minX = minY = Infinity; maxX = maxY = -Infinity;
    }
    const isTwist = P.mode === 'twist';
    R = {
      nb: ns, bookH, tAvg: bookH / ns, gx, gz, gy, ns: nsR, bx, bz, Hf,
      fieldY0: crop ? yc - Hf / 2 : 0, up: !pallet, anchor: crop ? Math.round((yc / stackH) * nsR) : 0,
      xs: isTwist ? [0, bx] : buildColumnsW(bx, P.seed, P.colScale), S0,
      shearAmt: isTwist ? 0 : P.amount,
      twistRad: ((isTwist && !(P.twist > 0) ? 24 : P.twist) * Math.PI / 180) * (isTwist ? P.amount : 1),
    };
    let s0 = 0, s1 = nsR;
    if (crop) {
      S = SS * S0;
      const C: V3 = [bx / 2, yc, bz / 2];
      ox = SW / 2 - S * dot(C, r); oy = SH / 2 + S * dot(C, up);
      const marg = (P.cropH / 2 + (bx + bz + 12) * Math.sin(Math.abs(pit)) + 4) / Math.max(0.2, Math.cos(pit));
      s0 = Math.max(0, Math.floor(((yc - marg) / stackH) * nsR)); s1 = Math.min(nsR, Math.ceil(((yc + marg) / stackH) * nsR));
      topY = yc; aim = [bx * 0.4, yc + P.cropH * 0.3, bz];
    } else {
      // fit the whole loop on a sample of layers and times
      const stride = Math.max(1, Math.floor(nsR / 160));
      for (let i = 0; i <= 24; i++) {
        const rc = runCells(C3, R, i / 24, 0, nsR, stride);
        for (const cl of rc.cells) addCell(cl, cl.h);
        const top = runCells(C3, R, i / 24, nsR - 1, nsR, 1);
        for (const cl of top.cells) addCell(cl, cl.h);
      }
      S = Math.min((W * P.fill) / (maxX - minX), (H * P.fill) / (maxY - minY)) * SS;
      ox = SW / 2 - S * (minX + maxX) / 2; oy = SH / 2 - S * (minY + maxY) / 2;
      topY = stackH; aim = [(gx - 1) * BX + 8.5, stackH, (gz - 1) * BZ + 4.4];
    }
    cells = runCells(C3, R, t, s0, s1, 1).cells;
  }

  /* lights: a directional key from the upper left for paper and ink; a positional lamp for the
     specular, placed so its mirror spot sits on the clean cover; it slides as surfaces turn */
  const ld = norm([-0.45, 0.8, 0.4]);
  // aimed at the masthead: the clean cover catches a bright band across the type
  const lampD = 30;
  const lamp: V3 = [aim[0] - vdir[0] * lampD, aim[1] + vdir[1] * lampD, aim[2] - vdir[2] * lampD];
  void topY;

  /* geometry → faces → supersampled deferred z-buffer */
  const faces: Face[] = [];
  const zb = new Float32Array(SW * SH).fill(-Infinity);
  const fid = new Int32Array(SW * SH).fill(-1);
  const U = new Float32Array(SW * SH), Vv = new Float32Array(SW * SH);
  const scr = (p: V3): [number, number, number] => [ox + S * dot(p, r), oy - S * dot(p, up), dot(p, vdir)];

  // skip top faces covered exactly by the sheet above (same transform and footprint): most of a clean stack
  const key = (cl: Cell) => `${cl.x0}|${cl.z0}|${cl.M.map((v) => v.toFixed(5)).join(',')}|${cl.T[0].toFixed(4)}|${cl.T[2].toFixed(4)}`;
  const placed = new Set<string>();
  if (!runMode) for (const cl of cells) placed.add(`${key(cl)}#${cl.s}`);
  // covered when the next sheet up sits in exactly the same place
  const covered = (cl: Cell) => placed.has(`${key(cl)}#${cl.s + 1}`);

  if (runMode) {
    // the run: only what can be seen. A slab's top shows only the strip the slab above uncovers
    // (same for the bottom); side faces between columns are left to the z-buffer.
    const rcs = cells as RCell[];
    const SWm = SW, SHm = SH;
    for (const cl of rcs) {
      const th = cl.h;
      for (let kind = 0; kind < 6; kind++) {
        const N = norm(mv(cl.M, localN(kind)));
        if (dot(N, vdir) <= 1e-4) continue;
        let [u0, u1, v0, v1] = faceRange(kind, cl, th);
        if (kind === 0 && cl.up >= 0) {
          const nbr = rcs[cl.up];
          if (nbr.ang === cl.ang && Math.abs(nbr.y - cl.y - th) < 1e-6) {
            const e = exposed(cl.z0, cl.z1, nbr.dz - cl.dz);
            if (!e) continue;
            [v0, v1] = e;
          }
        } else if (kind === 1 && cl.dn >= 0) {
          const nbr = rcs[cl.dn];
          if (nbr.ang === cl.ang && Math.abs(cl.y - nbr.y - nbr.h) < 1e-6) {
            const e = exposed(cl.z0, cl.z1, nbr.dz - cl.dz);
            if (!e) continue;
            [v0, v1] = e;
          }
        }
        const wp = (u: number, v: number): V3 => { const l = mv(cl.M, faceLocal(kind, cl, th, u, v)); return [l[0] + cl.T[0], l[1] + cl.T[1], l[2] + cl.T[2]]; };
        const a = scr(wp(u0, v0)), b = scr(wp(u1, v0)), cc = scr(wp(u1, v1)), d = scr(wp(u0, v1));
        const mnx = Math.min(a[0], b[0], cc[0], d[0]), mxx = Math.max(a[0], b[0], cc[0], d[0]);
        const mny = Math.min(a[1], b[1], cc[1], d[1]), mxy = Math.max(a[1], b[1], cc[1], d[1]);
        if (mxx < 0 || mny > SHm || mxy < 0 || mnx > SWm) continue;
        const O = wp(0, 0), pu = wp(1, 0), pv = wp(0, 1);
        const id = faces.length;
        faces.push({ cell: cl, kind, O, DU: [pu[0] - O[0], pu[1] - O[1], pu[2] - O[2]], DV: [pv[0] - O[0], pv[1] - O[1], pv[2] - O[2]], N, light: Math.max(0, dot(N, ld)) });
        rasterS(a, b, cc, [u0, v0], [u1, v0], [u1, v1], id);
        rasterS(a, cc, d, [u0, v0], [u1, v1], [u0, v1], id);
      }
    }
  }

  for (const cl of runMode ? [] : cells) {
    const th = sheets[cl.s].t;
    for (let kind = 0; kind < 6; kind++) {
      const N = norm(mv(cl.M, localN(kind)));
      if (dot(N, vdir) <= 1e-4) continue;
      if (kind === 0 && covered(cl)) continue;
      const [u0, u1, v0, v1] = faceRange(kind, cl, th);
      const wp = (u: number, v: number): V3 => { const l = mv(cl.M, faceLocal(kind, cl, th, u, v)); return [l[0] + cl.T[0], l[1] + cl.T[1], l[2] + cl.T[2]]; };
      const O = wp(0, 0), pu = wp(1, 0), pv = wp(0, 1);
      const face: Face = { cell: cl, kind, O, DU: [pu[0] - O[0], pu[1] - O[1], pu[2] - O[2]], DV: [pv[0] - O[0], pv[1] - O[1], pv[2] - O[2]], N, light: Math.max(0, dot(N, ld)) };
      const id = faces.length; faces.push(face);
      const a = scr(wp(u0, v0)), b = scr(wp(u1, v0)), cc = scr(wp(u1, v1)), d = scr(wp(u0, v1));
      raster(a, b, cc, [u0, v0], [u1, v0], [u1, v1], id);
      raster(a, cc, d, [u0, v0], [u1, v1], [u0, v1], id);
    }
  }

  function raster(A: number[], Bp: number[], Cp: number[], ta: number[], tb: number[], tc: number[], id: number) {
    const area = (Bp[0] - A[0]) * (Cp[1] - A[1]) - (Bp[1] - A[1]) * (Cp[0] - A[0]);
    if (Math.abs(area) < 1e-9) return;
    const minx = Math.max(0, Math.floor(Math.min(A[0], Bp[0], Cp[0]))), maxx = Math.min(SW - 1, Math.ceil(Math.max(A[0], Bp[0], Cp[0])));
    const miny = Math.max(0, Math.floor(Math.min(A[1], Bp[1], Cp[1]))), maxy = Math.min(SH - 1, Math.ceil(Math.max(A[1], Bp[1], Cp[1])));
    if (minx > maxx || miny > maxy) return;
    const inv = 1 / area;
    for (let y = miny; y <= maxy; y++) {
      const py = y + 0.5;
      for (let x = minx; x <= maxx; x++) {
        const px = x + 0.5;
        const w0 = ((Bp[0] - px) * (Cp[1] - py) - (Bp[1] - py) * (Cp[0] - px)) * inv;
        const w1 = ((Cp[0] - px) * (A[1] - py) - (Cp[1] - py) * (A[0] - px)) * inv;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        const z = w0 * A[2] + w1 * Bp[2] + w2 * Cp[2];
        const i = y * SW + x;
        if (z <= zb[i]) continue;
        zb[i] = z; fid[i] = id;
        U[i] = w0 * ta[0] + w1 * tb[0] + w2 * tc[0];
        Vv[i] = w0 * ta[1] + w1 * tb[1] + w2 * tc[1];
      }
    }
  }

  /** Scanline version of raster for the run: per row, the x span inside all three edges is solved
   * directly, so thin slanted faces cost their area, not their bounding box. */
  function rasterS(A: number[], Bp: number[], Cp: number[], ta: number[], tb: number[], tc: number[], id: number) {
    const area = (Bp[0] - A[0]) * (Cp[1] - A[1]) - (Bp[1] - A[1]) * (Cp[0] - A[0]);
    if (Math.abs(area) < 1e-9) return;
    const minx = Math.max(0, Math.floor(Math.min(A[0], Bp[0], Cp[0]))), maxx = Math.min(SW - 1, Math.ceil(Math.max(A[0], Bp[0], Cp[0])));
    const miny = Math.max(0, Math.floor(Math.min(A[1], Bp[1], Cp[1]))), maxy = Math.min(SH - 1, Math.ceil(Math.max(A[1], Bp[1], Cp[1])));
    if (minx > maxx || miny > maxy) return;
    const inv = 1 / area, eps = 1e-6;
    const a0 = (Bp[1] - Cp[1]) * inv, a1 = (Cp[1] - A[1]) * inv;
    for (let y = miny; y <= maxy; y++) {
      const py = y + 0.5;
      const b0 = (Bp[0] * (Cp[1] - py) - (Bp[1] - py) * Cp[0]) * inv;
      const b1 = (Cp[0] * (A[1] - py) - (Cp[1] - py) * A[0]) * inv;
      const a2 = -a0 - a1, b2 = 1 - b0 - b1;
      let lo = minx + 0.5, hi = maxx + 0.5, ok = true;
      for (const [a, b] of [[a0, b0], [a1, b1], [a2, b2]]) {
        if (a > 1e-12) lo = Math.max(lo, (-eps - b) / a);
        else if (a < -1e-12) hi = Math.min(hi, (-eps - b) / a);
        else if (b < -eps) { ok = false; break; }
      }
      if (!ok) continue;
      const xs0 = Math.max(minx, Math.ceil(lo - 0.5)), xs1 = Math.min(maxx, Math.floor(hi - 0.5));
      for (let x = xs0; x <= xs1; x++) {
        const px = x + 0.5;
        const w0 = a0 * px + b0, w1 = a1 * px + b1, w2 = 1 - w0 - w1;
        if (w0 < -eps || w1 < -eps || w2 < -eps) continue;
        const z = w0 * A[2] + w1 * Bp[2] + w2 * Cp[2];
        const i = y * SW + x;
        if (z <= zb[i]) continue;
        zb[i] = z; fid[i] = id;
        U[i] = w0 * ta[0] + w1 * tb[0] + w2 * tc[0];
        Vv[i] = w0 * ta[1] + w1 * tb[1] + w2 * tc[1];
      }
    }
  }

  /* the print, sampled lazily */
  const STEP = 0.05, GRID = 0.25, GX = Math.ceil(BX / GRID), GZ = Math.ceil(BZ / GRID);
  const lineCache = new Map<string, Uint8Array>();
  const line = (s: number, along: 'x' | 'z', at: number) => {
    const k = `${s}|${along}|${at.toFixed(3)}`;
    let a = lineCache.get(k);
    if (!a) {
      const len = along === 'x' ? BX : BZ, n = Math.ceil(len / STEP);
      a = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) * STEP;
        a[i] = along === 'x' ? inkAt(sheets[s], u, Math.min(BZ - 0.01, Math.max(0.01, at)), P.seed) : inkAt(sheets[s], Math.min(BX - 0.01, Math.max(0.01, at)), u, P.seed);
      }
      lineCache.set(k, a);
    }
    return a;
  };
  const gridCache = new Map<number, Uint8Array>();
  const coverStep = 0.1, CGX = Math.ceil(BX / coverStep), CGZ = Math.ceil(BZ / coverStep);
  const pageGrid = (s: number) => {
    let gd = gridCache.get(s);
    if (!gd) {
      const cov = sheets[s].cover, st = cov ? coverStep : GRID, nx = cov ? CGX : GX, nz = cov ? CGZ : GZ;
      gd = new Uint8Array(nx * nz);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) gd[j * nx + i] = inkAt(sheets[s], (i + 0.5) * st, (j + 0.5) * st, P.seed);
      gridCache.set(s, gd);
    }
    return gd;
  };
  const mast = mastheadMask(BX, BZ);

  /* OKLCH lookup tables: lighting moves L only */
  const lut = (C: number, h: number) => { const o = new Uint8Array(256 * 3); for (let i = 0; i < 256; i++) { const c = oklch(i / 255, C, h); o[i * 3] = c[0] * 255; o[i * 3 + 1] = c[1] * 255; o[i * 3 + 2] = c[2] * 255; } return o; };
  const LP = lut(B.paper[1], B.paper[2]), LB = lut(B.black[1], B.black[2]), LS = lut(0.012, 250);
  const LPen = pieces.map((p) => lut(p.pen[1], p.pen[2]));

  /* the run's page edges: a sheet is a fraction of a sample thick, so a point sample would alias the
     print into confetti. Instead each edge (one per orientation, position and light) is a profile
     up the book, every sheet split into its shadow gap and its lit edge, integrated so a sample can
     take the exact average of the sheets its height covers (a box filter, in sRGB like the resolve). */
  const bookH = sheets[ns - 1].y0 + sheets[ns - 1].t;
  const NBND = ns * 2, ybnd = new Float64Array(NBND + 1), bandSheet = new Int32Array(NBND), bandDark = new Uint8Array(NBND);
  for (let s = 0; s < ns; s++) {
    const sh = sheets[s];
    ybnd[2 * s] = sh.y0; ybnd[2 * s + 1] = sh.y0 + sh.t * 0.28;
    bandSheet[2 * s] = bandSheet[2 * s + 1] = s; bandDark[2 * s] = 1;
  }
  ybnd[NBND] = bookH;
  const BL = 4096, bandLook = new Int32Array(BL + 1);
  for (let j = 0, b = 0; j <= BL; j++) { const y = (j / BL) * bookH; while (b < NBND - 1 && ybnd[b + 1] <= y) b++; bandLook[j] = b; }
  const bandOf = (yr: number) => {
    let b = bandLook[Math.max(0, Math.min(BL, Math.floor((yr / bookH) * BL)))];
    while (b > 0 && ybnd[b] > yr) b--;
    while (b < NBND - 1 && ybnd[b + 1] <= yr) b++;
    return b;
  };
  type Prof = { nU: number; cum: Float64Array; colr: Float32Array; tot: Float64Array };
  const profCache = new Map<string, Prof>();
  const profile = (along: 'x' | 'z', at: number, light: number, envL: number): Prof => {
    const key = `${along}|${at.toFixed(3)}|${light.toFixed(3)}|${envL.toFixed(3)}`;
    let pr = profCache.get(key);
    if (pr) return pr;
    const lines = sheets.map((_, s) => line(s, along, at));
    const nU = lines[0].length;
    const colr = new Float32Array(NBND * nU * 3), cum = new Float64Array((NBND + 1) * nU * 3);
    const k = 0.84 + 0.2 * light;
    for (let b = 0; b < NBND; b++) {
      const sh = sheets[bandSheet[b]], w = ybnd[b + 1] - ybnd[b], ln = lines[bandSheet[b]];
      for (let j = 0; j < nU; j++) {
        const ink = sh.cover ? IK.paper : ln[j];
        let L: number, T: Uint8Array;
        if (ink === IK.silver) { L = 0.44 + 0.08 * light + P.sheen * 0.2 * envL; T = LS; }
        else if (ink === IK.pen) { L = pieces[Math.max(0, sh.piece)].pen[0] * (0.62 + 0.38 * k); T = LPen[Math.max(0, sh.piece)]; }
        else if (ink === IK.black) { L = B.black[0] * (0.7 + 0.3 * k); T = LB; }
        else { L = (B.paper[0] + sh.tone - (bandDark[b] ? 0.075 : 0)) * k; T = LP; }
        const li = Math.max(0, Math.min(255, Math.round(L * 255))) * 3;
        const o = (b * nU + j) * 3, oc = o, on = ((b + 1) * nU + j) * 3;
        for (let ch = 0; ch < 3; ch++) { colr[o + ch] = T[li + ch]; cum[on + ch] = cum[oc + ch] + T[li + ch] * w; }
      }
    }
    const tot = cum.subarray(NBND * nU * 3) as unknown as Float64Array;
    pr = { nU, cum, colr, tot };
    profCache.set(key, pr);
    return pr;
  };
  // ∫ colour dy from the stack floor to Y (clean stack coordinates), channel ch, at sample j
  const integ = (pr: Prof, j: number, ch: number, Y: number) => {
    const n = Math.floor(Y / bookH), yr = Y - n * bookH, b = bandOf(yr);
    const o = (b * pr.nU + j) * 3 + ch;
    return n * pr.tot[j * 3 + ch] + pr.cum[o] + (yr - ybnd[b]) * pr.colr[o];
  };
  const halfV = 0.5 / (S * Math.max(0.05, Math.cos(pit))); // half a sample's height, in cm up the edge

  /* shade every sample once */
  const col = new Uint8ClampedArray(SW * SH * 3);
  const hit = new Uint8Array(SW * SH);
  for (let i = 0; i < SW * SH; i++) {
    const id = fid[i];
    if (id < 0) continue;
    hit[i] = 1;
    const f = faces[id], cl = f.cell, si = runMode ? (f.kind === 0 ? (cl as RCell).e : cl.s) % ns : cl.s, sh = sheets[si];
    if (runMode && f.kind >= 2) {
      const at0 = f.kind === 2 ? cl.z1 : f.kind === 3 ? cl.z0 : f.kind === 4 ? cl.x1 : cl.x0;
      const at = f.kind === 2 || f.kind === 4 ? wrapUp(at0, f.kind === 2 ? BZ : BX) : wrap(at0, f.kind === 3 ? BZ : BX);
      const vn2 = dot(f.N, vdir), envL = smoothstep(-0.3, 0.95, 2 * vn2 * f.N[1] - vdir[1]);
      const pr = profile(f.kind <= 3 ? 'x' : 'z', at, Math.round(f.light * 256) / 256, Math.round(envL * 64) / 64);
      const uu = wrap(U[i], f.kind <= 3 ? BX : BZ);
      const j = Math.min(pr.nU - 1, Math.max(0, Math.floor(uu / STEP)));
      const base = Math.floor(cl.s / ns) * bookH + sheets[cl.s % ns].y0, hgt = (cl as RCell).h;
      const v = Vv[i];
      const ya = Math.max(0, v - halfV), yb = Math.min(hgt, v + halfV);
      if (yb - ya < 1e-6) {
        const b = bandOf(wrap(base + Math.min(hgt - 1e-7, Math.max(0, v)), bookH)), o = (b * pr.nU + j) * 3;
        col[i * 3] = pr.colr[o]; col[i * 3 + 1] = pr.colr[o + 1]; col[i * 3 + 2] = pr.colr[o + 2];
      } else {
        const d = 1 / (yb - ya);
        for (let ch = 0; ch < 3; ch++) col[i * 3 + ch] = (integ(pr, j, ch, base + yb) - integ(pr, j, ch, base + ya)) * d;
      }
      continue;
    }
    let u = U[i], v = Vv[i];
    let ink: number;
    let edgeDark = 0;
    let tone = sh.tone;
    if (runMode) {
      // the run tiles the page across the block: page-local coordinates by wrapping
      if (f.kind <= 1) { u = wrap(u, BX); v = wrap(v, BZ); }
      else if (f.kind <= 3) u = wrap(u, BX);
      else u = wrap(u, BZ);
      tone += (hash1(cl.s * 0.731 + 0.17) - 0.5) * 0.024;
    }
    if (f.kind <= 1) {
      if (sh.cover && f.kind === 0 && sh.piece === -2) {
        const mi = Math.min(CGX * 4 - 1, Math.max(0, Math.floor(u / 0.025))) + Math.min(CGZ * 4 - 1, Math.max(0, Math.floor(v / 0.025))) * CGX * 4;
        if (mast[mi]) ink = mast[mi] === 1 ? IK.silver : IK.black;
        else { const gd = pageGrid(si); ink = gd[Math.min(CGZ - 1, Math.max(0, Math.floor(v / coverStep))) * CGX + Math.min(CGX - 1, Math.max(0, Math.floor(u / coverStep)))]; }
      } else if (sh.cover) {
        ink = IK.paper;
      } else {
        const gd = pageGrid(si);
        ink = gd[Math.min(GZ - 1, Math.max(0, Math.floor(v / GRID))) * GX + Math.min(GX - 1, Math.max(0, Math.floor(u / GRID)))];
      }
    } else {
      // a page edge: front/back run along x, the sides run along z; a gap shadow under each sheet
      const along = f.kind <= 3 ? 'x' : 'z';
      let at = f.kind === 2 ? cl.z1 : f.kind === 3 ? cl.z0 : f.kind === 4 ? cl.x1 : cl.x0;
      if (runMode) at = f.kind === 2 || f.kind === 4 ? wrapUp(at, f.kind === 2 ? BZ : BX) : wrap(at, f.kind === 3 ? BZ : BX);
      const ln = line(si, along, at);
      ink = ln[Math.min(ln.length - 1, Math.max(0, Math.floor(u / STEP)))];
      if (sh.cover) ink = IK.paper;
      edgeDark = v < sh.t * 0.28 ? 0.075 : 0;
    }
    const k = 0.84 + 0.2 * f.light;
    let L: number, T: Uint8Array;
    if (ink === IK.silver) {
      // metal: dark body, broad and sharp lobes of the lamp, a faint brushed grain from the plate
      const uw = U[i], vw = Vv[i]; // unwrapped: the world position
      const px = f.O[0] + uw * f.DU[0] + vw * f.DV[0], py = f.O[1] + uw * f.DU[1] + vw * f.DV[1], pz = f.O[2] + uw * f.DU[2] + vw * f.DV[2];
      const lv = norm([lamp[0] - px, lamp[1] - py, lamp[2] - pz]);
      const h = norm([lv[0] + vdir[0], lv[1] + vdir[1], lv[2] + vdir[2]]);
      const nh = Math.max(0, dot(f.N, h));
      const grain = (hash1(Math.floor(u * 22) * 1.7 + cl.s * 3.1) - 0.5) * 0.035;
      // a darker metal body than paper, so the lamp's band reads as a flash, not as paper white
      // and an environment term: what the plate mirrors (bright room above, darker table below),
      // so a turning page's silver swings dark to light with its angle
      const vn2 = dot(f.N, vdir), ry = 2 * vn2 * f.N[1] - vdir[1];
      const envL = smoothstep(-0.3, 0.95, ry);
      L = 0.44 + 0.08 * f.light + P.sheen * (0.2 * envL + 0.3 * Math.pow(nh, 60) + 0.16 * Math.pow(nh, 600)) + grain;
      T = LS;
    } else if (ink === IK.pen) {
      const pc = pieces[Math.max(0, sh.piece)].pen; L = pc[0] * (0.62 + 0.38 * k); T = LPen[Math.max(0, sh.piece)];
    } else if (ink === IK.black) {
      L = B.black[0] * (0.7 + 0.3 * k); T = LB;
    } else {
      L = (B.paper[0] + tone - edgeDark) * k; T = LP;
    }
    const li = Math.max(0, Math.min(255, Math.round(L * 255))) * 3;
    col[i * 3] = T[li]; col[i * 3 + 1] = T[li + 1]; col[i * 3 + 2] = T[li + 2];
  }

  /* ground: neutral, contact shadow ordered-dithered in three flat tones, then the resolve */
  const toScr2 = (p: V3): [number, number] => { const s = scr(p); return [s[0] / SS, s[1] / SS]; };
  let shadow: Float32Array;
  if (!runMode) shadow = shadowMap(W, H, cells, sheets, ld, toScr2);
  else if (crop) shadow = new Float32Array(W * H); // the ground is out of frame
  else {
    // the run casts from a sample of its layers, weighted toward the floor
    const stride = Math.max(1, Math.round(R!.ns / 24));
    shadow = shadowMap(W, H, cells.filter((cl) => cl.s % stride === 0), sheets, ld, toScr2, () => true, R!.ns * R!.tAvg * 0.18);
  }
  const bgT = [oklch(0.93, 0.004, 95), oklch(0.912, 0.004, 95), oklch(0.89, 0.005, 95)];
  const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const { cv, g } = canvas(W, H);
  const img = g.createImageData(W, H), out = img.data as Uint8ClampedArray;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sv = shadow[y * W + x], th = (B4[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
    const lvl = sv * 2 > 1 + th ? 2 : sv * 2 > th ? 1 : 0;
    const bg = bgT[lvl];
    let rr = 0, gg = 0, bb = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const i = (y * SS + sy) * SW + x * SS + sx;
      if (hit[i]) { rr += col[i * 3]; gg += col[i * 3 + 1]; bb += col[i * 3 + 2]; }
      else { rr += bg[0] * 255; gg += bg[1] * 255; bb += bg[2] * 255; }
    }
    const n = SS * SS, o = (y * W + x) * 4;
    out[o] = rr / n; out[o + 1] = gg / n; out[o + 2] = bb / n; out[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  context.outputs.image.set(savePng(cv, `${P.out}/${context.nodeId}.png`) as ImageRef);
}

/** The cover masthead as a mask on the cover page (1 = silver type, 2 = black type), 0.025 cm cells. */
function mastheadMask(BX: number, BZ: number): Uint8Array {
  const k = 40, w = Math.ceil(BX * k), h = Math.ceil(BZ * k);
  const { g } = canvas(w, h);
  g.fillStyle = '#ff0000';
  g.font = `bold ${3.1 * k}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
  g.fillText('New', 1.4 * k, 3.6 * k);
  g.fillText('Conditions', 1.4 * k, 6.3 * k);
  g.fillStyle = '#0000ff';
  g.font = `${0.8 * k}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
  g.fillText('Human First', 1.5 * k, 16.6 * k);
  g.fillText('Volume 01', 21.2 * k, 16.6 * k);
  const d = g.getImageData(0, 0, w, h).data as Uint8ClampedArray;
  const m = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (d[i * 4 + 3] > 110) m[i] = d[i * 4] > d[i * 4 + 2] ? 1 : 2;
  return m;
}

/** Shadow strength 0..1 on the ground per output pixel: every few sheets cast their footprint along
 * the light onto y = 0 (fainter the higher they hang), accumulated, then softened. */
function shadowMap(W: number, H: number, cells: Cell[], sheets: Sheet[], ld: V3, toScreen: (p: V3) => [number, number], pick?: (cl: Cell) => boolean, fall = 5): Float32Array {
  const q = 4, w = Math.ceil(W / q), h = Math.ceil(H / q);
  const acc = new Float32Array(w * h);
  const { g } = canvas(w, h);
  for (const cl of cells) {
    if (pick ? !pick(cl) : cl.s % 5 !== 0 && cl.s !== sheets.length - 1) continue;
    const pts: [number, number][] = [];
    let ySum = 0;
    for (const [lx, lz] of [[cl.x0, cl.z0], [cl.x1, cl.z0], [cl.x1, cl.z1], [cl.x0, cl.z1]]) {
      const p = mv(cl.M, [lx, 0, lz]);
      const wx = p[0] + cl.T[0], wy = p[1] + cl.T[1], wz = p[2] + cl.T[2];
      ySum += wy;
      const s = wy / ld[1];
      const sp = toScreen([wx - ld[0] * s, 0, wz - ld[2] * s]);
      pts.push([sp[0] / q, sp[1] / q]);
    }
    const hgt = ySum / 4;
    g.globalAlpha = 0.16 * Math.exp(-hgt / fall);
    g.fillStyle = '#000';
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) g.lineTo(p[0], p[1]); g.closePath(); g.fill();
  }
  const d = g.getImageData(0, 0, w, h).data as Uint8ClampedArray;
  for (let i = 0; i < w * h; i++) acc[i] = d[i * 4 + 3] / 255;
  const bl = boxBlur(boxBlur(acc, w, h, 3), w, h, 2);
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = Math.min(w - 1, x / q), fy = Math.min(h - 1, y / q);
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
    const v = (bl[y0 * w + x0] * (1 - ax) + bl[y0 * w + x1] * ax) * (1 - ay) + (bl[y1 * w + x0] * (1 - ax) + bl[y1 * w + x1] * ax) * ay;
    out[y * W + x] = clamp01(v * 1.6);
  }
  return out;
}

function boxBlur(src: Float32Array, W: number, H: number, r: number) {
  const tmp = new Float32Array(W * H), dst = new Float32Array(W * H), n = 2 * r + 1;
  for (let y = 0; y < H; y++) {
    const row = y * W; let s = 0;
    for (let x = -r; x <= r; x++) s += src[row + Math.min(W - 1, Math.max(0, x))];
    for (let x = 0; x < W; x++) { tmp[row + x] = s / n; s += src[row + Math.min(W - 1, x + r + 1)] - src[row + Math.max(0, x - r)]; }
  }
  for (let x = 0; x < W; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(H - 1, Math.max(0, y)) * W + x];
    for (let y = 0; y < H; y++) { dst[y * W + x] = s / n; s += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x]; }
  }
  return dst;
}

// keep Ctx referenced for the typed canvas helpers
export type _Ctx = Ctx;
