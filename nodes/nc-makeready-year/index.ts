// nc-makeready-year — New Conditions Vol 1, motion direction 3 (Make-ready), retargeted 6 Nov to the
// hero visual: a year of research pressed into the book. Layer-stack framing, told as a press run.
//
// One sheet per week from Dec 2025 lands on a delivery pile, seen from above. Each week's sheet is a
// make-ready sheet: that week's research files (scan fragments, text columns, boards, words, tint
// ladders) overprinted on it at random, turned and out of register, as printers reuse waste sheets
// run after run. Density follows the weekly count. Over the year the impressions start to land where
// the book's spreads will be, and register pulls in, until the 8 spreads come off clean as OK sheets,
// then the cover (Human First) is printed live: silver down, then black. The pile's front face keeps
// every week as one hairline, stained wherever ink ran off that sheet. Then the pile dithers away.
//
// Real data: reads <dataDir>/nc-timeline.json (weekly counts) and nc-topics.json (words) when they
// exist; until then the counts are placeholders shaped to ~1,000 files over the year.
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { existsSync, readFileSync } from 'node:fs';
import { C, abs, canvas, clamp01, hash1, hash2, savePng, smoothstep, vn, type Ctx } from '../../lib/plotter-kit';
import { BAYER8, LUT, MR_WORK as WORK, PIECES, sepCache, type Seps } from '../../lib/nc-makeready';
import { MONTHS, PLACEHOLDER_WORDS, SCANS, YEAR_VERSION, buildSpreadSeps, inkScan, sepCanvases } from '../../lib/nc-spread';

export const definition = {
  apiVersion: 1,
  label: 'NC Make-ready: the year',
  description: 'Renders one frame of the New Conditions year-as-press-run loop: one make-ready sheet per week of research lands on a pile, then the eight spreads and the cover print clean.',
  category: 'project',
  tags: ['nc', 'makeready', 'year', 'print'],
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
    loopFrames: { type: 'int', default: 240, label: 'Loop length (frames)', description: 'Loop length in frames (minimum 120).' },
    severity: { type: 'float', default: 1, label: 'Make-ready severity', description: 'Multiplier on make-ready faults (register drift, uneven ink, pile jog); 0 prints clean.' },
    cell: { type: 'float', default: 4.2, label: 'Screen cell (px at 540 wide)', description: 'Halftone screen cell size in px at 540 wide.' },
    sheen: { type: 'float', default: 1, label: 'Silver sheen', description: 'Strength of the travelling silver highlight; 0 is matte.' },
    labels: { type: 'bool', default: true, label: 'Captions', description: 'Draw the date, sheet and count captions.' },
    seed: { type: 'int', default: 7, label: 'Seed', description: 'Random seed for weekly sheet layouts, register drift and ink keys.' },
    dataDir: { type: 'string', default: '/Users/marcus/Documents/Substrate/Work/Projects/New Conditions/data', label: 'Year dataset folder', description: 'Folder with nc-timeline.json and nc-topics.json; missing files use placeholder weekly counts.' },
    scanDir: { type: 'string', default: '/Users/marcus/Documents/Substrate/Work/Projects/New Conditions/_attachments', label: 'Folder with the plot-*.jpg scans', description: 'Folder holding the plotter scans used as spread art and research fragments.' },
    font: { type: 'string', default: 'renders/plotter-social/_assets/display.otf', label: 'Display font', description: 'Display font file, relative to the project; falls back to Helvetica if missing.' },
  },
} as const satisfies NodeDefinition;

type Props = NodeExecutionContext<typeof definition>['props'];
interface Week { date: Date; count: number }
interface Sheet { kind: 'week' | 'spread' | 'cover'; i: number; start: number; dur: number; slide: number; sev: number }

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const W = P.width, H = P.height, s = W / 540;
  const LF = Math.max(120, P.loopFrames);
  const f = ((Math.round(P.frame) % LF) + LF) % LF;

  const fontPath = abs(P.font);
  if (existsSync(fontPath) && !C.GlobalFonts.has('NCD')) C.GlobalFonts.registerFromPath(fontPath, 'NCD');
  const FONT = C.GlobalFonts.has('NCD') ? 'NCD' : 'Helvetica';

  // the year
  const { weeks, words, real } = loadYear(P.dataDir);
  const NW = weeks.length;

  // geometry: the pile's top face is fixed; the table steps down as sheets land
  const Sw = Math.round(W * 0.84), Sh = Math.round(Sw * 0.82);
  const ox = Math.round((W - Sw) / 2), oy = Math.round(H * 0.1);
  const th = Math.max(1, Math.round(2 * s));

  // timeline: weeks fly in fast, the spreads slower, the cover is printed live, then the pile goes
  const sheets: Sheet[] = [];
  let t = 0;
  const wkBudget = Math.round(LF * 0.63);
  const wkDur = Math.max(2, Math.floor((wkBudget - 10) / Math.max(1, NW - 1)));
  for (let w = 0; w < NW; w++) {
    const p = NW > 1 ? w / (NW - 1) : 1, c = smoothstep(0.38, 1, p);
    const dur = w === 0 ? 10 : wkDur;
    sheets.push({ kind: 'week', i: w, start: t, dur, slide: w === 0 ? 4 : Math.min(2, dur - 1), sev: 0.2 + 0.8 * (1 - c) });
    t += dur;
  }
  const spSev = [0.32, 0.22, 0.15, 0.1, 0.06, 0.03, 0.01, 0];
  const spDur = Math.max(4, Math.round(LF * 0.025));
  for (let i = 0; i < PIECES.length; i++) { sheets.push({ kind: 'spread', i, start: t, dur: spDur, slide: 3, sev: spSev[i] }); t += spDur; }
  const coverDur = Math.round(LF * 0.11);
  sheets.push({ kind: 'cover', i: 0, start: t, dur: coverDur, slide: 3, sev: 0 });
  t += coverDur;
  const endStart = t;
  let k = 0;
  while (k < sheets.length - 1 && f >= sheets[k + 1].start) k++;
  const sh = sheets[k];
  const local = f - sh.start;
  const slideP = clamp01(local / sh.slide);
  const riseFrames = 4;
  const gone = f >= endStart ? clamp01((f - endStart + 1) / Math.max(1, LF - endStart - riseFrames)) : 0;
  const rise = clamp01((f - (LF - riseFrames) + 1) / riseFrames);
  const step = Math.max(2, Math.round(4 * s));
  const easeOut = (x: number) => 1 - (1 - x) ** 3;
  const slideY = Math.round((-(oy + Sh + th + 4) * (1 - easeOut(slideP))) / step) * step;
  // the cover is printed on the pile: silver sweep, then black
  let sweepS = 1, sweepK = 1;
  if (sh.kind === 'cover') {
    const a0 = sh.slide + 1, len = Math.max(3, Math.round((sh.dur - a0) * 0.36));
    sweepS = local < a0 ? 0 : clamp01((local - a0) / len);
    sweepK = local < a0 + len ? 0 : clamp01((local - a0 - len) / len);
  }
  const landed = slideP >= 1;
  const layerCount = k + (landed ? 1 : 0);
  const tableDrop = Math.round(layerCount * th * (1 - rise));

  // separations
  const spreadSeps = async (i: number) => buildSpreadSeps(PIECES[i], Sw, Sh, P.scanDir);
  const sepOf = async (x: Sheet): Promise<Seps> => {
    if (x.kind === 'spread') return spreadSeps(x.i);
    if (x.kind === 'cover') return buildCover(Sw, Sh, FONT);
    return buildWeek(x.i, NW, weeks[x.i].count, words, Sw, Sh, P, spreadSeps, FONT);
  };
  const cur = await sepOf(sh);
  const prev = k > 0 && !landed ? await sepOf(sheets[k - 1]) : null;

  // pile edges: which ink ran off each landed sheet's front edge
  const edges: Uint8Array[] = [];
  for (let j = 0; j < layerCount; j++) edges.push(edgeOf(sheets[j], await sepOf(sheets[j]), Sw, Sh));

  const out = canvas(W, H);
  const img = out.g.createImageData(W, H);
  const d = img.data as Uint8ClampedArray;
  const put = (x: number, y: number, T: Uint8Array, L: number) => {
    const li = Math.max(0, Math.min(511, Math.round(L * 511))) * 3, q = (y * W + x) * 4;
    d[q] = T[li]; d[q + 1] = T[li + 1]; d[q + 2] = T[li + 2]; d[q + 3] = 255;
  };
  const vanished = (x: number, y: number) => gone > 0 && BAYER8[((y >> 1) & 7) * 8 + ((x >> 1) & 7)] < gone;

  // 1. ground and the pile's hard shadow
  const shX0 = ox + Sw, shX1 = ox + Sw + Math.round(8 * s), shY0 = oy + Math.round(8 * s), shY1 = oy + Sh + tableDrop + Math.round(18 * s);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const inShadow = x >= shX0 && x < shX1 && y >= shY0 && y < shY1 && !vanished(x, y);
    put(x, y, LUT.bg, (inShadow ? 0.855 : 0.915) + (hash2(x, y) - 0.5) * 0.006);
  }

  // 2. pile table
  const bm = Math.round(6 * s), bh = Math.round(8 * s);
  const bY1 = oy + Sh + tableDrop;
  for (let y = Math.max(0, bY1); y < Math.min(H, bY1 + bh); y++) for (let x = ox - bm; x < ox + Sw + bm; x++) {
    if (x < 0 || x >= W) continue;
    put(x, y, LUT.board, y - bY1 < Math.max(1, Math.round(2 * s)) ? 0.58 : 0.42);
  }

  // 3. pile front face: one hairline per landed sheet, newest at the top; week sheets jogged out
  const pileY0 = oy + Sh;
  for (let j = 0; j < layerCount; j++) {
    const si = layerCount - 1 - j, sht = sheets[si], edge = edges[si];
    const jog = j === 0 ? 0 : Math.round((hash1(si * 7.1 + P.seed) - 0.5) * 2 * (0.4 + 3.6 * sht.sev * P.severity) * s);
    for (let r = 0; r < th; r++) {
      const y = pileY0 + j * th + r;
      if (y < 0 || y >= H) continue;
      for (let x = ox + jog; x < ox + Sw + jog; x++) {
        if (x < 0 || x >= W || vanished(x, y)) continue;
        const e = edge[x - ox - jog];
        if (r === th - 1) put(x, y, LUT.paper, 0.82 + (hash2(x * 0.3, y) - 0.5) * 0.02);
        else if (e === 2) put(x, y, LUT.black, 0.24 + hash2(x, y) * 0.05);
        else if (e === 1) put(x, y, LUT.silver, 0.6 + hash2(x, y * 3) * 0.2);
        else put(x, y, LUT.paper, 0.935 + (hash2(x * 0.3, y) - 0.5) * 0.02);
      }
    }
  }

  // 4. sheets
  const u0 = W * 0.8 + H * 0.6, phase = (f / LF) * 2;
  const drawSheet = (sep: Seps, sht: Sheet, idx: number, top: number, swS: number, swK: number, shadow: boolean) => {
    const e = clamp01(sht.sev * P.severity), a = hash1(idx * 17.3 + P.seed) * Math.PI * 2;
    const keysK: number[] = [], keysS: number[] = [];
    for (let z = 0; z < 16; z++) {
      keysK.push(Math.min(1.3, Math.max(0.3, 1 + e * 0.7 * (hash1(z * 13.1 + idx * 7.7 + P.seed) - 0.5) * 2)));
      keysS.push(Math.min(1.2, Math.max(0.45, 1 + e * 0.45 * (hash1(z * 5.3 + idx * 3.1 + P.seed * 2) - 0.5) * 2)));
    }
    const kx = e * 8 * s * Math.cos(a), ky = e * 5 * s * Math.sin(a), fan = e * 4 * s;
    const sxo = e * 2 * s * Math.cos(a + 2), syo = e * 1.5 * s * Math.sin(a + 2);
    const ghost = 0.03 + e * 0.2, slur = Math.round(e * 2 * s), mottle = 0.06 + e * 0.28;
    const cell = P.cell * s;
    const c45 = Math.cos(Math.PI / 4) / cell, s45 = Math.sin(Math.PI / 4) / cell, c15 = Math.cos(Math.PI / 12) / cell, s15 = Math.sin(Math.PI / 12) / cell;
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
      const tt0 = sample(sep.S, x - sxo, y - syo);
      if (tt0 <= 0.01) return false;
      const dens = keysS[zone(x)] * (1 - mottle * 0.6 * vn(x * 0.21 + idx * 31, y * 0.21));
      const tt = dens > 1 ? tt0 + (dens - 1) * 2 * tt0 * (1 - tt0) : tt0 * dens;
      return spot(x - sxo, y - syo, c45, s45) * 0.8 + hash2(x + idx, y) * 0.2 < tt;
    };
    const blackAt = (x: number, y: number) => {
      const dx = kx + fan * (y / Sh - 0.5), dy = ky;
      let tt0 = sample(sep.K, x - dx, y - dy);
      const g = sample(sep.K, x - dx, y - dy - ghostShift);
      tt0 = tt0 + ghost * g * (1 - tt0) * 0.6 - ghost * 0.5 * g * tt0;
      if (tt0 <= 0.01) return false;
      const dens = keysK[zone(x)] * (1 - mottle * vn(x * 0.17 + idx * 13, y * 0.09));
      const tt = dens > 1 ? tt0 + (dens - 1) * 2 * tt0 * (1 - tt0) : tt0 * dens;
      return spot(x - dx, y - dy, c15, s15) * 0.88 + hash2(x * 1.3 + idx, y * 0.7) * 0.12 < tt;
    };
    const ySlS = Math.floor(swS * (Sh + 2)), ySlK = Math.floor(swK * (Sh + 2));
    const nipS = swS > 0 && swS < 1, nipK = swK > 0 && swK < 1;
    for (let sy = 0; sy < Sh + th + (shadow ? 3 : 0); sy++) {
      const y = top + sy;
      if (y < 0 || y >= H) continue;
      for (let sx = 0; sx < Sw; sx++) {
        const x = ox + sx;
        if (x < 0 || x >= W || vanished(x, y)) continue;
        if (sy >= Sh) {
          if (sy < Sh + th) put(x, y, LUT.paper, 0.86);
          else { const q = (y * W + x) * 4; d[q] *= 0.9; d[q + 1] *= 0.9; d[q + 2] *= 0.9; }
          continue;
        }
        let L = 0.962 + (vn(sx * 0.7 + idx * 50, sy * 0.7) - 0.5) * 0.014 + (hash2(sx + idx * 3, sy) - 0.5) * 0.01;
        if (sx === Sw - 1) L -= 0.05;
        if ((nipS && (sy === ySlS || sy === ySlS - 1)) || (nipK && (sy === ySlK || sy === ySlK - 1))) { put(x, y, LUT.black, 0.42); continue; }
        let S = false, K = false;
        if (sy < ySlS) { S = silverAt(sx, sy); if (!S && slur > 0) for (let q = 1; q <= slur && !S; q++) S = silverAt(sx, sy - q) && hash2(sx, sy * 3 + q) < 0.7; }
        if (sy < ySlK) { K = blackAt(sx, sy); if (!K && slur > 0) for (let q = 1; q <= slur && !K; q++) K = blackAt(sx, sy - q) && hash2(sx * 2.1, sy + q * 5) < 0.3; }
        const uu = (x * 0.8 + y * 0.6) / u0 - phase;
        const dd = uu - Math.floor(uu) - 0.5;
        const narrow = Math.exp(-((dd / 0.05) ** 2)), broad = 0.5 + 0.5 * Math.sin(2 * Math.PI * uu);
        if (K) put(x, y, LUT.black, 0.19 + (S ? 0.03 + 0.05 * narrow * P.sheen : 0) + (hash2(sx, sy + 7) - 0.5) * 0.02);
        else if (S) {
          const flake = (hash2(sx * 1.7 + idx, sy * 1.3) - 0.5) * 0.08;
          const dark = Math.exp(-(((dd + 0.11) / 0.07) ** 2));
          let Ls = 0.6 + 0.16 * broad * P.sheen + 0.3 * narrow * P.sheen - 0.12 * dark * P.sheen + flake;
          if (narrow > 0.25 && hash2(sx + 11, sy + 5) > 0.97) Ls = 0.98;
          put(x, y, LUT.silver, Ls);
        } else put(x, y, LUT.paper, L);
      }
    }
  };
  if (prev) drawSheet(prev, sheets[k - 1], k - 1, oy, 1, 1, false);
  drawSheet(cur, sh, k, oy + slideY, sweepS, sweepK, !landed);

  out.g.putImageData(img, 0, 0);

  // 5. captions: neutral interface, not part of the print
  if (P.labels && gone < 0.5) {
    const g: Ctx = out.g;
    g.fillStyle = '#66645F';
    g.font = `500 ${Math.round(10 * s)}px ${FONT}`;
    const yTop = Math.round(oy - 16 * s), yBot = Math.round(H - 22 * s);
    let filesSoFar = 0;
    for (let w = 0; w < Math.min(NW, sh.kind === 'week' ? sh.i + (landed ? 1 : 0) : NW); w++) filesSoFar += weeks[w].count;
    const wk = weeks[Math.min(NW - 1, sh.kind === 'week' ? sh.i : NW - 1)];
    const tl = sh.kind === 'week' ? `${MONTHS[wk.date.getUTCMonth()]} ${wk.date.getUTCFullYear()}` : 'New Conditions  Vol 01';
    const tr = sh.kind === 'week' ? 'Make-ready' : sh.kind === 'spread' ? (sh.sev > 0.12 ? 'Make-ready' : 'OK sheet') : 'Cover';
    const bl = sh.kind === 'week' ? `Week ${String(sh.i + 1).padStart(2, '0')}  ·  ${wk.count} file${wk.count === 1 ? '' : 's'}` : sh.kind === 'spread' ? `${PIECES[sh.i].n}  ${PIECES[sh.i].title.join(' ')}` : 'Human First';
    const br = `${filesSoFar.toLocaleString('en-GB')} research files${real ? '' : '*'}`;
    g.textAlign = 'left'; g.fillText(tl, ox, yTop); g.fillText(bl, ox, yBot);
    g.textAlign = 'right'; g.fillText(tr, ox + Sw, yTop); g.fillText(br, ox + Sw, yBot);
  }

  context.outputs.image.set(savePng(out.cv, `${WORK}/${context.nodeId}.png`) as ImageRef);
}

/* ---------------- the year ---------------- */

function loadYear(dir: string): { weeks: Week[]; words: string[]; real: boolean } {
  let words = PLACEHOLDER_WORDS;
  try {
    const tp = `${dir}/nc-topics.json`;
    if (existsSync(tp)) {
      const j = JSON.parse(readFileSync(tp, 'utf8'));
      const arr: any[] = Array.isArray(j) ? j : j.topics ?? j.nodes ?? [];
      const ws = arr.map((x) => (typeof x === 'string' ? x : x.label ?? x.name ?? x.title ?? x.id)).filter((x) => typeof x === 'string' && x.length > 1 && x.length < 22);
      if (ws.length >= 6) words = ws;
    }
  } catch { /* placeholders */ }
  try {
    const tp = `${dir}/nc-timeline.json`;
    if (existsSync(tp)) {
      const j = JSON.parse(readFileSync(tp, 'utf8'));
      const arr: any[] = Array.isArray(j) ? j : j.weeks ?? j.timeline ?? j.weekly ?? [];
      const weeks = arr.map((e) => {
        const c = e.count ?? e.n ?? e.total ?? (Array.isArray(e.items) ? e.items.length : undefined);
        const dt = new Date(e.week ?? e.date ?? e.start ?? e.weekStart);
        return { date: dt, count: Number(c) };
      }).filter((e) => Number.isFinite(e.count) && !Number.isNaN(e.date.getTime()));
      if (weeks.length >= 10) return { weeks, words, real: true };
    }
  } catch { /* placeholders */ }
  // placeholder: one file in the week Claude Code lands, a fast ramp, bursts around talks, a summer
  // dip, the autumn writing push; scaled to ~1,000 files
  const NW = 48, raw: number[] = [];
  for (let w = 0; w < NW; w++) {
    if (w === 0) { raw.push(0); continue; }
    const burst = [10, 19, 27].reduce((a, b) => a + 16 * Math.exp(-(((w - b) / 1.2) ** 2)), 0);
    const v = smoothstep(0, 5, w) * (14 + burst + 14 * smoothstep(36, 42, w) - 10 * smoothstep(45, 48, w) - 10 * Math.exp(-(((w - 34) / 3) ** 2)) + (hash1(w * 3.7) - 0.5) * 8);
    raw.push(Math.max(1, v));
  }
  const sum = raw.reduce((a, b) => a + b, 0), k = 999 / sum;
  const weeks = raw.map((v, w) => ({ date: new Date(Date.UTC(2025, 11, 1 + w * 7)), count: w === 0 ? 1 : Math.max(1, Math.round(v * k)) }));
  return { weeks, words, real: false };
}

/* ---------------- sheets ---------------- */

function fromCanvases(Sc: any, Kc: any, Sw: number, Sh: number): Seps {
  const sd = Sc.getContext('2d').getImageData(0, 0, Sw, Sh).data as Uint8ClampedArray, kd = Kc.getContext('2d').getImageData(0, 0, Sw, Sh).data as Uint8ClampedArray;
  const S = new Float32Array(Sw * Sh), K = new Float32Array(Sw * Sh);
  for (let i = 0; i < Sw * Sh; i++) { S[i] = sd[i * 4] / 255; K[i] = kd[i * 4] / 255; }
  return { S, K };
}

async function loadCached(key: string, Sw: number, Sh: number): Promise<Seps | null> {
  const hit = sepCache.get(key); if (hit) return hit;
  const file = abs(`${WORK}/sep-${key}.png`);
  if (!existsSync(file)) return null;
  const im = await C.loadImage(file);
  const { g } = canvas(Sw, Sh); g.drawImage(im, 0, 0);
  const px = g.getImageData(0, 0, Sw, Sh).data as Uint8ClampedArray;
  const S = new Float32Array(Sw * Sh), K = new Float32Array(Sw * Sh);
  for (let i = 0; i < Sw * Sh; i++) { S[i] = px[i * 4] / 255; K[i] = px[i * 4 + 1] / 255; }
  const r = { S, K }; sepCache.set(key, r); return r;
}

function storeCached(key: string, r: Seps, Sw: number, Sh: number) {
  const cache = canvas(Sw, Sh); const ci = cache.g.createImageData(Sw, Sh); const cp = ci.data as Uint8ClampedArray;
  for (let i = 0; i < Sw * Sh; i++) { cp[i * 4] = Math.round(r.S[i] * 255); cp[i * 4 + 1] = Math.round(r.K[i] * 255); cp[i * 4 + 2] = 0; cp[i * 4 + 3] = 255; }
  cache.g.putImageData(ci, 0, 0);
  savePng(cache.cv, `${WORK}/sep-${key}.png`);
  sepCache.set(key, r);
}

/** Which ink ran off the front edge of a sheet: 0 paper, 1 silver, 2 black, per column. */
function edgeOf(sht: Sheet, sep: Seps, Sw: number, Sh: number) {
  const key = `edge-${sht.kind}-${sht.i}-${Sw}`;
  const hit = sepCache.get(key) as unknown as Uint8Array | undefined;
  if (hit) return hit;
  const e = new Uint8Array(Sw), rows = Math.max(4, Math.round(Sh * 0.03));
  for (let x = 0; x < Sw; x++) {
    let S = 0, K = 0;
    for (let y = Sh - rows; y < Sh; y++) { S += sep.S[y * Sw + x]; K += sep.K[y * Sw + x]; }
    S /= rows; K /= rows;
    e[x] = K > 0.3 ? 2 : S > 0.3 ? 1 : 0;
  }
  sepCache.set(key, e as unknown as Seps);
  return e;
}

/** One week's make-ready sheet: that week's files overprinted, converging on the book over the year. */
async function buildWeek(w: number, NW: number, count: number, words: string[], Sw: number, Sh: number, P: Props, spreadSeps: (i: number) => Promise<Seps>, FONT: string): Promise<Seps> {
  const key = `wk${YEAR_VERSION}-${w}of${NW}-${count}-${P.seed}-${Sw}x${Sh}`;
  const hit = await loadCached(key, Sw, Sh); if (hit) return hit;
  const s = Sw / 454;
  const rng = (i: number, salt: number) => hash1(w * 131.7 + i * 17.13 + salt * 3.71 + P.seed * 0.917);
  const S = canvas(Sw, Sh), K = canvas(Sw, Sh);
  for (const g of [S.g, K.g]) { g.fillStyle = '#000'; g.fillRect(0, 0, Sw, Sh); g.globalCompositeOperation = 'lighter'; }
  const p = NW > 1 ? w / (NW - 1) : 1, c = smoothstep(0.38, 1, p);

  if (w === 0) {
    // the week it starts: one line on an empty sheet
    K.g.fillStyle = '#fff'; K.g.font = `500 ${Math.round(9 * s)}px ${FONT}`;
    K.g.fillText(words.includes('Claude Code') ? 'Claude Code' : words[0], Sw * 0.18, Sh * 0.42);
    K.g.fillRect(Sw * 0.18, Sh * 0.42 + 5 * s, Sw * 0.09, Math.max(1, Math.round(s)));
    const r = fromCanvases(S.cv, K.cv, Sw, Sh); storeCached(key, r, Sw, Sh); return r;
  }

  const spreadCv: Record<number, { S: any; K: any }> = {};
  const n = Math.min(count, 64);
  const shrink = Math.min(1.15, Math.max(0.42, 2.6 / Math.sqrt(n + 1)));
  for (let i = 0; i < n; i++) {
    const aligned = rng(i, 1) < c * 0.92;
    if (aligned) {
      // a piece of a spread, landing nearer its place each week
      const a = Math.floor(rng(i, 4) * PIECES.length);
      spreadCv[a] ??= sepCanvases(await spreadSeps(a), Sw, Sh);
      const src = spreadCv[a];
      const cw = Sw * (0.18 + 0.42 * rng(i, 5)), ch = Sh * (0.18 + 0.42 * rng(i, 6));
      const cx = rng(i, 7) * (Sw - cw), cy = rng(i, 8) * (Sh - ch);
      const off = (1 - c) * Sw * 0.3, dx = (rng(i, 9) - 0.5) * 2 * off, dy = (rng(i, 10) - 0.5) * 2 * off;
      const alpha = 0.45 + 0.55 * c;
      for (const [g, cv] of [[S.g, src.S], [K.g, src.K]] as const) {
        g.globalAlpha = alpha; g.drawImage(cv, cx, cy, cw, ch, cx + dx, cy + dy, cw, ch); g.globalAlpha = 1;
      }
      continue;
    }
    const g = rng(i, 2) < 0.55 ? K.g : S.g;
    const tw = Math.max(12, Math.round(Sw * (0.14 + 0.36 * rng(i, 11)) * shrink));
    const thh = Math.max(12, Math.round(tw * (0.45 + 0.9 * rng(i, 15))));
    const tile = await makeTile(rng, i, tw, thh, s, words, P.scanDir, FONT);
    const rot = rng(i, 12) < 0.5 * (1 - c) + 0.1 ? Math.floor(rng(i, 13) * 4) * (Math.PI / 2) : 0;
    const x = (rng(i, 14) * 1.15 - 0.075) * Sw, y = (rng(i, 16) * 1.15 - 0.075) * Sh;
    g.save(); g.globalAlpha = 0.35 + 0.65 * rng(i, 3);
    g.translate(Math.round(x), Math.round(y)); g.rotate(rot); g.drawImage(tile, -tw / 2, -thh / 2);
    g.restore();
  }
  const r = fromCanvases(S.cv, K.cv, Sw, Sh); storeCached(key, r, Sw, Sh); return r;
}

/** A research file as an impression: white ink on transparent. */
async function makeTile(rng: (i: number, salt: number) => number, i: number, w: number, h: number, s: number, words: string[], scanDir: string, FONT: string) {
  const { cv, g } = canvas(w, h);
  g.fillStyle = '#fff'; g.strokeStyle = '#fff';
  const kind = rng(i, 20);
  const gray = (t: number) => { const v = Math.round(clamp01(t) * 255); return `rgb(${v},${v},${v})`; };
  if (kind < 0.26) {
    // a fragment of a plot scan
    const im = await inkScan(`${scanDir}/${SCANS[Math.floor(rng(i, 21) * SCANS.length)]}`, 700);
    if (im) {
      const sc = 0.5 + rng(i, 22) * 1.2, cw = Math.min(im.width, w / sc), ch = Math.min(im.height, h / sc);
      const cx = rng(i, 23) * (im.width - cw), cy = rng(i, 24) * (im.height - ch);
      g.drawImage(im, cx, cy, cw, ch, 0, 0, w, h);
      return cv;
    }
  }
  if (kind < 0.56) {
    // a text column: greeked lines, now and then a word
    const lh = Math.max(4, Math.round((4 + 3 * rng(i, 25)) * s)), bt = Math.max(1, Math.round(lh * 0.45));
    const cols = w > 90 * s && rng(i, 26) > 0.5 ? 2 : 1, cg = 6 * s, cw = (w - cg * (cols - 1)) / cols;
    g.font = `500 ${Math.round(lh * 1.6)}px ${FONT}`;
    for (let col = 0; col < cols; col++) {
      let y = rng(i, 27 + col) > 0.6 ? lh * 3 : lh;
      if (y > lh) g.fillText(words[Math.floor(rng(i, 29 + col) * words.length)], col * (cw + cg), y - lh * 0.6);
      for (let row = 0; y < h; row++, y += lh) {
        const len = row % 7 === 6 ? 0 : cw * (0.55 + 0.45 * hash1(i * 3.1 + row * 1.7 + col));
        g.fillRect(col * (cw + cg), y, len, bt);
      }
    }
    return cv;
  }
  if (kind < 0.76) {
    // a board: a grid of frames in tints
    const nc = 2 + Math.floor(rng(i, 31) * 4), nr = 2 + Math.floor(rng(i, 32) * 3), gp = 3 * s;
    const cw = (w - gp * (nc + 1)) / nc, ch = (h - gp * (nr + 1)) / nr;
    for (let r = 0; r < nr; r++) for (let q = 0; q < nc; q++) {
      const v = hash1(i * 7.3 + r * 3.1 + q * 1.3);
      const x = gp + q * (cw + gp), y = gp + r * (ch + gp);
      if (v < 0.25) { g.lineWidth = Math.max(1, s); g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1); }
      else { g.fillStyle = gray(0.2 + 0.8 * v); g.fillRect(x, y, cw, ch); }
    }
    return cv;
  }
  if (kind < 0.9) {
    // a word, hatched like the titles
    const word = words[Math.floor(rng(i, 33) * words.length)];
    let size = h * 0.8; g.font = `500 ${Math.round(size)}px ${FONT}`;
    const mw = g.measureText(word).width; if (mw > w) { size *= w / mw; g.font = `500 ${Math.round(size)}px ${FONT}`; }
    g.textBaseline = 'middle'; g.fillText(word, 0, h / 2);
    if (rng(i, 34) > 0.4) hatch(g, w, h, s);
    return cv;
  }
  // press furniture: a tint ladder and a register mark
  const n = 10, pw = w / (n + 2), bh = Math.min(h * 0.4, 14 * s);
  for (let j = 0; j < n; j++) { g.fillStyle = gray((j + 1) / n); g.fillRect(j * pw, 0, pw - 1, bh); }
  g.lineWidth = Math.max(1, s); g.strokeStyle = '#fff';
  const r = 5 * s, cx = w - pw, cy = bh + r * 2.5;
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.moveTo(cx - r * 1.8, cy); g.lineTo(cx + r * 1.8, cy); g.moveTo(cx, cy - r * 1.8); g.lineTo(cx, cy + r * 1.8); g.stroke();
  return cv;
}

/** Keep only horizontal stripes of what is drawn in g (the hatched titles). One composite draw. */
function hatch(g: Ctx, w: number, h: number, s: number) {
  const st = canvas(w, h), hp = Math.max(3, Math.round(3 * s));
  st.g.fillStyle = '#fff';
  for (let y = 0; y < h; y += hp) st.g.fillRect(0, y, w, hp - 1);
  g.save(); g.globalCompositeOperation = 'destination-in'; g.drawImage(st.cv, 0, 0); g.restore();
}

/** The cover, imposed on a sheet: silver ground, hatched black title, press furniture. */
async function buildCover(Sw: number, Sh: number, FONT: string): Promise<Seps> {
  const key = `cover${YEAR_VERSION}-${Sw}x${Sh}`;
  const hit = await loadCached(key, Sw, Sh); if (hit) return hit;
  const s = Sw / 454;
  const S = canvas(Sw, Sh), K = canvas(Sw, Sh);
  for (const g of [S.g, K.g]) { g.fillStyle = '#000'; g.fillRect(0, 0, Sw, Sh); g.globalCompositeOperation = 'lighten'; }
  const ch = Sh * 0.78, cw = (ch * 18) / 25, cx = (Sw - cw) / 2, cy = Sh * 0.075;
  S.g.fillStyle = '#fff'; S.g.fillRect(cx, cy, cw, ch);
  const m = cw * 0.08, small = Math.max(6, Math.round(7 * s));
  K.g.fillStyle = '#fff'; K.g.font = `500 ${small}px ${FONT}`;
  K.g.fillText('New Conditions', cx + m, cy + m + small);
  K.g.textAlign = 'right'; K.g.fillText('Vol 01', cx + cw - m, cy + m + small); K.g.textAlign = 'left';
  const size = Math.round(cw * 0.2);
  const tt = canvas(Sw, Sh);
  tt.g.fillStyle = '#fff'; tt.g.font = `500 ${size}px ${FONT}`;
  tt.g.fillText('Human', cx + m, cy + ch * 0.62); tt.g.fillText('First', cx + m, cy + ch * 0.62 + size * 0.92);
  hatch(tt.g, Sw, Sh, s);
  K.g.drawImage(tt.cv, 0, 0);
  K.g.fillRect(cx + m, cy + ch - m, cw * 0.25, Math.max(1, Math.round(s)));
  // furniture: ladders and marks around the page
  const gray = (t: number) => { const v = Math.round(clamp01(t) * 255); return `rgb(${v},${v},${v})`; };
  const barY = cy + ch + Sh * 0.03, barH = Sh * 0.035, pw = (Sw * 0.88) / 21, bx = Sw * 0.06;
  for (let j = 0; j < 10; j++) {
    S.g.fillStyle = gray((j + 1) / 10); S.g.fillRect(bx + j * pw, barY, pw - 1, barH);
    K.g.fillStyle = gray((j + 1) / 10); K.g.fillRect(bx + (10 + j) * pw, barY, pw - 1, barH);
  }
  const lw = Math.max(1, Math.round(s));
  for (const g of [S.g, K.g]) {
    g.strokeStyle = '#fff'; g.lineWidth = lw;
    const cross = (x: number, y: number) => {
      const r = 5 * s;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(x - r * 1.8, y); g.lineTo(x + r * 1.8, y); g.moveTo(x, y - r * 1.8); g.lineTo(x, y + r * 1.8); g.stroke();
    };
    cross(Sw * 0.08, cy + ch / 2); cross(Sw * 0.92, cy + ch / 2);
    const L = 8 * s, o = 3 * s;
    for (const [x, y, dx, dy] of [[cx, cy, -1, -1], [cx + cw, cy, 1, -1], [cx, cy + ch, -1, 1], [cx + cw, cy + ch, 1, 1]] as const) {
      g.beginPath(); g.moveTo(x + dx * o, y); g.lineTo(x + dx * (o + L), y); g.moveTo(x, y + dy * o); g.lineTo(x, y + dy * (o + L)); g.stroke();
    }
  }
  const r = fromCanvases(S.cv, K.cv, Sw, Sh); storeCached(key, r, Sw, Sh); return r;
}
