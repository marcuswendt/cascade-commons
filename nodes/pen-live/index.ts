// pen-live — New Conditions Vol 1, motion direction 4 (Pen Live). A pen plotter draws the book's
// contents live, top-down: the gantry rail and carriage, travel moves with the pen up, a pen change
// at the rack for every piece, felt ink that pools where the pen sets down and dries out along a
// piece, wobble in every line. Titles are plotted as hatch fills. When the sheet is done it feeds out
// the top and a blank sheet feeds in under the rack, so the loop closes on the machine, not a fade.
//
// layout 'sheet': header plus the 8 pieces in a 2 × 4 grid, in `order` (the reader's reorder).
// layout 'cover': the cover plotted: title, a contoured stone, one row-band of marks per pen.
// timelapse: the finished plot plus every pen-up travel as a graphite hairline (long exposure).
// Drive `frame` with $F (render 1..N; frame 1 is t = 0).
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { C, abs, canvas, clamp01, exists, fbm, hash1, hex, oklch, paperSheet, savePng, smoothstep, vn, vnoise1, type Ctx } from '../../lib/plotter-kit';
import { COVER, PEN_RGB, PIECES, RACK_Y, SHEET, css, ok, slotX, type RGB } from '../../lib/pen-live-data';
import { WEEKS, ZONES, pieceOf, weeklyCounts } from '../../lib/pen-live-year';

export const definition = {
  apiVersion: 1,
  label: 'Pen Live',
  description: 'Animates a pen plotter drawing the New Conditions contents live from above, with gantry, pen changes, felt-ink pooling and a sheet feed that closes the loop.',
  category: 'video',
  tags: ['plotter', 'pen', 'animation', 'loop', 'gantry', 'timelapse', 'new-conditions'],
  icon: 'PenTool',
  runsOn: 'server',
  inputs: {},
  outputs: { image: { kind: 'data', type: 'image', description: 'The frame (4:5).' } },
  props: {
    layout: { type: 'string', control: 'select', options: ['sheet', 'cover', 'year'], default: 'sheet', label: 'Layout (sheet · cover · year)', description: 'What is plotted: sheet (header and 8 pieces), cover, or year.' },
    order: { type: 'string', default: '1,2,3,4,5,6,7,8', label: 'Piece order (the reader reorders; plot order and grid order)', description: 'Comma-separated piece numbers 1-8, setting both plot order and grid order.' },
    width: { type: 'int', default: 540, label: 'Width (px; 4:5)', description: 'Frame width in pixels; height follows at 4:5.' },
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F; 1 = start)', description: 'Frame number; drive with $F, frame 1 is time 0.' },
    fps: { type: 'float', default: 24, label: 'Frames per second', description: 'Frames per second used to turn frame into time.' },
    loopSeconds: { type: 'float', default: 10, label: 'Loop length (s)', description: 'Loop length in seconds.' },
    time: { type: 'float', default: -1, label: 'Time override (s; -1 = from frame)', description: 'Time in seconds overriding the frame; -1 uses the frame.' },
    timelapse: { type: 'bool', default: false, label: 'Timelapse (finished plot + pen-up travels as hairlines)', description: 'Show the finished plot with every pen-up travel as a graphite hairline (long exposure).' },
    feedSeconds: { type: 'float', default: 1.3, label: 'Sheet feed (s)', description: 'Seconds the sheet takes to feed out and the next in.' },
    holdSeconds: { type: 'float', default: 0.45, label: 'Hold on the finished sheet (s)', description: 'Seconds held on the finished sheet before it feeds out.' },
    changeSeconds: { type: 'float', default: 0.3, label: 'Pen change (s)', description: 'Seconds each pen change at the rack takes.' },
    pen: { type: 'float', default: 2.8, label: 'Pen width (px per 1000)', description: 'Pen line width in pixels per 1000 px of width.' },
    wobble: { type: 'float', default: 1.1, label: 'Wobble (px per 1000, slow)', description: 'Slow line wobble in pixels per 1000 px of width.' },
    jitter: { type: 'float', default: 0.3, label: 'Jitter (px per 1000, fine)', description: 'Fine line jitter in pixels per 1000 px of width.' },
    pool: { type: 'float', default: 0.7, label: 'Pooling at pen-down and overlaps', description: 'Ink pooling where the pen sets down and lines overlap (0 = none).' },
    dryout: { type: 'float', default: 0.5, label: 'Dry-out along a piece (fresh pen darker)', description: 'How much the pen dries out along a piece (0 = none; a fresh pen is darker).' },
    paper: { type: 'string', default: '#EFECE3', label: 'Paper (hex)', description: 'Paper colour as hex.' },
    seed: { type: 'int', default: 4, label: 'Seed', description: 'Random seed for wobble, jitter and ink.' },
  },
} as const satisfies NodeDefinition;

type Props = NodeExecutionContext<typeof definition>['props'];
type Path = { pts: number[]; len: number; cum: number[]; w: number };
type Layer = { pen: number; paths: Path[] };
type Op = { k: 'travel' | 'down' | 'draw' | 'up' | 'pick' | 'drop' | 'hold' | 'feed'; t0: number; t1: number; a: number[]; b: number[]; L?: number; p?: number; pen?: number; ease?: boolean };

function fontsReady() {
  const d = abs('renders/plotter-social/_assets/display.otf'), h = abs('renders/plotter-social/_assets/hand.ttf');
  if (exists(d) && !C.GlobalFonts.has('NC Display')) C.GlobalFonts.registerFromPath(d, 'NC Display');
  if (exists(h) && !C.GlobalFonts.has('NC Hand')) C.GlobalFonts.registerFromPath(h, 'NC Hand');
  return { display: C.GlobalFonts.has('NC Display') ? 'NC Display' : 'Helvetica', hand: C.GlobalFonts.has('NC Hand') ? 'NC Hand' : 'Helvetica' };
}

/* ---- path helpers (all in u) ---- */
type Box = { x: number; y: number; w: number; h: number };
function inBox(b: Box, x: number, y: number) { return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h; }
/** Split a polyline into the runs that sit inside the box (sampled finely, so no exact clipping). */
function clipRuns(pts: number[], b: Box): number[][] {
  const out: number[][] = []; let cur: number[] = [];
  for (let i = 0; i < pts.length; i += 2) {
    if (inBox(b, pts[i], pts[i + 1])) cur.push(pts[i], pts[i + 1]);
    else if (cur.length) { if (cur.length >= 4) out.push(cur); cur = []; }
  }
  if (cur.length >= 4) out.push(cur);
  return out;
}
function rev(p: number[]) { const r: number[] = []; for (let i = p.length - 2; i >= 0; i -= 2) r.push(p[i], p[i + 1]); return r; }

/** Hatch-fill a line of type: the plotter's way to put a title down (boustrophedon scan rows). */
function hatchText(text: string, font: string, size: number, x: number, y: number, spacing: number, align: 'left' | 'right' = 'left', ss = 4): number[][] {
  const m = canvas(8, 8).g; m.font = `500 ${size * ss}px ${font}`;
  const tw = m.measureText(text).width / ss;
  const x0 = align === 'right' ? x - tw : x;
  const cw = Math.ceil(tw * ss) + 8, ch = Math.ceil(size * 1.4 * ss) + 8;
  const { g } = canvas(cw, ch);
  g.font = `500 ${size * ss}px ${font}`; g.fillStyle = '#000'; g.textBaseline = 'alphabetic';
  const base = Math.round(size * 1.05 * ss) + 4;
  g.fillText(text, 4, base);
  const d = g.getImageData(0, 0, cw, ch).data as Uint8ClampedArray;
  const paths: number[][] = []; let row = 0;
  for (let py = 0; py < ch; py += spacing * ss, row++) {
    const yy = Math.round(py), runs: number[][] = []; let s = -1;
    for (let px = 0; px <= cw; px++) {
      const on = px < cw && d[(yy * cw + px) * 4 + 3] > 110;
      if (on && s < 0) s = px; else if (!on && s >= 0) { runs.push([s, px - 1]); s = -1; }
    }
    if (row % 2) runs.reverse();
    for (const [a, b] of runs) {
      const ax = x0 + (a - 4) / ss, bx = x0 + (b - 4) / ss, uy = y + (yy - base) / ss;
      paths.push(row % 2 ? [bx, uy, ax, uy] : [ax, uy, bx, uy]);
    }
  }
  return paths;
}

/** Fill a closed region (inside test) with one continuous zig-zag: the pen stays down, a scribble. */
function scribble(inside: (x: number, y: number) => boolean, b: Box, ang: number, spacing: number): number[][] {
  const ca = Math.cos(ang), sa = Math.sin(ang), cx = b.x + b.w / 2, cy = b.y + b.h / 2, R = Math.hypot(b.w, b.h) / 2;
  const out: number[][] = []; let cur: number[] = []; let flip = false; let lastEnd: number[] | null = null;
  for (let s = -R; s <= R; s += spacing) {
    let a = Infinity, z = -Infinity;
    for (let t = -R; t <= R; t += 1) {
      const x = cx + ca * t - sa * s, y = cy + sa * t + ca * s;
      if (inside(x, y)) { a = Math.min(a, t); z = Math.max(z, t); }
    }
    if (!Number.isFinite(a)) { if (cur.length >= 4) out.push(cur); cur = []; lastEnd = null; continue; }
    const p1 = [cx + ca * a - sa * s, cy + sa * a + ca * s], p2 = [cx + ca * z - sa * s, cy + sa * z + ca * s];
    const [u, v] = flip ? [p2, p1] : [p1, p2];
    if (lastEnd && Math.hypot(u[0] - lastEnd[0], u[1] - lastEnd[1]) > spacing * 6) { if (cur.length >= 4) out.push(cur); cur = []; }
    cur.push(u[0], u[1], v[0], v[1]); lastEnd = v; flip = !flip;
  }
  if (cur.length >= 4) out.push(cur);
  return out;
}

/* ---- the eight motifs, after the plotter scans and the 5 Nov stand-ins ---- */
function motif(n: number, b: Box, sd: number): number[][] {
  const P: number[][] = [];
  switch (n) {
    case 1: { // Human First: concentric rings, cut by the frame
      const cx = b.x + b.w * 0.27, cy = b.y + b.h * 0.55;
      let i = 0;
      for (let r = 5; r < b.w * 0.8; r += 9, i++) {
        const N = Math.max(24, Math.round(r * 0.9)), pts: number[] = [];
        for (let k = 0; k <= N; k++) { const a = (k / N) * 6.2832 - 1.5708; pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
        for (const run of clipRuns(pts, b)) P.push(i % 2 ? rev(run) : run);
      }
      break;
    }
    case 2: { // Being Human Now: brushy blobs scribbled in, like the drawing scan
      const blobs = [[0.24, 0.72, 0.13, 0.16], [0.36, 0.5, 0.1, 0.12], [0.5, 0.36, 0.2, 0.2], [0.56, 0.74, 0.08, 0.1], [0.7, 0.58, 0.15, 0.18], [0.84, 0.3, 0.1, 0.16], [0.9, 0.7, 0.05, 0.08]];
      blobs.forEach(([fx, fy, rx, ry], j) => {
        const cx = b.x + b.w * fx, cy = b.y + b.h * fy, R = b.h, rot = -0.85;
        const inside = (x: number, y: number) => {
          const dx = x - cx, dy = y - cy, X = dx * Math.cos(rot) + dy * Math.sin(rot), Y = -dx * Math.sin(rot) + dy * Math.cos(rot);
          const th = Math.atan2(Y, X), wob = 0.5 + 0.9 * fbm(Math.cos(th) * 2.2 + j * 7 + sd, Math.sin(th) * 2.2 + j * 3, 4);
          return inBox(b, x, y) && (X / (rx * R * 1.4)) ** 2 + (Y / (ry * R * 0.7)) ** 2 < wob * wob;
        };
        P.push(...scribble(inside, { x: cx - R * 0.5, y: cy - R * 0.5, w: R, h: R }, rot + 0.35, 2.4));
      });
      break;
    }
    case 3: { // Resonant Spaces: faceted rings in felt dashes, breaking up toward the edge
      const cx = b.x + b.w * 0.5, cy = b.y + b.h * 0.5, Rm = b.w * 0.42;
      for (let r = 6, i = 0; r < Rm; r += 8.5, i++) {
        const rn = r / Rm, circ = 6.2832 * r;
        let s = hash1(sd + i * 3.1) * 20;
        while (s < circ) {
          const len = (12 + hash1(sd + s * 0.37 + i) * 16) * (1 - 0.5 * rn), gap = 3 + 12 * rn * rn + hash1(s + i * 9) * 4;
          if (hash1(sd + s * 1.7 + i * 5) < 1 - 0.75 * smoothstep(0.45, 1, rn)) {
            const pts: number[] = [];
            for (let t = 0; t <= len; t += 2) {
              const a = (s + t) / r, rr = r * (1 + 0.03 * Math.cos(9 * a + 0.6)) * (1 + 0.04 * (vnoise1(a * 2 + i) - 0.5) * rn * 2);
              pts.push(cx + Math.cos(a) * rr * 1.35, cy + Math.sin(a) * rr * 0.9);
            }
            for (const run of clipRuns(pts, b)) P.push(run);
          }
          s += len + gap;
        }
      }
      break;
    }
    case 4: { // Agency: the fingerprint, as pixel bars
      const px = 5.6, cx = b.x + b.w * 0.5, cy = b.y + b.h * 0.5, rx = b.h * 0.42, ry = b.h * 0.5;
      let row = 0;
      for (let y = b.y + 2; y < b.y + b.h - px; y += px, row++) {
        const runs: number[][] = []; let s = -1;
        for (let x = b.x; x <= b.x + b.w; x += px) {
          const dx = (x - cx) / rx, dy = (y - cy) / ry, e = Math.hypot(dx, dy);
          const edge = 0.92 + 0.16 * vn(x * 0.08 + sd, y * 0.08);
          // whorl ridges: rings about a core low in the print, bent by a slow warp and a sideways lean
          const ridge = Math.sin(Math.hypot(dx * 1.15 + 0.25 * dy * dy, (dy + 0.3) * 0.85) * 34 + 4.5 * fbm(x * 0.03 + sd, y * 0.03, 3) + dx * 3);
          const on = e < edge && ridge > -0.25 && hash1(x * 1.3 + y * 7.1 + sd) > 0.1;
          if (on && s < 0) s = x; else if (!on && s >= 0) { runs.push([s, x - 1.2]); s = -1; }
        }
        if (row % 2) runs.reverse();
        for (const [a, z] of runs) {
          const y1 = y + 1.2, y2 = y + px - 2.2;
          P.push(row % 2 ? [z, y1, a, y1, a, y2, z, y2] : [a, y1, z, y1, z, y2, a, y2]);
        }
      }
      break;
    }
    case 5: { // Material Library: contours of a noise field, joined into lines
      // islands of a noise field, each ringed two or three times, loose dashes where the ring breaks
      const h = (x: number, y: number) => fbm(x * 0.017 + sd * 0.7, y * 0.024 + 5, 4) + 0.08 * (vn(x * 0.2, y * 0.2) - 0.5);
      for (const p of contours(h, b, 3, [0.56, 0.6, 0.64])) for (const run of clipRuns(p, { x: b.x + 1, y: b.y + 1, w: b.w - 2, h: b.h - 2 })) P.push(run);
      break;
    }
    case 6: { // Being There: rays from a rising half-sun
      const cx = b.x + b.w * 0.5, cy = b.y + b.h + 2, r0 = b.h * 0.42, N = 44;
      for (let i = 0; i <= N; i++) {
        const a = Math.PI + (i / N) * Math.PI, pts: number[] = [];
        for (let r = r0; r < b.w; r += 3) { const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; if (!inBox(b, x, Math.min(y, b.y + b.h))) break; pts.push(x, Math.min(y, b.y + b.h)); }
        if (pts.length >= 4) P.push(i % 2 ? rev(pts) : pts);
      }
      break;
    }
    case 7: { // Leave More Gaps: rows of dashes with the gaps left in
      let row = 0;
      for (let y = b.y + 3; y < b.y + b.h - 2; y += 7.2, row++) {
        let x = b.x + hash1(sd + row) * 18; const ds: number[][] = [];
        while (x < b.x + b.w) {
          const len = 14 + hash1(x * 0.3 + row * 7 + sd) * 46, gap = 8 + hash1(x * 0.7 + row * 3) * 34;
          const mx = x + len / 2, hole = ((mx - (b.x + b.w * 0.52)) / (b.w * 0.2)) ** 2 + ((y - (b.y + b.h * 0.45)) / (b.h * 0.32)) ** 2 < 1;
          if (!hole && x + len < b.x + b.w) ds.push([x, y, x + len, y]);
          x += len + gap;
        }
        if (row % 2) ds.reverse();
        for (const d of ds) P.push(row % 2 ? [d[2], d[3], d[0], d[1]] : d);
      }
      break;
    }
    case 8: { // Cloud Observatory: slow wave lines
      const n = 18;
      for (let i = 0; i < n; i++) {
        const base = b.y + 6 + (i / (n - 1)) * (b.h - 12), pts: number[] = [];
        for (let x = b.x; x <= b.x + b.w; x += 3) pts.push(x, base + 5.5 * Math.sin(x / 34 + i * 0.32) + 6 * (vnoise1(x / 55 + i * 0.6 + sd) - 0.5));
        for (const run of clipRuns(pts, b)) P.push(i % 2 ? rev(run) : run);
      }
      break;
    }
  }
  return P;
}

/** Join marching-squares segments end to end into polylines. */
function chain(segs: number[][]): number[][] {
  const key = (x: number, y: number) => `${Math.round(x * 20)},${Math.round(y * 20)}`;
  const ends = new Map<string, number[]>();
  segs.forEach((s, i) => { for (const k of [key(s[0], s[1]), key(s[2], s[3])]) { const l = ends.get(k) ?? []; l.push(i); ends.set(k, l); } });
  const used = new Uint8Array(segs.length), out: number[][] = [];
  const next = (x: number, y: number) => (ends.get(key(x, y)) ?? []).find((j) => !used[j]);
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1; let pts = [...segs[i]];
    for (let dir = 0; dir < 2; dir++) {
      for (;;) {
        const x = pts[pts.length - 2], y = pts[pts.length - 1], j = next(x, y);
        if (j === undefined) break;
        used[j] = 1; const s = segs[j];
        if (key(s[0], s[1]) === key(x, y)) pts.push(s[2], s[3]); else pts.push(s[0], s[1]);
      }
      pts = rev(pts);
    }
    if (pts.length >= 6) out.push(pts);
  }
  return out;
}

/** Nearest-neighbour order (with reversal), so travel moves stay short like a real plot file. */
function nnOrder(paths: number[][], start: number[]): number[][] {
  const left = paths.slice(), out: number[][] = []; let [x, y] = start;
  while (left.length) {
    let bi = 0, bd = Infinity, br = false;
    for (let i = 0; i < left.length; i++) {
      const p = left[i], d0 = (p[0] - x) ** 2 + (p[1] - y) ** 2, d1 = (p[p.length - 2] - x) ** 2 + (p[p.length - 1] - y) ** 2;
      if (d0 < bd) { bd = d0; bi = i; br = false; }
      if (d1 < bd) { bd = d1; bi = i; br = true; }
    }
    const p = left.splice(bi, 1)[0], q = br ? rev(p) : p;
    out.push(q); x = q[q.length - 2]; y = q[q.length - 1];
  }
  return out;
}

/* ---- build the plot: layers of paths in u, then wobble and pixel scale ---- */
type RawLayer = { pen: number; paths: number[][]; text: Set<number[]>; w?: number };
/** Layers in plot order: black type first, then one pen per piece in the reader's order. */
function buildLayers(P: Props, F: { display: string; hand: string }): RawLayer[] {
  const order = (P.order || '').split(',').map((s) => parseInt(s, 10)).filter((n) => n >= 1 && n <= 8);
  const seq = order.length === 8 && new Set(order).size === 8 ? order : [1, 2, 3, 4, 5, 6, 7, 8];
  const sd = P.seed * 13.7;
  const layers: RawLayer[] = [];
  if (P.layout === 'year') return yearLayers(F, sd);
  if (P.layout === 'cover') {
    const S = COVER, m = 40;
    // type in black: the title top right, volume small at the foot (type is plotted without wobble)
    const type = [
      ...hatchText('New', F.display, 118, S.x1 - m, S.y0 + m + 88, 3.0, 'right'),
      ...hatchText('Conditions', F.display, 118, S.x1 - m, S.y0 + m + 196, 3.0, 'right'),
      ...hatchText('Volume 01', F.display, 24, S.x1 - m, S.y1 - m, 1.8, 'right'),
      ...hatchText('HUMAN FIRST', F.hand, 64, S.x0 + m, S.y1 - m - 4, 1.3, 'left'),
    ];
    // the stone: a handaxe, pointed at the top, its knapped faces drawn as contours of a height field
    const cx = (S.x0 + S.x1) / 2 - 30, cy = S.y0 + 620, rx = 290, ry = 360, rot = -0.42;
    const local = (x: number, y: number) => { const dx = x - cx, dy = y - cy; return [dx * Math.cos(-rot) - dy * Math.sin(-rot), dx * Math.sin(-rot) + dy * Math.cos(-rot)]; };
    const flakes = Array.from({ length: 34 }, (_, i) => [(hash1(sd + i * 3.1) - 0.5) * 1.8, (hash1(sd + i * 5.7) - 0.5) * 1.9, 0.22 + hash1(sd + i * 7.3) * 0.3]);
    const height = (x: number, y: number) => {
      const [X, Y] = local(x, y), yn = Y / ry;
      const taper = 0.4 + 0.6 * Math.pow(clamp01(yn * 0.5 + 0.5), 0.5);
      const th = Math.atan2(yn, X / rx), rr = 0.9 + 0.18 * fbm(Math.cos(th) * 1.4 + sd, Math.sin(th) * 1.4 + 3, 4);
      const s = Math.hypot(X / (rx * taper * rr), yn / rr);
      let h = 1 - s;
      // flake scars: shallow scoops that bend the contours into facets
      for (const [fx, fy, fr] of flakes) { const d = Math.hypot(X / rx - fx, yn - fy) / fr; if (d < 1) h -= 0.07 * (1 - d * d); }
      return h + 0.015 * (vn(x * 0.05, y * 0.05) - 0.5);
    };
    const stone = contours(height, { x: cx - 380, y: cy - 400, w: 760, h: 800 }, 4, Array.from({ length: 17 }, (_, i) => 0.005 + i * 0.044));
    layers.push({ pen: 0, paths: nnOrder([...type, ...stone], [slotX(0), RACK_Y]), text: new Set(type) });
    // one pen per piece: a band of dash rows across the stone, in the reader's order
    seq.forEach((n, bi) => {
      const ds: number[][] = [], ang = -0.52, ca = Math.cos(ang), sa = Math.sin(ang);
      const band = -335 + bi * 86 + hash1(n + sd) * 14;
      for (let r = 0; r < 6; r++) {
        const off = band + r * 11;
        let t = -480 + hash1(n * 3 + r + sd) * 30;
        while (t < 480) {
          const len = 5 + hash1(t * 0.31 + n + r) * (n % 2 ? 30 : 9), gap = 6 + hash1(t * 0.7 + r * 5 + n) * 12;
          const x0 = cx + ca * t - sa * off, y0 = cy + sa * t + ca * off, x1 = cx + ca * (t + len) - sa * off, y1 = cy + sa * (t + len) + ca * off;
          if (height(x0, y0) > 0.03 && height(x1, y1) > 0.03 && hash1(t + n * 11 + r) > 0.12) ds.push([x0, y0, (x0 + x1) / 2, (y0 + y1) / 2, x1, y1]);
          t += len + gap;
        }
      }
      layers.push({ pen: n, paths: nnOrder(ds, [slotX(n), RACK_Y]), text: new Set(), w: 2.1 });
    });
    return layers;
  }
  // sheet: header in black, then the 8 pieces in a 2 × 4 grid in the reader's order
  const S = SHEET, m = 44;
  const head = [
    ...hatchText('New Conditions', F.display, 36, S.x0 + m, S.y0 + m + 30, 2.2),
    ...hatchText('Vol 01 Human First', F.display, 22, S.x1 - m, S.y0 + m + 28, 2.0, 'right'),
  ];
  layers.push({ pen: 0, paths: nnOrder(head, [slotX(0), RACK_Y]), text: new Set(head) });
  const gx0 = S.x0 + m, gy0 = S.y0 + 132, gw = S.x1 - S.x0 - 2 * m, colGap = 40, rowGap = 30;
  const cw = (gw - colGap) / 2, chh = (S.y1 - m - gy0 - 3 * rowGap) / 4;
  seq.forEach((n, slot) => {
    const cx = gx0 + (slot % 2) * (cw + colGap), cy = gy0 + Math.floor(slot / 2) * (chh + rowGap);
    const title = hatchText(PIECES[n - 1], F.display, 31, cx, cy + 26, 2.1);
    const art = motif(n, { x: cx, y: cy + 44, w: cw, h: chh - 44 }, sd + n * 17);
    layers.push({ pen: n, paths: [...nnOrder(title, [slotX(n), RACK_Y]), ...nnOrder(art, [cx, cy + 44])], text: new Set(title) });
  });
  return layers;
}

/** One research item as one small pen gesture, in the hand of the piece it fed (echoes the 8 motifs). */
function yearMark(n: number, x: number, y: number, s: number, k: number): number[][] {
  const a0 = hash1(k + 0.3) * 6.2832, out: number[] = [];
  switch (n) {
    case 1: { const r = s * 0.45; for (let i = 0; i <= 22; i++) { const a = a0 + (i / 22) * 6.2832 * 0.92; out.push(x + Math.cos(a) * r, y + Math.sin(a) * r); } break; }
    case 2: { const ca = Math.cos(a0), sa = Math.sin(a0); for (let i = 0; i <= 9; i++) { const t = (i / 9 - 0.5) * s, o = (i % 2 ? 1 : -1) * s * 0.28 * Math.sin((i / 9) * Math.PI); out.push(x + ca * t - sa * o, y + sa * t + ca * o); } break; }
    case 3: { const r = s * 0.7; for (let i = 0; i <= 10; i++) { const a = a0 + (i / 10) * 1.3; out.push(x + Math.cos(a) * r * 1.3, y + Math.sin(a) * r * 0.9); } break; }
    case 4: { const h = s * 0.18, w = s * (0.5 + 0.5 * hash1(k + 4)); out.push(x - w / 2, y - h, x + w / 2, y - h, x + w / 2, y + h * 0.2, x - w / 2, y + h * 0.2, x - w / 2, y + h * 1.4, x + w / 2, y + h * 1.4); break; }
    case 5: { const r = s * 0.42; for (let i = 0; i <= 20; i++) { const a = a0 + (i / 20) * 6.2832, rr = r * (0.7 + 0.5 * vnoise1(i * 0.6 + k)); out.push(x + Math.cos(a) * rr * 1.3, y + Math.sin(a) * rr * 0.8); } break; }
    case 6: { const a = -Math.PI / 2 + (hash1(k + 6) - 0.5) * 2.2; out.push(x, y, x + Math.cos(a) * s, y + Math.sin(a) * s); break; }
    case 7: { const l = s * (0.6 + 0.8 * hash1(k + 7)); out.push(x - l / 2, y, x + l / 2, y); break; }
    default: { for (let i = 0; i <= 12; i++) { const t = (i / 12 - 0.5) * s * 1.4; out.push(x + t, y + Math.sin(i / 12 * 6.2832 + a0) * s * 0.16); } }
  }
  return [out];
}

/** The year: research items plotted week by week, two months a pass, one pen per piece; marks start as
 *  confetti all over the sheet and gather to their piece over the year; the black pen opens it (Dec 2025)
 *  and closes it with the position, plotted on top: Human First. */
function yearLayers(F: { display: string; hand: string }, sd: number): RawLayer[] {
  const S = SHEET, m = 44, sw = S.x1 - S.x0 - 2 * m, shh = S.y1 - S.y0 - 2 * m;
  const counts = weeklyCounts(), layers: RawLayer[] = [];
  const passes = 6, perPass = WEEKS / passes;
  // Dec 2025: the first black mark, a small spiral where it all starts
  const sp: number[] = [], ox = S.x0 + m + sw * 0.5, oy = S.y0 + m + shh * 0.5;
  for (let i = 0; i <= 60; i++) { const a = i * 0.32, r = 2 + i * 0.28; sp.push(ox + Math.cos(a) * r, oy + Math.sin(a) * r); }
  layers.push({ pen: 0, paths: [sp], text: new Set() });
  let k = 0;
  for (let ps = 0; ps < passes; ps++) {
    const byPen: number[][][] = Array.from({ length: 9 }, () => []);
    for (let w = ps * perPass; w < (ps + 1) * perPass; w++) {
      const t = w / (WEEKS - 1), focus = smoothstep(0.12, 0.8, t);
      for (let i = 0; i < counts[w]; i++, k++) {
        const kk = sd + k * 1.913, n = pieceOf(kk);
        // early on it lands anywhere; over the year it gathers to its piece
        const rx = S.x0 + m + hash1(kk + 1.1) * sw, ry = S.y0 + m + hash1(kk + 2.2) * shh * 0.86;
        const g1 = hash1(kk + 3.3) + hash1(kk + 4.4) - 1, g2 = hash1(kk + 5.5) + hash1(kk + 6.6) - 1, spread = 170 - 112 * focus;
        const zx = S.x0 + m + ZONES[n - 1][0] * sw + g1 * spread, zy = S.y0 + m + ZONES[n - 1][1] * shh + g2 * spread * 0.9;
        const x = rx + (zx - rx) * focus, y = ry + (zy - ry) * focus;
        byPen[n].push(...yearMark(n, x, y, (16 + 22 * hash1(kk + 8.8)) * (0.8 + 0.5 * t), kk));
      }
    }
    for (let n = 1; n <= 8; n++) if (byPen[n].length) layers.push({ pen: n, paths: nnOrder(byPen[n], [slotX(n), RACK_Y]), text: new Set(), w: 0.85 });
  }
  // Nov 2026: the position, plotted on top in black
  const type = [
    ...hatchText('Human First', F.display, 112, S.x0 + m, S.y1 - m - 6, 2.6),
    ...hatchText('New Conditions  Vol 01', F.display, 24, S.x1 - m, S.y1 - m - 128, 1.8, 'right'),
  ];
  layers.push({ pen: 0, paths: nnOrder(type, [slotX(0), RACK_Y]), text: new Set(type) });
  return layers;
}

/** Contour lines of a height field over a box (marching squares, joined into polylines). */
function contours(h: (x: number, y: number) => number, b: Box, st: number, levels: number[]): number[][] {
  const nx = Math.floor(b.w / st), ny = Math.floor(b.h / st), field: number[] = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) field.push(h(b.x + i * st, b.y + j * st));
  const out: number[][] = [];
  levels.forEach((lv, li) => {
    const segs: number[][] = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const v = [field[j * (nx + 1) + i], field[j * (nx + 1) + i + 1], field[(j + 1) * (nx + 1) + i + 1], field[(j + 1) * (nx + 1) + i]];
      const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], hits: number[][] = [];
      for (let e = 0; e < 4; e++) {
        const a = v[e], z = v[(e + 1) % 4];
        if ((a < lv) !== (z < lv)) { const t = (lv - a) / (z - a), p = c[e], q = c[(e + 1) % 4]; hits.push([b.x + (p[0] + (q[0] - p[0]) * t) * st, b.y + (p[1] + (q[1] - p[1]) * t) * st]); }
      }
      if (hits.length >= 2) segs.push([...hits[0], ...hits[1]]);
      if (hits.length === 4) segs.push([...hits[2], ...hits[3]]);
    }
    for (const p of chain(segs)) out.push(li % 2 ? rev(p) : p);
  });
  return out;
}

function finishPaths(raw: RawLayer[], P: Props, u: number): Layer[] {
  const out: Layer[] = [];
  raw.forEach(({ pen, paths, text, w: wMul = 1 }) => {
    const ps: Path[] = paths.map((p0, pi) => {
      const calm = text.has(p0) ? 0.15 : 1; // type keeps its shape: almost no wobble
      // subdivide long segments so the wobble bends straight strokes too
      const p: number[] = [p0[0], p0[1]];
      for (let i = 2; i < p0.length; i += 2) {
        const n = Math.max(1, Math.ceil(Math.hypot(p0[i] - p0[i - 2], p0[i + 1] - p0[i - 1]) / 5));
        for (let j = 1; j <= n; j++) p.push(p0[i - 2] + ((p0[i] - p0[i - 2]) * j) / n, p0[i - 1] + ((p0[i + 1] - p0[i - 1]) * j) / n);
      }
      const k = P.seed * 7.1 + pen * 101.3 + pi * 3.77;
      let s = 0; const pts: number[] = [], cum: number[] = [0];
      const fw = 1 / 55;
      for (let i = 0; i < p.length; i += 2) {
        if (i > 0) s += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 3]);
        // wobble is slow, and keyed to where the pen is on the sheet, so overlapping strokes wobble together
        const wx = ((vnoise1(p[i] * fw + p[i + 1] * 0.013 + pen * 9.1) - 0.5) * 2 * P.wobble + (hash1(k + i * 1.3) - 0.5) * 2 * P.jitter) * calm;
        const wy = ((vnoise1(p[i + 1] * fw + p[i] * 0.011 + pen * 5.3 + 40) - 0.5) * 2 * P.wobble + (hash1(k + i * 2.9 + 5) - 0.5) * 2 * P.jitter) * calm;
        pts.push((p[i] + wx) * u, (p[i + 1] + wy) * u);
      }
      for (let i = 2; i < pts.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
      return { pts, cum, len: cum[cum.length - 1], w: P.pen * wMul * u * (0.9 + 0.2 * vnoise1(pi * 0.21 + pen)) };
    });
    out.push({ pen, paths: ps });
  });
  return out;
}

/* ---- the timeline: fixed-time pen changes and feed, the rest scaled to fill the loop ---- */
function timeline(layers: Layer[], P: Props, u: number, W: number) {
  const slot = (pen: number) => [slotX(pen) * u, RACK_Y * u];
  type Raw = Omit<Op, 't0' | 't1'> & { dur?: number; cost?: number };
  const raw: Raw[] = [];
  const ch = Math.max(0.12, P.changeSeconds), tv = ch * 0.3, dw = ch * 0.12;
  let pos = slot(layers[0].pen);
  raw.push({ k: 'pick', a: pos, b: pos, pen: layers[0].pen, dur: dw * 1.6 });
  layers.forEach((L, li) => {
    if (li > 0) {
      const prev = layers[li - 1].pen;
      raw.push({ k: 'travel', a: pos, b: slot(prev), dur: tv, ease: true }); pos = slot(prev);
      raw.push({ k: 'drop', a: pos, b: pos, pen: prev, dur: dw });
      raw.push({ k: 'travel', a: pos, b: slot(L.pen), dur: ch - 2 * tv - 2 * dw, ease: true }); pos = slot(L.pen);
      raw.push({ k: 'pick', a: pos, b: pos, pen: L.pen, dur: dw });
    }
    L.paths.forEach((p, pi) => {
      const st = [p.pts[0], p.pts[1]];
      if (pi === 0) raw.push({ k: 'travel', a: pos, b: st, dur: tv, ease: true });
      else raw.push({ k: 'travel', a: pos, b: st, cost: Math.hypot(st[0] - pos[0], st[1] - pos[1]) / u / 3.2 + 1.5, ease: true });
      raw.push({ k: 'down', a: st, b: st, L: li, p: pi, cost: 2.2 });
      const en = [p.pts[p.pts.length - 2], p.pts[p.pts.length - 1]];
      raw.push({ k: 'draw', a: st, b: en, L: li, p: pi, cost: p.len / u });
      raw.push({ k: 'up', a: en, b: en, L: li, p: pi, cost: 1.2 });
      pos = en;
    });
  });
  const last = layers[layers.length - 1].pen;
  raw.push({ k: 'travel', a: pos, b: slot(last), dur: tv, ease: true }); pos = slot(last);
  raw.push({ k: 'drop', a: pos, b: pos, pen: last, dur: dw });
  raw.push({ k: 'hold', a: pos, b: pos, dur: P.holdSeconds });
  raw.push({ k: 'feed', a: pos, b: slot(layers[0].pen), dur: P.feedSeconds, ease: true });
  const fixed = raw.reduce((s, r) => s + (r.dur ?? 0), 0), cost = raw.reduce((s, r) => s + (r.cost ?? 0), 0);
  const k = Math.max(1e-6, (P.loopSeconds - fixed) / Math.max(1, cost));
  let t = 0;
  const ops: Op[] = raw.map((r) => { const d = r.dur ?? (r.cost ?? 0) * k; const o = { ...r, t0: t, t1: t + d } as Op; t += d; return o; });
  void W;
  return { ops, plotEnd: ops[ops.length - 2].t0, feedOp: ops[ops.length - 1] };
}

/* ---- felt ink on a rect (same model as ripple-plot) ---- */
function boxBlur(src: Float32Array, W: number, H: number, r: number) {
  if (r < 1) return src;
  const tmp = new Float32Array(W * H), dst = new Float32Array(W * H), n = 2 * r + 1;
  for (let y = 0; y < H; y++) { const row = y * W; let s = 0; for (let x = -r; x <= r; x++) s += src[row + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { tmp[row + x] = s / n; s += src[row + Math.min(W - 1, x + r + 1)] - src[row + Math.max(0, x - r)]; } }
  for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[Math.min(H - 1, Math.max(0, y)) * W + x]; for (let y = 0; y < H; y++) { dst[y * W + x] = s / n; s += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x]; } }
  return dst;
}
function feltShade(g: Ctx, c: Ctx, W: number, H: number, u: number, ox: number, oy: number, ink: RGB, paper: RGB, pool: number, off: number) {
  const sd = g.getImageData(0, 0, W, H).data as Uint8ClampedArray, cd = c.getImageData(0, 0, W, H).data as Uint8ClampedArray;
  const S = new Float32Array(W * H), K = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) { S[i] = sd[i * 4 + 3] / 255; K[i] = cd[i * 4 + 3] / 255; }
  // bleed scales with the sheet, so a preview keeps thin lines whole instead of blurring them away
  const rb = Math.floor(1.6 * u), rag = 0.45 + 0.4 * clamp01((u - 0.5) / 0.5);
  const B = boxBlur(boxBlur(S, W, H, rb), W, H, rb >> 1), Kb = boxBlur(K, W, H, Math.max(1, Math.round(3 * u)));
  const f1 = 1 / (6 * u), f2 = 1 / (1.7 * u), f3 = 1 / (0.9 * u), fd = 1 / (40 * u);
  const img = g.createImageData(W, H), p = img.data as Uint8ClampedArray;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    // a felt tip covers its whole width: lift half-covered pixels so a line between pixel rows stays whole
    const i = y * W + x, b = Math.min(1, B[i] * 1.6);
    if (b < 0.1) continue;
    // noise is keyed to the sheet, not the rect, so a stroke keeps its edge as the rect grows
    const gx = x + ox + 0.5 + off, gy = y + oy + 0.5 + off * 0.7;
    const n = 0.25 * vn(gx * f1, gy * f1) + 0.35 * vn(gx * f2, gy * f2) + 0.4 * vn(gx * f3, gy * f3);
    const thr = 0.45 + (n - 0.5) * rag;
    let cov = smoothstep(thr - 0.05, thr + 0.05, b);
    if (cov <= 0) continue;
    cov *= 1 - 0.08 * smoothstep(0.72, 0.92, vn(gx * f2 * 0.8 + 11, gy * f2 * 0.8 + 7));
    const pooled = smoothstep(0.45, 0.85, Kb[i]) * pool;
    const lift = clamp01(0.24 * (1 - pooled) + 0.09 * (fbm(gx * fd, gy * fd, 3) - 0.5) * 2 * 0.5);
    const k = i * 4;
    for (let q = 0; q < 3; q++) p[k + q] = clamp01(ink[q] + (paper[q] - ink[q]) * lift) * 255;
    p[k + 3] = clamp01(cov) * 255;
  }
  g.putImageData(img, 0, 0);
}

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const W = Math.max(200, Math.round(P.width)), H = Math.round(W * 1.25), u = W / 1000;
  const F = fontsReady();
  // the plot is rebuilt every frame from props alone, so any frame renders on its own
  const layers = finishPaths(buildLayers(P, F), P, u);
  const tl = timeline(layers, P, u, W);
  const frames = Math.max(1, Math.round(P.loopSeconds * P.fps));
  const f = ((Math.round(P.frame) - 1) % frames + frames) % frames;
  let t = P.time >= 0 ? P.time : (f / frames) * P.loopSeconds;
  if (P.timelapse) t = tl.plotEnd + 0.01;

  const Sh = P.layout === 'cover' ? COVER : SHEET;
  const sx = Sh.x0 * u, sy = Sh.y0 * u, sw = (Sh.x1 - Sh.x0) * u, shh = (Sh.y1 - Sh.y0) * u;
  const paper = hex(P.paper);

  // where is the machine, and which op is it in
  const ops = tl.ops;
  let oi = ops.findIndex((o) => t < o.t1); if (oi < 0) oi = ops.length - 1;
  const op = ops[oi], fr = clamp01((t - op.t0) / Math.max(1e-6, op.t1 - op.t0));
  const e = op.ease ? fr * fr * (3 - 2 * fr) : fr;
  let head = [op.a[0] + (op.b[0] - op.a[0]) * e, op.a[1] + (op.b[1] - op.a[1]) * e];
  if (op.k === 'draw') head = pointAt(layers[op.L!].paths[op.p!], fr);
  const penDown = op.k === 'draw' || (op.k === 'down' && fr > 0.4) || (op.k === 'up' && fr < 0.5);
  // the pen in the carriage, and the rack
  let active = -1; const inRack = new Set<number>(layers.map((l) => l.pen));
  for (const o of ops) {
    if (o.t0 > t) break;
    const happened = t >= (o.t0 + o.t1) / 2;
    if (o.k === 'pick' && happened) { active = o.pen!; inRack.delete(o.pen!); }
    if (o.k === 'drop' && happened) { active = -1; inRack.add(o.pen!); }
  }

  // ---- the sheet: paper plus every stroke drawn so far ----
  const pc = canvas(sw, shh);
  paperSheet(pc.g, Math.round(sw), Math.round(shh), P.paper, 0.5, P.seed * 3.3);
  fibres(pc.g, Math.round(sw), Math.round(shh), u, 0.45, P.seed * 9.1);
  const paperCv = pc.cv;
  const sheet = canvas(W, H);
  sheet.g.drawImage(paperCv, sx, sy);
  // which strokes are down: everything before the current op, plus the current draw partially
  const lastDone = new Map<number, number>(); let partial: { L: number; p: number; fr: number } | null = null;
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i];
    if (o.k !== 'draw') continue;
    if (o.t0 > t) break;
    if (t >= o.t1) lastDone.set(o.L!, Math.max(lastDone.get(o.L!) ?? -1, o.p!));
    else partial = { L: o.L!, p: o.p!, fr: (t - o.t0) / (o.t1 - o.t0) };
  }
  // a path whose pen-down has started gets its pooled dot even before it draws
  const downNow = op.k === 'down' && fr > 0.4 ? { L: op.L!, p: op.p! } : null;
  // shade one pass per pen (a pen's layers share one ink); a black layer stays its own pass, so the
  // closing type lands on top of the colour while the opening mark stays underneath
  type Stroke = { pts: number[]; w: number; fresh: number; startDot: boolean; endDot: boolean };
  const groups = new Map<string, { pen: number; strokes: Stroke[] }>();
  for (let li = 0; li < layers.length; li++) {
    const L = layers[li], nDone = (lastDone.get(li) ?? -1) + 1, key = L.pen === 0 ? `k${li}` : `p${L.pen}`;
    if (!groups.has(key)) groups.set(key, { pen: L.pen, strokes: [] });
    const strokes = groups.get(key)!.strokes;
    for (let pi = 0; pi < nDone; pi++) strokes.push({ pts: L.paths[pi].pts, w: L.paths[pi].w, fresh: 1 - pi / L.paths.length, startDot: true, endDot: true });
    if (partial && partial.L === li) {
      const pth = L.paths[partial.p];
      strokes.push({ pts: slicePath(pth, partial.fr), w: pth.w, fresh: 1 - partial.p / L.paths.length, startDot: true, endDot: false });
    }
    if (downNow && downNow.L === li) { const pth = L.paths[downNow.p]; strokes.push({ pts: [pth.pts[0], pth.pts[1], pth.pts[0] + 0.01, pth.pts[1]], w: pth.w, fresh: 1, startDot: true, endDot: false }); }
  }
  for (const [gk, G] of groups) {
    const strokes = G.strokes, L = { pen: G.pen };
    if (!strokes.length) continue;
    void gk;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of strokes) for (let i = 0; i < s.pts.length; i += 2) { x0 = Math.min(x0, s.pts[i]); x1 = Math.max(x1, s.pts[i]); y0 = Math.min(y0, s.pts[i + 1]); y1 = Math.max(y1, s.pts[i + 1]); }
    const pad = Math.ceil(10 * u + 4);
    const rx = Math.max(0, Math.floor(x0) - pad), ry = Math.max(0, Math.floor(y0) - pad);
    const rw = Math.min(W, Math.ceil(x1) + pad) - rx, rh = Math.min(H, Math.ceil(y1) + pad) - ry;
    if (rw < 2 || rh < 2) continue;
    const shape = canvas(rw, rh), count = canvas(rw, rh);
    for (const x of [shape.g, count.g]) { x.translate(-rx, -ry); x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#000'; x.fillStyle = '#000'; }
    for (const s of strokes) {
      const n = s.pts.length / 2;
      // a fresh pen lays down more ink; it dries along the piece
      const load = 0.38 + 0.3 * (1 - P.dryout + P.dryout * s.fresh);
      for (const [x, a] of [[shape.g, 1], [count.g, load]] as [Ctx, number][]) {
        x.globalAlpha = a; x.lineWidth = s.w;
        x.beginPath(); x.moveTo(s.pts[0], s.pts[1]); for (let k = 2; k < s.pts.length; k += 2) x.lineTo(s.pts[k], s.pts[k + 1]); x.stroke();
      }
      // pooling: the pen sits for a moment where it sets down, and a little where it lifts
      const dot = (px: number, py: number, r: number, a: number) => { for (const [x, al] of [[shape.g, 1], [count.g, a]] as [Ctx, number][]) { x.globalAlpha = al; x.beginPath(); x.arc(px, py, r, 0, 6.2832); x.fill(); } };
      const hk = hash1(s.pts[0] * 0.37 + s.pts[1] * 0.71);
      if (s.startDot) dot(s.pts[0], s.pts[1], s.w * (0.58 + 0.25 * hk), 0.95 * P.pool + 0.2);
      if (s.endDot && n > 1) dot(s.pts[s.pts.length - 2], s.pts[s.pts.length - 1], s.w * (0.5 + 0.12 * hk), 0.6 * P.pool);
    }
    shape.g.globalAlpha = 1; count.g.globalAlpha = 1;
    shape.g.setTransform(1, 0, 0, 1, 0, 0); count.g.setTransform(1, 0, 0, 1, 0, 0);
    feltShade(shape.g, count.g, rw, rh, u, rx, ry, PEN_RGB[L.pen], paper, P.pool, L.pen * 31.7);
    sheet.g.save(); sheet.g.beginPath(); sheet.g.rect(sx, sy, sw, shh); sheet.g.clip();
    sheet.g.drawImage(shape.cv, rx, ry); sheet.g.restore();
  }
  // timelapse: the pen-up journeys as graphite hairlines over the finished plot
  if (P.timelapse && P.layout !== 'year') {
    const g = sheet.g; g.save(); g.beginPath(); g.rect(sx, sy, sw, shh); g.clip();
    g.lineWidth = Math.max(0.6, 0.9 * u); g.lineCap = 'round';
    for (const o of ops) {
      if (o.k !== 'travel' || o.t0 > tl.plotEnd) continue;
      if (Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]) < 1) continue;
      const toRack = o.a[1] > (Sh.y1 * u) || o.b[1] > (Sh.y1 * u);
      g.strokeStyle = toRack ? css(oklch(0.5, 0.01, 75), 0.7) : css(oklch(0.45, 0.01, 75), 0.55);
      g.beginPath(); g.moveTo(o.a[0], o.a[1]); g.lineTo(o.b[0], o.b[1]); g.stroke();
    }
    g.restore();
  }

  // ---- compose the frame: bed, rails, sheet(s), rack, gantry ----
  const { cv, g } = canvas(W, H);
  g.fillStyle = ok(0.235); g.fillRect(0, 0, W, H);
  g.fillStyle = ok(0.205); g.fillRect(6 * u, 0, 18 * u, H); g.fillRect(W - 24 * u, 0, 18 * u, H);
  let dy = 0;
  if (op.k === 'feed') dy = -e * 1210 * u;
  g.drawImage(sheet.cv, 0, dy);
  if (op.k === 'feed') g.drawImage(paperCv, sx, sy + dy + 1210 * u);
  // rack strip: the bed beyond the sheet, with a pen slot for every pen
  g.fillStyle = ok(0.235); g.fillRect(24 * u, (SHEET.y1 + 10) * u, W - 48 * u, H);
  g.fillStyle = ok(0.28); g.fillRect(70 * u, (RACK_Y - 30) * u, W - 140 * u, 60 * u);
  for (const L of layers) {
    const x = slotX(L.pen) * u, y = RACK_Y * u;
    g.fillStyle = ok(0.16); g.beginPath(); g.arc(x, y, 17 * u, 0, 6.2832); g.fill();
    if (inRack.has(L.pen)) penTop(g, x, y, 1, L.pen, u);
  }
  // gantry: shadow, the X rail at the pen's y, its end blocks, the carriage with the pen
  const [hx, hy] = head, lift = penDown ? 0 : 1;
  g.fillStyle = 'rgba(10,9,8,0.28)';
  g.fillRect(8 * u + 4 * u, hy - 9 * u + 7 * u, W - 16 * u, 18 * u);
  roundRect(g, hx - 32 * u + (4 + 4 * lift) * u, hy - 26 * u + (6 + 5 * lift) * u, 64 * u, 52 * u, 6 * u); g.fill();
  g.fillStyle = ok(0.37); g.fillRect(8 * u, hy - 9 * u, W - 16 * u, 18 * u);
  g.fillStyle = ok(0.47); g.fillRect(8 * u, hy - 9 * u, W - 16 * u, 2 * u);
  g.fillStyle = ok(0.31); g.fillRect(4 * u, hy - 17 * u, 24 * u, 34 * u); g.fillRect(W - 28 * u, hy - 17 * u, 24 * u, 34 * u);
  g.fillStyle = ok(0.3); roundRect(g, hx - 32 * u, hy - 26 * u, 64 * u, 52 * u, 6 * u); g.fill();
  g.fillStyle = ok(0.41); g.fillRect(hx - 32 * u + 6 * u, hy - 26 * u, 52 * u, 2 * u);
  g.fillStyle = ok(0.17); g.beginPath(); g.arc(hx, hy, 15 * u, 0, 6.2832); g.fill();
  if (active >= 0) penTop(g, hx, hy, 1 + 0.18 * lift, active, u);

  context.outputs.image.set(savePng(cv, `renders/page-nc-penlive/_work/${context.nodeId}.png`) as ImageRef);
}

/** The pen seen from above: its body in the pen's ink, a lighter rim, the cap's dark centre. */
function penTop(g: Ctx, x: number, y: number, s: number, pen: number, u: number) {
  const c = PEN_RGB[pen];
  g.fillStyle = pen === 0 ? ok(0.62) : css(c); g.beginPath(); g.arc(x, y, 12 * u * s, 0, 6.2832); g.fill();
  g.fillStyle = pen === 0 ? css(c) : ok(0.2); g.beginPath(); g.arc(x, y, (pen === 0 ? 10 : 4.5) * u * s, 0, 6.2832); g.fill();
  if (pen === 0) { g.fillStyle = ok(0.62); g.beginPath(); g.arc(x, y, 3.5 * u * s, 0, 6.2832); g.fill(); }
}
function roundRect(g: Ctx, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r); g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h); g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r); g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
}
function pointAt(p: Path, fr: number): number[] {
  const d = fr * p.len; let i = 1;
  while (i < p.cum.length - 1 && p.cum[i] < d) i++;
  const a = p.cum[i - 1], b = p.cum[i], t = b > a ? (d - a) / (b - a) : 0;
  return [p.pts[(i - 1) * 2] + (p.pts[i * 2] - p.pts[(i - 1) * 2]) * t, p.pts[(i - 1) * 2 + 1] + (p.pts[i * 2 + 1] - p.pts[(i - 1) * 2 + 1]) * t];
}
function slicePath(p: Path, fr: number): number[] {
  const d = fr * p.len, out = [p.pts[0], p.pts[1]];
  for (let i = 1; i < p.cum.length; i++) {
    if (p.cum[i] <= d) { out.push(p.pts[i * 2], p.pts[i * 2 + 1]); continue; }
    const q = pointAt(p, fr); out.push(q[0], q[1]); break;
  }
  if (out.length < 4) out.push(p.pts[0] + 0.01, p.pts[1]);
  return out;
}
/** Short curled hairs in the paper, as the scans show them. */
function fibres(g: Ctx, W: number, H: number, u: number, amount: number, seed: number) {
  const n = Math.round(amount * 260 * (W * H) / 1e6);
  g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const k = seed + i * 5.13;
    let x = hash1(k) * W, y = hash1(k + 1) * H, a = hash1(k + 2) * 6.283;
    const len = (6 + hash1(k + 3) * 22) * u, curl = (hash1(k + 4) - 0.5) * 0.5, tone = 0.6 + hash1(k + 5) * 0.25;
    g.strokeStyle = `rgba(${Math.round(tone * 255)},${Math.round(tone * 250)},${Math.round(tone * 240)},${0.2 + hash1(k + 6) * 0.3})`;
    g.lineWidth = Math.max(0.5, 0.7 * u);
    g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < 6; s++) { a += curl + (fbm(x * 0.02, y * 0.02, 2) - 0.5) * 0.4; x += Math.cos(a) * len / 6; y += Math.sin(a) * len / 6; g.lineTo(x, y); }
    g.stroke();
  }
}
