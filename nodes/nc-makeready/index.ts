// nc-makeready — New Conditions Vol 1, motion direction 3: the press run is the animation.
// Seen from above a delivery pile: each spread of the book slides onto the pile, the silver plate
// sweeps down it (metallic, catching a moving light), then the black plate. Early sheets are
// make-ready: black drifts out of register (with fan-out), ink keys are uneven so zones starve or
// flood, the image ghosts a cylinder-turn down the sheet and dots slur in the feed direction. Over
// the run the press pulls back into register, drifts once more, and settles on the OK sheet. The pile
// table steps down as sheets land, reaches 68 pages, then the pile dithers away and the table rises.
//
// Everything is drawn as press output: two separations per spread (silver, black) as tint values,
// screened with an AM dot at 45° (silver) and 15° (black), so tints, starvation and slur come from
// the dots themselves, not from a filter. Hard edges throughout; colours in OKLCH via LUTs.
// Drive `frame` with $F. Loop is `loopFrames` long and seamless.
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { existsSync } from 'node:fs';
import { C, abs, canvas, clamp01, hash1, hash2, savePng, vn, type Ctx } from '../../lib/plotter-kit';
import { BAYER8, LUT, MR_SEP_VERSION as SEP_VERSION, MR_WORK as WORK, PIECES, sepCache, type Piece, type Seps } from '../../lib/nc-makeready';

export const definition = {
  apiVersion: 1,
  label: 'NC Make-ready',
  description: 'Renders one frame of the New Conditions press-run loop: spreads land on a delivery pile and are printed silver then black, drifting from make-ready into register.',
  category: 'project',
  tags: ['nc', 'makeready', 'print', 'press'],
  icon: 'Printer',
  runsOn: 'server',
  inputs: {},
  outputs: {
    image: { kind: 'data', type: 'image', description: 'The rendered frame as a PNG.' },
  },
  props: {
    width: { type: 'int', default: 540, label: 'Width (px; 540 = 50% of 1080)', description: 'Frame width in px; drawing scales with width / 540.' },
    height: { type: 'int', default: 675, label: 'Height (px; 4:5)', description: 'Frame height in px (4:5 with the default width).' },
    frame: { type: 'float', default: 0, label: 'Frame (drive with $F)', description: 'Frame number, usually $F; wraps every loopFrames.' },
    loopFrames: { type: 'int', default: 240, label: 'Loop length (frames)', description: 'Loop length in frames (minimum 16).' },
    pages: { type: 'int', default: 68, label: 'Pages on the pile at the end', description: 'Number of sheets on the pile when the run ends.' },
    sequence: { type: 'string', default: '1,0.7,0.42,0.2,0.62,0.3,0.1,0', label: 'Make-ready severity per sheet (8 values, 1 = worst)', description: 'Comma-separated make-ready severity 0..1 for each of the 8 hero sheets; 1 is worst.' },
    severity: { type: 'float', default: 1, label: 'Severity scale', description: 'Multiplier on every severity value (result clamped to 0..1).' },
    cell: { type: 'float', default: 4.6, label: 'Screen cell (px at 540 wide)', description: 'Halftone screen cell size in px at 540 wide.' },
    sheen: { type: 'float', default: 1, label: 'Silver sheen', description: 'Strength of the travelling silver highlight; 0 is matte.' },
    labels: { type: 'bool', default: true, label: 'Captions', description: 'Draw the title, sheet state and page count captions.' },
    seed: { type: 'int', default: 7, label: 'Seed', description: 'Random seed for register drift, ink keys and pile jog.' },
    scanDir: { type: 'string', default: '/Users/marcus/Documents/Substrate/Work/Projects/New Conditions/_attachments', label: 'Folder with the plot-*.jpg scans', description: 'Folder holding the plotter scans used as spread art; missing scans fall back to drawn art.' },
    font: { type: 'string', default: 'renders/plotter-social/_assets/display.otf', label: 'Display font', description: 'Display font file, relative to the project; falls back to Helvetica if missing.' },
  },
} as const satisfies NodeDefinition;

type Props = NodeExecutionContext<typeof definition>['props'];

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const W = P.width, H = P.height, s = W / 540;
  const LF = Math.max(16, P.loopFrames);
  const f = ((Math.round(P.frame) % LF) + LF) % LF;
  const NS = PIECES.length;

  // fonts
  const fontPath = abs(P.font);
  if (existsSync(fontPath) && !C.GlobalFonts.has('NCD')) C.GlobalFonts.registerFromPath(fontPath, 'NCD');
  const FONT = C.GlobalFonts.has('NCD') ? 'NCD' : 'Helvetica';

  // geometry: the delivery pile's top face is fixed; the table steps down as sheets land
  const Sw = Math.round(W * 0.84), Sh = Math.round(Sw * 0.82);
  const ox = Math.round((W - Sw) / 2), oy = Math.round(H * 0.11);
  const th = Math.max(1, Math.round(2 * s));

  // timeline
  const slot = Math.floor((LF * 0.9333) / NS); // 28 at 240
  const endStart = slot * NS;
  const slideEnd = Math.round(slot * 0.22), sEnd = Math.round(slot * 0.47), kEnd = Math.round(slot * 0.72);
  let k: number, local: number;
  if (f < endStart) { k = Math.floor(f / slot); local = f - k * slot; } else { k = NS - 1; local = slot + (f - endStart); }
  const layersBelow = (i: number) => (i <= 0 ? 0 : Math.round(((P.pages - 1) * i) / (NS - 1)));
  const slideP = clamp01(local / slideEnd);
  const prevLayers = layersBelow(k - 1), nextLayers = layersBelow(k);
  // pile under the arriving sheet grows layer by layer while it slides in (the run between hero sheets)
  const n = k === 0 ? 0 : slideP >= 1 ? nextLayers : prevLayers + Math.floor((nextLayers - prevLayers) * slideP);
  const ditherStart = endStart + Math.round((LF - endStart) / 2);
  const riseFrames = 4;
  const gone = f >= ditherStart ? clamp01((f - ditherStart + 1) / (LF - ditherStart - riseFrames)) : 0;
  const rise = clamp01((f - (LF - riseFrames) + 1) / riseFrames);
  const ease = (t: number) => 1 - (1 - t) ** 3;
  const step = Math.max(2, Math.round(4 * s));
  const slideY = Math.round((-(Sh + 30 * s) * (1 - ease(slideP))) / step) * step; // pixel-stepped
  const sweepS = local < slideEnd ? 0 : clamp01((local - slideEnd) / (sEnd - slideEnd));
  const sweepK = local < sEnd ? 0 : clamp01((local - sEnd) / (kEnd - sEnd));
  const tableDrop = Math.round((n + (k > 0 || slideP >= 1 ? 1 : 0)) * th * (1 - rise)); // the empty table rises in the last frames

  // make-ready state per sheet
  const seq = P.sequence.split(',').map((v) => parseFloat(v)).filter((v) => Number.isFinite(v));
  const sev = (i: number) => clamp01((seq[i] ?? 0) * P.severity);
  const state = (i: number) => {
    const e = sev(i), a = hash1(i * 17.3 + P.seed) * Math.PI * 2;
    const keysK: number[] = [], keysS: number[] = [];
    for (let z = 0; z < 16; z++) {
      keysK.push(Math.min(1.3, Math.max(0.28, 1 + e * 0.75 * (hash1(z * 13.1 + i * 7.7 + P.seed) - 0.5) * 2)));
      keysS.push(Math.min(1.2, Math.max(0.45, 1 + e * 0.45 * (hash1(z * 5.3 + i * 3.1 + P.seed * 2) - 0.5) * 2)));
    }
    return {
      kx: e * 9 * s * Math.cos(a), ky: e * 6 * s * Math.sin(a), fan: e * 5 * s,
      sx: e * 2 * s * Math.cos(a + 2), sy: e * 1.5 * s * Math.sin(a + 2),
      ghost: 0.04 + e * 0.22, slur: Math.round(e * 2 * s), mottle: 0.08 + e * 0.3, keysK, keysS,
    };
  };

  // separations for the sheets on screen
  const seps = async (i: number) => buildSeps(PIECES[i], Sw, Sh, P);
  const cur = await seps(k);
  const prev = k > 0 && slideP < 1 ? await seps(k - 1) : null;

  // pixel buffer
  const out = canvas(W, H);
  const img = out.g.createImageData(W, H);
  const d = img.data as Uint8ClampedArray;
  const put = (x: number, y: number, T: Uint8Array, L: number, mul = 1) => {
    const li = Math.max(0, Math.min(511, Math.round(L * 511))) * 3, q = (y * W + x) * 4;
    d[q] = T[li] * mul; d[q + 1] = T[li + 1] * mul; d[q + 2] = T[li + 2] * mul; d[q + 3] = 255;
  };
  const vanished = (x: number, y: number) => gone > 0 && BAYER8[((y >> 1) & 7) * 8 + ((x >> 1) & 7)] < gone;

  // 1. ground, with the pile's hard shadow
  const shX0 = ox + Sw, shX1 = ox + Sw + Math.round(8 * s), shY0 = oy + Math.round(8 * s), shY1 = oy + Sh + tableDrop + Math.round(18 * s);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const inShadow = x >= shX0 && x < shX1 && y >= shY0 && y < shY1 && !vanished(x, y);
    put(x, y, LUT.bg, (inShadow ? 0.855 : 0.915) + (hash2(x, y) - 0.5) * 0.006);
  }

  // 2. pile table (board): top face rim and front edge, lowered with the pile
  const bm = Math.round(6 * s), bh = Math.round(8 * s);
  const bY1 = oy + Sh + tableDrop;
  for (let y = Math.max(0, bY1); y < Math.min(H, bY1 + bh); y++) for (let x = ox - bm; x < ox + Sw + bm; x++) {
    if (x < 0 || x >= W) continue;
    put(x, y, LUT.board, y - bY1 < Math.max(1, Math.round(2 * s)) ? 0.58 : 0.42);
  }

  // 3. pile front face: one hairline layer per sheet; make-ready waste near the bottom is jogged out
  const layerCount = n + (k > 0 || slideP >= 1 ? 1 : 0); // + the sheet on top once it has landed
  const pileY0 = oy + Sh;
  for (let j = 0; j < layerCount; j++) {
    const fromBottom = layerCount - 1 - j;
    const sheetOf = Math.min(NS - 1, Math.floor((fromBottom / Math.max(1, P.pages - 1)) * (NS - 1) + 0.5));
    const jog = j === 0 ? 0 : Math.round((hash1(fromBottom * 7.1 + P.seed) - 0.5) * 2 * (0.5 + 3.5 * sev(sheetOf)) * s);
    for (let r = 0; r < th; r++) {
      const y = pileY0 + j * th + r;
      if (y < 0 || y >= H) continue;
      for (let x = ox + jog; x < ox + Sw + jog; x++) {
        if (x < 0 || x >= W || vanished(x, y)) continue;
        put(x, y, LUT.paper, (r === th - 1 ? 0.84 : 0.935) + (hash2(x * 0.3, y) - 0.5) * 0.02);
      }
    }
  }

  // 4. the sheets: the landed one underneath, the arriving one on top
  const u0 = W * 0.8 + H * 0.6, phase = (f / LF) * 2;
  const drawSheet = (sep: Seps, i: number, top: number, swS: number, swK: number, shadow: boolean) => {
    const st = state(i);
    const cell = P.cell * s;
    const a45 = Math.PI / 4, a15 = Math.PI / 12;
    const c45 = Math.cos(a45) / cell, s45 = Math.sin(a45) / cell, c15 = Math.cos(a15) / cell, s15 = Math.sin(a15) / cell;
    const spot = (x: number, y: number, c: number, sn: number) => {
      const xr = x * c + y * sn, yr = -x * sn + y * c;
      return 0.5 - 0.25 * (Math.cos(2 * Math.PI * xr) + Math.cos(2 * Math.PI * yr));
    };
    const sample = (A: Float32Array, x: number, y: number) => {
      const xi = Math.round(x), yi = Math.round(y);
      return xi < 0 || yi < 0 || xi >= Sw || yi >= Sh ? 0 : A[yi * Sw + xi];
    };
    const ghostShift = Math.round(Sh * 0.37);
    const zone = (x: number) => Math.min(15, Math.max(0, Math.floor((x / Sw) * 16)));
    const silverAt = (x: number, y: number) => {
      const t = sample(sep.S, x - st.sx, y - st.sy);
      if (t <= 0) return false;
      const dens = st.keysS[zone(x)] * (1 - st.mottle * 0.6 * vn(x * 0.21 + i * 31, y * 0.21));
      const tt = dens > 1 ? t + (dens - 1) * 2 * t * (1 - t) : t * dens;
      return spot(x - st.sx, y - st.sy, c45, s45) * 0.8 + hash2(x + i, y) * 0.2 < tt;
    };
    const blackAt = (x: number, y: number) => {
      const v = y / Sh;
      const dx = st.kx + st.fan * (v - 0.5), dy = st.ky;
      let t = sample(sep.K, x - dx, y - dy);
      const g = sample(sep.K, x - dx, y - dy - ghostShift);
      t = t + st.ghost * g * (1 - t) * 0.6 - st.ghost * 0.5 * g * t; // ghost image + density loss behind it
      if (t <= 0.01) return false;
      const dens = st.keysK[zone(x)] * (1 - st.mottle * vn(x * 0.17 + i * 13, y * 0.09));
      const tt = dens > 1 ? t + (dens - 1) * 2 * t * (1 - t) : t * dens;
      return spot(x - dx, y - dy, c15, s15) * 0.88 + hash2(x * 1.3 + i, y * 0.7) * 0.12 < tt;
    };
    const ySlS = Math.floor(swS * (Sh + 2)), ySlK = Math.floor(swK * (Sh + 2));
    const nipS = swS > 0 && swS < 1, nipK = swK > 0 && swK < 1;
    for (let sy = 0; sy < Sh + th + (shadow ? 3 : 0); sy++) {
      const y = top + sy;
      if (y < 0 || y >= H) continue;
      for (let sx = 0; sx < Sw; sx++) {
        const x = ox + sx;
        if (x < 0 || x >= W || vanished(x, y)) continue;
        if (sy >= Sh) { // the sheet's own edge, then its hard shadow while it moves
          if (sy < Sh + th) put(x, y, LUT.paper, 0.86);
          else { const q = (y * W + x) * 4; d[q] *= 0.9; d[q + 1] *= 0.9; d[q + 2] *= 0.9; }
          continue;
        }
        let L = 0.962 + (vn(sx * 0.7 + i * 50, sy * 0.7) - 0.5) * 0.014 + (hash2(sx + i * 3, sy) - 0.5) * 0.01;
        if (sx === Sw - 1) L -= 0.05;
        // impression nips
        if ((nipS && (sy === ySlS || sy === ySlS - 1)) || (nipK && (sy === ySlK || sy === ySlK - 1))) { put(x, y, LUT.black, 0.42); continue; }
        let S = false, K = false;
        if (sy < ySlS) { S = silverAt(sx, sy); if (!S && st.slur > 0) for (let q = 1; q <= st.slur && !S; q++) S = silverAt(sx, sy - q) && hash2(sx, sy * 3 + q) < 0.7; }
        if (sy < ySlK) { K = blackAt(sx, sy); if (!K && st.slur > 0) for (let q = 1; q <= st.slur && !K; q++) K = blackAt(sx, sy - q) && hash2(sx * 2.1, sy + q * 5) < 0.3; }
        const uu = (x * 0.8 + y * 0.6) / u0 - phase;
        const dd = uu - Math.floor(uu) - 0.5;
        const narrow = Math.exp(-((dd / 0.05) ** 2)), broad = 0.5 + 0.5 * Math.sin(2 * Math.PI * uu);
        if (K) put(x, y, LUT.black, 0.19 + (S ? 0.03 + 0.05 * narrow * P.sheen : 0) + (hash2(sx, sy + 7) - 0.5) * 0.02);
        else if (S) {
          const flake = (hash2(sx * 1.7 + i, sy * 1.3) - 0.5) * 0.08;
          // metallic: a broad reflected gradient, a narrow travelling highlight, a dark band beside it, flake
          const dark = Math.exp(-(((dd + 0.11) / 0.07) ** 2));
          let Ls = 0.6 + 0.16 * broad * P.sheen + 0.3 * narrow * P.sheen - 0.12 * dark * P.sheen + flake;
          if (narrow > 0.25 && hash2(sx + 11, sy + 5) > 0.97) Ls = 0.98;
          put(x, y, LUT.silver, Ls);
        } else put(x, y, LUT.paper, L);
      }
    }
  };
  if (prev) drawSheet(prev, k - 1, oy, 1, 1, false);
  drawSheet(cur, k, oy + slideY, sweepS, sweepK, slideP < 1);

  out.g.putImageData(img, 0, 0);

  // 5. captions: neutral interface, not part of the print
  if (P.labels) {
    const g: Ctx = out.g;
    g.fillStyle = '#66645F';
    g.font = `500 ${Math.round(10 * s)}px ${FONT}`;
    const yTop = Math.round(oy - 18 * s), yBot = Math.round(H - 22 * s);
    g.textAlign = 'left';
    g.fillText('New Conditions  Vol 01  Human First', ox, yTop);
    const pc = PIECES[k];
    g.fillText(`${pc.n}  ${pc.title.join(' ')}`, ox, yBot);
    g.textAlign = 'right';
    g.fillText(sev(k) > 0.15 ? 'Make-ready' : 'OK sheet', ox + Sw, yTop);
    const count = f >= endStart ? P.pages : Math.min(P.pages, n + 1);
    g.fillText(`Silver + Black  ·  ${String(count).padStart(2, '0')} / ${P.pages}`, ox + Sw, yBot);
  }

  context.outputs.image.set(savePng(out.cv, `${WORK}/${context.nodeId}.png`) as ImageRef);
}

/* ---------------- separations ---------------- */

async function buildSeps(pc: Piece, Sw: number, Sh: number, P: Props): Promise<Seps> {
  const key = `${pc.n}-${Sw}x${Sh}-v${SEP_VERSION}`;
  const hit = sepCache.get(key);
  if (hit) return hit;
  const file = abs(`${WORK}/sep-${key}.png`);
  if (existsSync(file)) {
    const im = await C.loadImage(file);
    const { g } = canvas(Sw, Sh); g.drawImage(im, 0, 0);
    const px = g.getImageData(0, 0, Sw, Sh).data as Uint8ClampedArray;
    const S = new Float32Array(Sw * Sh), K = new Float32Array(Sw * Sh);
    for (let i = 0; i < Sw * Sh; i++) { S[i] = px[i * 4] / 255; K[i] = px[i * 4 + 1] / 255; }
    const r = { S, K }; sepCache.set(key, r); return r;
  }
  const s = Sw / 454;
  const FONT = C.GlobalFonts.has('NCD') ? 'NCD' : 'Helvetica';
  const S = canvas(Sw, Sh), K = canvas(Sw, Sh);
  for (const g of [S.g, K.g]) { g.fillStyle = '#000'; g.fillRect(0, 0, Sw, Sh); g.globalCompositeOperation = 'lighten'; }
  const gray = (t: number) => { const v = Math.round(clamp01(t) * 255); return `rgb(${v},${v},${v})`; };
  const plate = (p: 'S' | 'K') => (p === 'S' ? S.g : K.g);
  const other = (p: 'S' | 'K') => (p === 'S' ? 'K' : 'S');

  const sx0 = 0.06 * Sw, spW = 0.88 * Sw, spH = (spW * 25) / 36, sy0 = 0.075 * Sh, sy1 = sy0 + spH;
  const Lp = { x: sx0, y: sy0, w: spW / 2, h: spH }, Rp = { x: sx0 + spW / 2, y: sy0, w: spW / 2, h: spH };
  const m = Lp.w * 0.08;

  // left page: silver ground, hatched black title, standfirst
  if (pc.gS > 0) { S.g.fillStyle = gray(pc.gS); S.g.fillRect(Lp.x, Lp.y, Lp.w, Lp.h * 0.62); }
  const tSize = Math.round(Lp.w * (pc.title.some((t) => t.length > 8) ? 0.13 : 0.16));
  const tt = canvas(Sw, Sh);
  tt.g.fillStyle = '#fff'; tt.g.font = `500 ${tSize}px ${FONT}`; tt.g.textBaseline = 'alphabetic';
  pc.title.forEach((line, li) => tt.g.fillText(line, Lp.x + m, Lp.y + Lp.h * 0.2 + tSize * (0.8 + li * 0.92)));
  const stripes = canvas(Sw, Sh);
  stripes.g.fillStyle = '#fff';
  const hp = Math.max(3, Math.round(3 * s));
  for (let y = 0; y < Sh; y += hp) stripes.g.fillRect(0, y, Sw, hp - 1);
  tt.g.globalCompositeOperation = 'destination-in';
  tt.g.drawImage(stripes.cv, 0, 0);
  K.g.drawImage(tt.cv, 0, 0);
  K.g.fillStyle = '#fff';
  const small = Math.max(6, Math.round(6.5 * s));
  K.g.font = `500 ${small}px ${FONT}`;
  K.g.fillText(pc.n, Lp.x + m, Lp.y + m + small);
  K.g.textAlign = 'right'; K.g.fillText(pc.kind, Lp.x + Lp.w - m, Lp.y + m + small); K.g.textAlign = 'left';
  const words = pc.line.split(' ');
  let ln = '', ly = Lp.y + Lp.h * 0.2 + tSize * (0.8 + pc.title.length * 0.92) + small * 1.6;
  for (const w of words) {
    const tryLn = ln ? `${ln} ${w}` : w;
    if (K.g.measureText(tryLn).width > Lp.w - 2 * m) { K.g.fillText(ln, Lp.x + m, ly); ly += small * 1.3; ln = w; } else ln = tryLn;
  }
  if (ln) K.g.fillText(ln, Lp.x + m, ly);
  // folio rule at the foot of the left page
  K.g.fillRect(Lp.x + m, Lp.y + Lp.h - m, Lp.w * 0.25, Math.max(1, Math.round(s)));

  // right page: flat tint of the other plate, artwork in its plate (bleeds to the page edge)
  if (pc.under > 0) { const g = plate(other(pc.artPlate)); g.fillStyle = gray(pc.under); g.fillRect(Rp.x, Rp.y, Rp.w, Rp.h); }
  const ag = plate(pc.artPlate);
  ag.save(); ag.beginPath(); ag.rect(Rp.x, Rp.y, Rp.w, Rp.h); ag.clip();
  ag.strokeStyle = '#fff'; ag.fillStyle = '#fff'; ag.lineCap = 'butt';
  const cx = Rp.x + Rp.w / 2, cy = Rp.y + Rp.h / 2;
  if (pc.art === 'scan' && pc.scan && existsSync(`${P.scanDir}/${pc.scan}`)) {
    const im = await C.loadImage(`${P.scanDir}/${pc.scan}`);
    const tw = Math.round(Rp.w), th2 = Math.round(Rp.h);
    const tc = canvas(tw, th2);
    const sc = Math.max(tw / im.width, th2 / im.height) * (pc.n === '04' ? 0.92 : 1.0);
    tc.g.fillStyle = '#fff'; tc.g.fillRect(0, 0, tw, th2);
    tc.g.drawImage(im, (tw - im.width * sc) / 2, (th2 - im.height * sc) / 2, im.width * sc, im.height * sc);
    const id = tc.g.getImageData(0, 0, tw, th2); const p = id.data as Uint8ClampedArray;
    for (let i = 0; i < tw * th2; i++) {
      const lum = 0.3 * p[i * 4] + 0.59 * p[i * 4 + 1] + 0.11 * p[i * 4 + 2];
      const on = lum < 150;
      p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = on ? 255 : 0; p[i * 4 + 3] = on ? 255 : 0;
    }
    tc.g.putImageData(id, 0, 0);
    ag.drawImage(tc.cv, Rp.x, Rp.y);
  } else if (pc.art === 'rings') {
    ag.lineWidth = 2.2 * s;
    for (let r = 4 * s; r < Rp.h; r += 6 * s) {
      ag.beginPath();
      for (let a = 0; a <= 64; a++) {
        const t = (a / 64) * Math.PI * 2, w = 1 + 0.06 * Math.sin(t * 3 + r * 0.05) + 0.04 * Math.sin(t * 5 - r * 0.03);
        const px = cx + Math.cos(t) * r * w * 0.82, py = cy + Math.sin(t) * r * w;
        if (a === 0) ag.moveTo(px, py); else ag.lineTo(px, py);
      }
      ag.stroke();
    }
  } else if (pc.art === 'rays') {
    const hy = Rp.y + Rp.h * 0.5;
    S.g.fillStyle = gray(1); S.g.fillRect(Rp.x, hy, Rp.w, Rp.h * 0.5);
    ag.lineWidth = 2.4 * s;
    for (let a = 0; a < 11; a++) {
      const t = Math.PI * (0.08 + (0.84 * a) / 10);
      ag.beginPath(); ag.moveTo(cx - Math.cos(t) * Rp.w * 0.12, hy - Math.sin(t) * Rp.w * 0.12); ag.lineTo(cx - Math.cos(t) * Rp.w, hy - Math.sin(t) * Rp.w); ag.stroke();
    }
    for (let y = hy + 6 * s; y < Rp.y + Rp.h; y += 9 * s) { ag.beginPath(); ag.moveTo(Rp.x, y); ag.lineTo(Rp.x + Rp.w, y); ag.stroke(); }
  } else if (pc.art === 'bars') {
    const bt = 3 * s;
    for (let y = Rp.y + 10 * s, row = 0; y < Rp.y + Rp.h; y += 9 * s, row++) {
      let x = Rp.x - 10 * s;
      while (x < Rp.x + Rp.w) {
        const len = (20 + 90 * hash1(row * 9.1 + x * 0.37)) * s, gap = (12 + 60 * hash1(row * 3.3 + x * 0.11)) * s;
        if (hash1(row * 1.7 + x) > 0.35) ag.fillRect(x, y, len, bt);
        x += len + gap;
      }
    }
    K.g.fillStyle = '#fff'; K.g.beginPath(); K.g.arc(Rp.x + Rp.w * 0.62, Rp.y + Rp.h * 0.6, Rp.w * 0.08, 0, Math.PI * 2); K.g.fill();
  } else if (pc.art === 'waves') {
    ag.lineWidth = 2.3 * s;
    for (let y = Rp.y + 4 * s, row = 0; y < Rp.y + Rp.h + 10 * s; y += 7 * s, row++) {
      ag.beginPath();
      for (let x = Rp.x; x <= Rp.x + Rp.w; x += 2) {
        const amp = 4 * s * (0.6 + 0.4 * Math.sin(row * 0.4));
        const yy = y + amp * Math.sin((x - Rp.x) * 0.035 / s + row * 0.35) + 2 * s * Math.sin((x - Rp.x) * 0.011 / s - row * 0.2);
        if (x === Rp.x) ag.moveTo(x, yy); else ag.lineTo(x, yy);
      }
      ag.stroke();
    }
  }
  ag.restore();

  // press furniture: tint ladders (10–100% silver, 10–100% black, overprint), crop and register marks
  const barY = sy1 + 0.035 * Sh, barH = 0.04 * Sh, pw = spW / 21;
  for (let j = 0; j < 10; j++) {
    S.g.fillStyle = gray((j + 1) / 10); S.g.fillRect(sx0 + j * pw, barY, pw - 1, barH);
    K.g.fillStyle = gray((j + 1) / 10); K.g.fillRect(sx0 + (10 + j) * pw, barY, pw - 1, barH);
  }
  S.g.fillStyle = gray(1); K.g.fillStyle = gray(1);
  S.g.fillRect(sx0 + 20 * pw, barY, pw, barH); K.g.fillRect(sx0 + 20 * pw + pw * 0.25, barY + barH * 0.25, pw * 0.5, barH * 0.5);
  const lw = Math.max(1, Math.round(s));
  for (const g of [S.g, K.g]) {
    g.strokeStyle = '#fff'; g.lineWidth = lw;
    const cross = (x: number, y: number) => {
      const r = 5 * s;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(x - r * 1.8, y); g.lineTo(x + r * 1.8, y); g.moveTo(x, y - r * 1.8); g.lineTo(x, y + r * 1.8); g.stroke();
    };
    cross(Sw * 0.03, sy0 + spH / 2); cross(Sw * 0.97, sy0 + spH / 2); cross(Sw / 2, sy0 * 0.45);
    const L = 8 * s, o = 3 * s;
    for (const [x, y, dx, dy] of [[sx0, sy0, -1, -1], [sx0 + spW, sy0, 1, -1], [sx0, sy1, -1, 1], [sx0 + spW, sy1, 1, 1]] as const) {
      g.beginPath(); g.moveTo(x + dx * o, y); g.lineTo(x + dx * (o + L), y); g.moveTo(x, y + dy * o); g.lineTo(x, y + dy * (o + L)); g.stroke();
    }
  }

  const sd = S.g.getImageData(0, 0, Sw, Sh).data as Uint8ClampedArray, kd = K.g.getImageData(0, 0, Sw, Sh).data as Uint8ClampedArray;
  const Sa = new Float32Array(Sw * Sh), Ka = new Float32Array(Sw * Sh);
  const cache = canvas(Sw, Sh); const ci = cache.g.createImageData(Sw, Sh); const cp = ci.data as Uint8ClampedArray;
  for (let i = 0; i < Sw * Sh; i++) {
    Sa[i] = sd[i * 4] / 255; Ka[i] = kd[i * 4] / 255;
    cp[i * 4] = sd[i * 4]; cp[i * 4 + 1] = kd[i * 4]; cp[i * 4 + 2] = 0; cp[i * 4 + 3] = 255;
  }
  cache.g.putImageData(ci, 0, 0);
  savePng(cache.cv, `${WORK}/sep-${key}.png`);
  const r = { S: Sa, K: Ka }; sepCache.set(key, r); return r;
}
