// plotter — the HTML plotter tool (Chat_Plotter_2_.html) ported to a Cascade node, plus a plot-in
// animation. Same four mark modes (scanline plotter, pixels, outline, quadtree), the same colour
// sources (ink, image, palette, zones) and the same ink shader (bleed, dry tooth, edge darkening,
// ink noise), rendered on a transparent layer; paper and grain live in social-layout.
// The animation draws every mark as a pen would: each stroke has a start/end key along the chosen
// direction and grows along its length as the eased timeline passes it.
// Portable since 6 Nov 2026: draws, reads and writes through `cascade/image`, so the same body cooks
// under `cascade run` and in an exported browser editor (the server version is in _archive/2026-11-06-server-nodes).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { readImage, surface, writeImage } from 'cascade/image';
import { clamp01, ease, fbm, hash1, hex, smoothstep, vn, vnoise1, type Ctx } from '../../lib/plotter-pure';

function canvas(w: number, h: number) { const s = surface(w, h); return { cv: s.canvas, g: s.context as Ctx }; }

export const definition = {
  apiVersion: 1,
  label: 'Plotter',
  description: 'Turns an image into pen-plotter marks (scanlines, pixel blocks, outlines or a quadtree) with an ink shader on a transparent layer, and can animate the plot drawing in.',
  category: 'generate',
  tags: ['pen', 'scanline', 'quadtree', 'outline', 'halftone', 'ink', 'draw-on'],
  icon: 'PenTool',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {
    image: { kind: 'data', type: 'image', description: 'Source image the marks are sampled from.' },
  },
  outputs: {
    image: { kind: 'data', type: 'image', description: 'The transparent ink layer.' },
  },
  props: {
    mode: { type: 'string', control: 'select', options: ['plotter', 'pixels', 'outline', 'quad'], default: 'plotter', label: 'Mode', description: 'Mark mode: plotter (scanlines), pixels, outline or quad (quadtree).' },
    resolution: { type: 'int', default: 1350, label: 'Long side (px); tool sizes are per 1000 px', description: 'Long side of the output in pixels; the pixel sizes below are per 1000 px.' },
    // source
    brightness: { type: 'float', default: 0, label: 'Brightness (-100..100)', description: 'Source brightness adjustment, -100 to 100.' },
    contrast: { type: 'float', default: 1.05, label: 'Contrast (0..3)', description: 'Source contrast multiplier, 0 to 3 (1 = unchanged).' },
    invert: { type: 'bool', default: false, label: 'Invert', description: 'Invert the source so light areas get ink.' },
    boil: { type: 'bool', default: false, label: 'Boil (re-jitter every frame)', description: 'Re-jitter the marks every frame for a hand-drawn boil.' },
    // scanlines
    spacing: { type: 'float', default: 8, label: 'Line spacing (px)', description: 'Plotter mode: distance between scanlines in pixels.' },
    threshold: { type: 'float', default: 0.55, label: 'Threshold', description: 'Plotter mode: darkness (0-1) above which a line is drawn.' },
    weight: { type: 'float', default: 3, label: 'Stroke weight (px)', description: 'Plotter mode: stroke weight in pixels.' },
    weightByDark: { type: 'float', default: 0.6, label: 'Weight ∝ darkness', description: 'Plotter mode: how much stroke weight follows darkness (0-1).' },
    detail: { type: 'int', default: 220, label: 'Detail (samples per line)', description: 'Plotter mode: samples taken along each line.' },
    minRun: { type: 'int', default: 1, label: 'Min run', description: 'Plotter mode: shortest run of samples drawn as a stroke.' },
    // pixels + outline
    pixelSize: { type: 'float', default: 12, label: 'Pixel size (px)', description: 'Pixels and outline modes: block size in pixels.' },
    pixelThreshold: { type: 'float', default: 0.52, label: 'Pixel threshold', description: 'Pixels and outline modes: darkness (0-1) above which a block is inked.' },
    tones: { type: 'int', default: 2, label: 'Tones (pixels, 2..6)', description: 'Pixels mode: number of tones, 2 to 6.' },
    gap: { type: 'float', default: 0, label: 'Block gap (px)', description: 'Pixels mode: gap between blocks in pixels.' },
    jitter: { type: 'float', default: 0.5, label: 'Edge jitter (px)', description: 'Edge jitter of blocks and outlines in pixels.' },
    outlineDetail: { type: 'float', default: 1, label: 'Contour detail (1..4)', description: 'Outline mode: contour detail, 1 to 4.' },
    outlineWeight: { type: 'float', default: 2, label: 'Outline weight (px)', description: 'Outline mode: line weight in pixels.' },
    // quadtree
    quadMode: { type: 'string', control: 'select', options: ['adaptive', 'uniform'], default: 'adaptive', label: 'Subdivision', description: 'Quad mode: adaptive splits by detail, uniform is a regular grid.' },
    qMin: { type: 'float', default: 8, label: 'Min cell (px)', description: 'Quad mode: smallest cell in pixels.' },
    qMax: { type: 'float', default: 64, label: 'Max cell (px)', description: 'Quad mode: largest cell in pixels.' },
    qSplit: { type: 'float', default: 0.18, label: 'Split sensitivity', description: 'Quad mode: contrast within a cell that makes it split (lower splits more).' },
    qThreshold: { type: 'float', default: 0.5, label: 'Draw threshold', description: 'Quad mode: darkness (0-1) above which a cell is drawn.' },
    qInkFill: { type: 'bool', default: true, label: 'Ink weight ∝ darkness', description: 'Quad mode: stroke weight follows the cell’s darkness.' },
    qWeight: { type: 'float', default: 1.8, label: 'Quad stroke weight (px)', description: 'Quad mode: stroke weight in pixels.' },
    qOverlay: { type: 'float', default: 0.45, label: 'Overlay chance', description: 'Quad mode: chance (0-1) of an extra overlaid square.' },
    qPull: { type: 'float', default: 0.35, label: 'Corner pull', description: 'Quad mode: how far squares pull towards a corner (0-1).' },
    qOverlaySize: { type: 'float', default: 1, label: 'Overlay size', description: 'Quad mode: size multiplier of overlaid squares.' },
    qSizeJitter: { type: 'float', default: 0.25, label: 'Size jitter', description: 'Quad mode: random size variation of squares (0-1).' },
    qDouble: { type: 'float', default: 0.2, label: 'Double-up chance', description: 'Quad mode: chance (0-1) a square is drawn twice.' },
    // colour
    colour: { type: 'string', control: 'select', options: ['ink', 'source', 'palette', 'zones'], default: 'ink', label: 'Colour from', description: 'Mark colour from: ink (one colour), source image, palette image or colour zones.' },
    saturation: { type: 'float', default: 1, label: 'Saturation', description: 'Saturation multiplier for source, palette and zone colours.' },
    palette: { type: 'string', default: '', label: 'Palette image (luminance maps left to right)', description: 'Palette image path; luminance maps left to right across it.' },
    paletteSpread: { type: 'float', default: 1, label: 'Palette spread', description: 'How much of the palette the luminance range spans.' },
    zones: { type: 'int', default: 8, label: 'Zones', description: 'Zones mode: number of colour zones.' },
    zoneMerge: { type: 'int', default: 5, label: 'Zone merge strength', description: 'Zones mode: how strongly small zones merge into neighbours.' },
    zoneOverrides: { type: 'string', default: '', label: 'Zone overrides, e.g. 0:#b03a2e 3:#1d4e89', description: 'Zones mode: per-zone colours as index:hex pairs, e.g. 0:#b03a2e 3:#1d4e89.' },
    // ink
    ink: { type: 'string', default: '#171513', label: 'Mark ink (hex)', description: 'Ink colour as hex.' },
    bleed: { type: 'float', default: 0.45, label: 'Bleed', description: 'Ink bleed and edge darkening (0 = crisp).' },
    tooth: { type: 'float', default: 0.3, label: 'Dry tooth', description: 'Dry-brush paper tooth breaking up the ink (0 = solid).' },
    // plot-in animation
    direction: { type: 'string', control: 'select', options: ['top-down', 'bottom-up', 'left-right', 'right-left', 'centre-out', 'per-stroke', 'random'], default: 'top-down', label: 'Plot direction', description: 'Order the marks are plotted in during the draw-on.' },
    frame: { type: 'float', default: 0, label: 'Frame (drive with $F)', description: 'Current frame for the draw-on; drive with $F.' },
    start: { type: 'float', default: 0, label: 'Plot starts at frame', description: 'Frame where the plot starts.' },
    duration: { type: 'float', default: 72, label: 'Plot duration (frames; 0 = show finished)', description: 'Frames the plot takes; 0 shows it finished.' },
    easing: { type: 'string', control: 'select', options: ['in-out', 'linear', 'in', 'out', 'sine'], default: 'in-out', label: 'Easing', description: 'Easing of the plot timeline.' },
    softness: { type: 'float', default: 0.06, label: 'Pen front width (0 = one pen at a time)', description: 'Width of the drawing front as a share of the timeline (0 = one stroke at a time).' },
    stagger: { type: 'float', default: 0.04, label: 'Front stagger', description: 'Random stagger of strokes along the front.' },
  },
} as const satisfies NodeDefinition;

type Props = NodeExecutionContext<typeof definition>['props'];
type Prim = { pts: number[]; closed: boolean; fill: boolean; w: number; color: string | null; row: number; ks: number; ke: number; rev: boolean };

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image) throw new Error('plotter: connect an input image');
  const src = await readImage(context, context.inputs.image);
  const aspect = src.width / src.height;
  const baseW = aspect >= 1 ? 1000 : Math.round(1000 * aspect);
  const baseH = aspect >= 1 ? Math.round(1000 / aspect) : 1000;
  const scale = Math.max(0.1, P.resolution / 1000);
  const W = Math.round(baseW * scale), H = Math.round(baseH * scale);
  const frameSeed = 1234.5 + (P.boil ? P.frame * 7.13 : 0);
  const S: Sampler = sampler(src, P);
  if (P.colour === 'palette' && P.palette) S.palette = await paletteStrip(context, P.palette);
  if (P.colour === 'zones') S.zones = computeZones(src, P, baseW, baseH);

  const prims: Prim[] = [];
  if (P.mode === 'quad') drawQuad(P, S, scale, W, H, frameSeed, prims);
  else if (P.mode === 'outline') {
    const ps = Math.max(1, (P.pixelSize / Math.max(0.1, P.outlineDetail)) * scale);
    const gw = Math.max(1, Math.ceil(W / ps)), gh = Math.max(1, Math.ceil(H / ps));
    drawOutline(P, S, gw, gh, ps, scale, prims);
  } else if (P.mode === 'pixels') {
    const ps = Math.max(2, P.pixelSize * scale);
    const gw = Math.max(1, Math.ceil(W / ps)), gh = Math.max(1, Math.ceil(H / ps));
    drawPixels(P, S, gw, gh, ps, scale, frameSeed, prims);
  } else drawPlotter(P, S, scale, W, H, frameSeed, prims);

  // plot-in: progress along the eased timeline, then each mark's share of it
  const p = P.duration > 0 ? ease(P.easing, (P.frame - P.start) / P.duration) : 1;
  orderPrims(prims, P.direction, P.stagger, W, H);
  const soft = P.softness > 0 ? P.softness : 1 / Math.max(1, prims.length);
  const q = p * (1 + soft);

  const { cv, g } = canvas(W, H);
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const pr of prims) {
    const f = p >= 1 ? 1 : clamp01((q - pr.ks) / (pr.ke - pr.ks + soft));
    if (f <= 0) continue;
    drawPrim(g, pr, f);
  }
  inkShader(g, W, H, P, S.colourOn);
  context.outputs.image.set(await writeImage(context, cv, `${context.nodeId}.png`));
}

/* ---------------- sampling: luminance + colour grids (getLumGrid / getColorGrid) ---------------- */
type Sampler = {
  lum: (w: number, h: number) => Float32Array;
  rgba: (w: number, h: number) => Uint8ClampedArray;
  colourOn: boolean;
  palette?: Uint8ClampedArray | null;
  zones?: Zones | null;
  style: (rgba: Uint8ClampedArray | null, idx: number, lumN: number, nx: number, ny: number) => string | null;
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function sampler(src: any, P: Props): Sampler {
  const draw = (w: number, h: number, bg: string | null) => {
    const { g } = canvas(w, h);
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
    const sa = src.width / src.height, da = w / h;
    const rw = sa > da ? w : h * sa, rh = sa > da ? w / sa : h;
    g.imageSmoothingEnabled = true;
    g.drawImage(src, (w - rw) / 2, (h - rh) / 2, rw, rh);
    return g.getImageData(0, 0, w, h).data as Uint8ClampedArray;
  };
  const S: Sampler = {
    lum(w, h) {
      const img = draw(w, h, P.invert ? '#000' : '#fff');
      const lum = new Float32Array(w * h);
      for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
        let l = 0.2126 * img[p] + 0.7152 * img[p + 1] + 0.0722 * img[p + 2];
        l = (l - 128) * P.contrast + 128 + P.brightness;
        lum[i] = l < 0 ? 0 : l > 255 ? 255 : l;
      }
      return lum;
    },
    rgba: (w, h) => draw(w, h, null),
    colourOn: P.colour !== 'ink',
    style(rgba, idx, lumN, nx, ny) {
      const inkRgb = hex(P.ink).map((v) => v * 255);
      let rgb: number[] | null;
      if (P.colour === 'source' && rgba) { const p = idx * 4; rgb = [rgba[p], rgba[p + 1], rgba[p + 2]]; }
      else if (P.colour === 'palette') rgb = samplePalette(S.palette ?? null, 1 - lumN, P.paletteSpread) ?? inkRgb;
      else if (P.colour === 'zones') rgb = zoneColourAt(S.zones ?? null, nx, ny, P.zoneOverrides) ?? inkRgb;
      else return null;
      const s = P.saturation;
      if (s !== 1) { const gy = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]; rgb = rgb.map((v) => Math.max(0, Math.min(255, gy + (v - gy) * s))); }
      return `rgb(${Math.round(rgb[0])},${Math.round(rgb[1])},${Math.round(rgb[2])})`;
    },
  };
  return S;
}

async function paletteStrip(context: NodeExecutionContext<typeof definition>, path: string) {
  try {
    const im = await readImage(context, path);
    const { g } = canvas(256, 1);
    g.drawImage(im, 0, 0, 256, 1);
    return g.getImageData(0, 0, 256, 1).data as Uint8ClampedArray;
  } catch { return null; }
}
function samplePalette(strip: Uint8ClampedArray | null, t: number, spread: number) {
  if (!strip) return null;
  const u = clamp01((t - 0.5) * spread + 0.5);
  const i = Math.min(255, Math.max(0, Math.round(u * 255))) * 4;
  return [strip[i], strip[i + 1], strip[i + 2]];
}

/* ---------------- zones (computeZones / zoneColorAt) ---------------- */
type Zones = { w: number; h: number; map: Int32Array; colors: number[][]; count: number };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function computeZones(src: any, P: Props, baseW: number, baseH: number): Zones {
  const gw = 96, gh = Math.max(1, Math.round(96 * (baseH / baseW)));
  const rgba = sampler(src, P).rgba(gw, gh);
  const lev = Math.max(2, P.zoneMerge);
  const quant = (v: number) => { const s = 255 / (lev - 1); return Math.round(Math.round(v / s) * s); };
  const keyOf = new Int32Array(gw * gh);
  const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
  for (let i = 0; i < gw * gh; i++) {
    const p = i * 4; const key = (quant(rgba[p]) << 16) | (quant(rgba[p + 1]) << 8) | quant(rgba[p + 2]);
    keyOf[i] = key;
    let bk = buckets.get(key); if (!bk) { bk = { r: 0, g: 0, b: 0, n: 0 }; buckets.set(key, bk); }
    bk.r += rgba[p]; bk.g += rgba[p + 1]; bk.b += rgba[p + 2]; bk.n++;
  }
  const ranked = [...buckets.entries()].map(([key, b]) => ({ key, r: b.r / b.n, g: b.g / b.n, b: b.b / b.n, n: b.n })).sort((a, b) => b.n - a.n);
  const seeds = ranked.slice(0, Math.max(1, P.zones));
  const seedOf = new Map<number, number>();
  for (const bk of ranked) {
    let best = 0, bd = 1e9;
    for (let s = 0; s < seeds.length; s++) { const d = (bk.r - seeds[s].r) ** 2 + (bk.g - seeds[s].g) ** 2 + (bk.b - seeds[s].b) ** 2; if (d < bd) { bd = d; best = s; } }
    seedOf.set(bk.key, best);
  }
  const map = new Int32Array(gw * gh);
  const acc = seeds.map(() => ({ r: 0, g: 0, b: 0, n: 0 }));
  for (let i = 0; i < gw * gh; i++) { const z = seedOf.get(keyOf[i]) ?? 0; map[i] = z; const p = i * 4; const a = acc[z]; a.r += rgba[p]; a.g += rgba[p + 1]; a.b += rgba[p + 2]; a.n++; }
  const colors = acc.map((a) => (a.n ? [Math.round(a.r / a.n), Math.round(a.g / a.n), Math.round(a.b / a.n)] : [128, 128, 128]));
  return { w: gw, h: gh, map, colors, count: seeds.length };
}
function zoneColourAt(z: Zones | null, nx: number, ny: number, overrides: string) {
  if (!z) return null;
  const gx = Math.min(z.w - 1, Math.max(0, Math.floor(nx * z.w))), gy = Math.min(z.h - 1, Math.max(0, Math.floor(ny * z.h)));
  const id = z.map[gy * z.w + gx];
  const m = new RegExp(`(?:^|\\s|,)${id}:(#[0-9a-fA-F]{6})`).exec(overrides || '');
  if (m) return hex(m[1]).map((v) => v * 255);
  return z.colors[id];
}

/* ---------------- mode geometry, ported from buildMask() ---------------- */
function line(x0: number, y0: number, x1: number, y1: number, w: number, color: string | null, row: number): Prim {
  return { pts: [x0, y0, x1, y1], closed: false, fill: false, w, color, row, ks: 0, ke: 0, rev: false };
}

function drawPlotter(P: Props, S: Sampler, scale: number, W: number, H: number, seed: number, out: Prim[]) {
  const detailW = Math.max(8, Math.round(P.detail)), detailH = Math.max(8, Math.round(detailW * (H / W)));
  const lum = S.lum(detailW, detailH);
  const colGrid = S.colourOn ? S.rgba(detailW, detailH) : null;
  const thr = P.threshold * 255, spacing = Math.max(0.5, P.spacing * scale), nLines = Math.max(1, Math.floor(H / spacing));
  const baseWeight = P.weight * scale;
  const isDark = (l: number) => (P.invert ? l > thr : l < thr);
  for (let li = 0; li < nLines; li++) {
    const yN = (li + 0.5) / nLines, row = Math.min(detailH - 1, Math.floor(yN * detailH)), yBase = yN * H;
    const lineWeightMul = 0.82 + vnoise1(li * 3.17 + seed * 0.5) * 0.45;
    let c = 0;
    while (c < detailW) {
      while (c < detailW && !isDark(lum[row * detailW + c])) c++;
      if (c >= detailW) break;
      const start = c; let darkSum = 0, cnt = 0;
      while (c < detailW) {
        const l = lum[row * detailW + c]; if (!isDark(l)) break;
        darkSum += Math.max(0, P.invert ? l - thr : thr - l); cnt++; c++;
      }
      const end = c; if (end - start < P.minRun) continue;
      const x0 = (start / detailW) * W, x1 = (end / detailW) * W;
      const denom = P.invert ? 255 - thr : thr; const avgDark = cnt ? darkSum / cnt / (denom || 1) : 0;
      const weight = Math.max(0.6 * scale, baseWeight * lineWeightMul * (1 + P.weightByDark * avgDark));
      let style: string | null = null;
      if (S.colourOn) { const mid = Math.min(detailW - 1, (start + end) >> 1); style = S.style(colGrid, row * detailW + mid, lum[row * detailW + mid] / 255, (mid + 0.5) / detailW, yN); }
      out.push(line(x0, yBase, x1, yBase, weight, style, li));
    }
  }
}

function drawPixels(P: Props, S: Sampler, gw: number, gh: number, ps: number, scale: number, seed: number, out: Prim[]) {
  const lum = S.lum(gw, gh);
  const thr = P.pixelThreshold * 255, levels = Math.max(2, P.tones), gap = P.gap * scale, jit = P.jitter * scale;
  const colGrid = S.colourOn ? S.rgba(gw, gh) : null;
  for (let cy = 0; cy < gh; cy++) for (let cx = 0; cx < gw; cx++) {
    const l = lum[cy * gw + cx]; let f;
    if (levels <= 2) f = (P.invert ? l > thr : l < thr) ? 1 : 0;
    else { let d = P.invert ? l / 255 : (255 - l) / 255; d = Math.round(d * (levels - 1)) / (levels - 1); f = d; }
    if (f <= 0.001) continue;
    const style = S.colourOn ? S.style(colGrid, cy * gw + cx, l / 255, (cx + 0.5) / gw, (cy + 0.5) / gh) : null;
    const s = Math.max(1, (ps - gap) * Math.sqrt(f));
    const ox = cx * ps + (ps - s) / 2, oy = cy * ps + (ps - s) / 2;
    const sd = cx * 7.1 + cy * 3.3 + seed;
    const j = (k: number) => (hash1(sd + k) - 0.5) * 2 * jit;
    out.push({ pts: [ox + j(1), oy + j(2), ox + s + j(3), oy + j(4), ox + s + j(5), oy + s + j(6), ox + j(7), oy + s + j(8)], closed: true, fill: true, w: 0, color: style, row: cy, ks: 0, ke: 0, rev: false });
  }
}

function drawQuad(P: Props, S: Sampler, scale: number, W: number, H: number, seed: number, out: Prim[]) {
  const minCell = Math.max(2, P.qMin * scale), maxCell = Math.max(minCell, P.qMax * scale);
  const sampleN = Math.min(600, Math.max(80, Math.round(W / Math.max(2, P.qMin))));
  const sh = Math.round(sampleN * (H / W));
  const lum = S.lum(sampleN, sh);
  const colGrid = S.colourOn ? S.rgba(sampleN, sh) : null;
  const stats = (x: number, y: number, w: number, h: number) => {
    const gx0 = Math.max(0, Math.floor((x / W) * sampleN)), gx1 = Math.min(sampleN, Math.ceil(((x + w) / W) * sampleN));
    const gy0 = Math.max(0, Math.floor((y / H) * sh)), gy1 = Math.min(sh, Math.ceil(((y + h) / H) * sh));
    let sum = 0, sum2 = 0, n = 0;
    for (let gy = gy0; gy < gy1; gy++) for (let gx = gx0; gx < gx1; gx++) { const l = lum[gy * sampleN + gx]; sum += l; sum2 += l * l; n++; }
    if (!n) return { mean: 255, varN: 0, gx: gx0, gy: gy0 };
    const mean = sum / n;
    return { mean, varN: Math.sqrt(Math.max(0, sum2 / n - mean * mean)) / 128, gx: Math.min(sampleN - 1, (gx0 + gx1) >> 1), gy: Math.min(sh - 1, (gy0 + gy1) >> 1) };
  };
  const cells: { x: number; y: number; w: number; h: number; mean: number; gx: number; gy: number }[] = [];
  const recurse = (x: number, y: number, w: number, h: number) => {
    const st = stats(x, y, w, h);
    const mustSplit = w > maxCell || h > maxCell;
    const wantSplit = st.varN > P.qSplit && w > minCell * 1.9 && h > minCell * 1.9;
    if (mustSplit || wantSplit) { const hw = w / 2, hh = h / 2; recurse(x, y, hw, hh); recurse(x + hw, y, hw, hh); recurse(x, y + hh, hw, hh); recurse(x + hw, y + hh, hw, hh); }
    else cells.push({ x, y, w, h, ...st });
  };
  if (P.quadMode === 'uniform') {
    const cs = Math.max(minCell, Math.min(maxCell, P.qMin * scale));
    for (let y = 0; y < H; y += cs) for (let x = 0; x < W; x += cs) { const w = Math.min(cs, W - x), h = Math.min(cs, H - y); cells.push({ x, y, w, h, ...stats(x, y, w, h) }); }
  } else recurse(0, 0, W, H);

  const thr = P.qThreshold * 255, baseWeight = P.qWeight * scale;
  const CORNERS = [[0, 0, -1, -1], [1, 0, 1, -1], [1, 1, 1, 1], [0, 1, -1, 1]];
  const rect = (x: number, y: number, w: number, h: number, wt: number, color: string | null, row: number) =>
    out.push({ pts: [x, y, x + w, y, x + w, y + h, x, y + h], closed: true, fill: false, w: wt, color, row, ks: 0, ke: 0, rev: false });
  for (const c of cells) {
    const dark = P.invert ? c.mean > thr : c.mean < thr;
    if (!dark) continue;
    const darkAmt = P.invert ? (c.mean - thr) / (255 - thr || 1) : (thr - c.mean) / (thr || 1);
    const weight = P.qInkFill ? Math.max(0.6 * scale, baseWeight * (0.7 + 1.1 * clamp01(darkAmt))) : baseWeight;
    const style = S.colourOn ? S.style(colGrid, c.gy * sampleN + c.gx, c.mean / 255, (c.x + c.w / 2) / W, (c.y + c.h / 2) / H) : null;
    const jseed = c.gx * 7.1 + c.gy * 3.3 + seed;
    const row = Math.floor(c.y / Math.max(1, minCell));
    rect(c.x, c.y, c.w, c.h, weight, style, row);
    const overlay = (sd: number) => {
      const cn = CORNERS[Math.floor(hash1(sd + 1) * 4) % 4];
      const sizeMul = Math.max(0.35, P.qOverlaySize * (1 + (hash1(sd + 2) - 0.5) * 2 * P.qSizeJitter));
      const ow = c.w * sizeMul, oh = c.h * sizeMul;
      let ox = c.x + cn[0] * c.w - cn[0] * ow, oy = c.y + cn[1] * c.h - cn[1] * oh;
      const pd = P.qPull * Math.min(c.w, c.h) * (0.6 + hash1(sd + 3) * 0.8);
      ox += cn[2] * pd; oy += cn[3] * pd;
      rect(ox, oy, ow, oh, weight, style, row);
    };
    if (hash1(jseed + 31) < P.qOverlay) { overlay(jseed + 40); if (hash1(jseed + 55) < P.qDouble) overlay(jseed + 80); }
  }
}

function drawOutline(P: Props, S: Sampler, gw: number, gh: number, ps: number, scale: number, out: Prim[]) {
  const lum = S.lum(gw, gh);
  const thr = P.pixelThreshold * 255;
  const bin = new Uint8Array(gw * gh);
  for (let i = 0; i < bin.length; i++) bin[i] = (P.invert ? lum[i] > thr : lum[i] < thr) ? 1 : 0;
  const loops = traceContours(bin, gw, gh);
  const weight = P.outlineWeight * scale;
  const colGrid = S.colourOn ? S.rgba(gw, gh) : null;
  for (const raw of loops) {
    const loop = mergeCollinear(raw);
    let style: string | null = null;
    let sx = 0, sy = 0; for (const p of loop) { sx += p[0]; sy += p[1]; } sx /= loop.length; sy /= loop.length;
    if (S.colourOn) {
      const gx = Math.min(gw - 1, Math.max(0, Math.floor(sx))), gy = Math.min(gh - 1, Math.max(0, Math.floor(sy)));
      style = S.style(colGrid, gy * gw + gx, lum[gy * gw + gx] / 255, sx / gw, sy / gh);
    }
    out.push({ pts: loop.flatMap((p) => [p[0] * ps, p[1] * ps]), closed: false, fill: false, w: weight, color: style, row: Math.floor(sy), ks: 0, ke: 0, rev: false });
  }
}
function traceContours(bin: Uint8Array, gw: number, gh: number) {
  const ink = (x: number, y: number) => (x < 0 || y < 0 || x >= gw || y >= gh ? 0 : bin[y * gw + x]);
  const key = (x: number, y: number) => x + ',' + y;
  const edges = new Map<string, number[][]>();
  const add = (ax: number, ay: number, bx: number, by: number) => { const k = key(ax, ay); let a = edges.get(k); if (!a) { a = []; edges.set(k, a); } a.push([bx, by]); };
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    if (!ink(x, y)) continue;
    if (!ink(x, y - 1)) add(x, y, x + 1, y);
    if (!ink(x + 1, y)) add(x + 1, y, x + 1, y + 1);
    if (!ink(x, y + 1)) add(x + 1, y + 1, x, y + 1);
    if (!ink(x - 1, y)) add(x, y + 1, x, y);
  }
  const loops: number[][][] = [];
  for (const startKey of [...edges.keys()]) {
    let list = edges.get(startKey);
    while (list && list.length) {
      const [sx, sy] = startKey.split(',').map(Number);
      let cx = sx, cy = sy, prev: number[] | null = null, guard = 0;
      const loop = [[cx, cy]];
      while (guard++ < 2000000) {
        const cur = edges.get(key(cx, cy)); if (!cur || !cur.length) break;
        let idx = 0;
        if (prev) for (let i = 0; i < cur.length; i++) if (cur[i][0] - cx === prev[0] && cur[i][1] - cy === prev[1]) { idx = i; break; }
        const [nx, ny] = cur[idx]; cur.splice(idx, 1);
        loop.push([nx, ny]); prev = [nx - cx, ny - cy]; cx = nx; cy = ny;
        if (cx === sx && cy === sy) break;
      }
      if (loop.length > 2) loops.push(loop);
      list = edges.get(startKey);
    }
  }
  return loops;
}
function mergeCollinear(loop: number[][]) {
  if (loop.length < 3) return loop;
  const out = [loop[0]];
  for (let i = 1; i < loop.length - 1; i++) {
    const a = out[out.length - 1], b = loop[i], c = loop[i + 1];
    const d1x = b[0] - a[0], d1y = b[1] - a[1], d2x = c[0] - b[0], d2y = c[1] - b[1];
    if (!(d1x * d2y - d1y * d2x === 0 && d1x * d2x + d1y * d2y > 0)) out.push(b);
  }
  out.push(loop[loop.length - 1]);
  return out;
}

/* ---------------- plot-in order and partial strokes ---------------- */
function orderPrims(prims: Prim[], dir: string, stagger: number, W: number, H: number) {
  const n = prims.length; if (!n) return;
  const maxD = Math.hypot(W / 2, H / 2);
  // per-stroke = plotter order: rows in sequence, serpentine (odd rows run right to left)
  let rank: number[] = [];
  if (dir === 'per-stroke') {
    const idx = prims.map((_, i) => i);
    const cxOf = (p: Prim) => p.pts[0];
    idx.sort((a, b) => prims[a].row - prims[b].row || (prims[a].row % 2 ? cxOf(prims[b]) - cxOf(prims[a]) : cxOf(prims[a]) - cxOf(prims[b])));
    rank = new Array(n); idx.forEach((pi, r) => (rank[pi] = r));
  }
  prims.forEach((p, i) => {
    let minx = Infinity, maxx = -Infinity, sx = 0, sy = 0;
    const m = p.pts.length / 2;
    for (let k = 0; k < p.pts.length; k += 2) { const x = p.pts[k]; minx = Math.min(minx, x); maxx = Math.max(maxx, x); sx += x; sy += p.pts[k + 1]; }
    const cx = sx / m, cy = sy / m;
    const horizontalStroke = !p.fill && !p.closed && p.pts.length === 4;
    switch (dir) {
      case 'bottom-up': p.ks = p.ke = 1 - cy / H; break;
      case 'left-right': if (horizontalStroke) { p.ks = minx / W; p.ke = maxx / W; p.rev = p.pts[0] > p.pts[2]; } else p.ks = p.ke = cx / W; break;
      case 'right-left': if (horizontalStroke) { p.ks = 1 - maxx / W; p.ke = 1 - minx / W; p.rev = p.pts[0] < p.pts[2]; } else p.ks = p.ke = 1 - cx / W; break;
      case 'centre-out': p.ks = p.ke = Math.hypot(cx - W / 2, cy - H / 2) / maxD; break;
      case 'per-stroke': p.ks = p.ke = rank[i] / n; p.rev = horizontalStroke && p.row % 2 === 1; break;
      case 'random': p.ks = p.ke = hash1(i * 12.9898 + 4.1); break;
      default: p.ks = p.ke = cy / H;
    }
    if (stagger > 0 && dir !== 'per-stroke') { const o = (hash1(i * 7.77 + p.row * 1.3) - 0.5) * stagger; p.ks += o; p.ke += o; }
  });
  let lo = Infinity, hi = -Infinity;
  for (const p of prims) { lo = Math.min(lo, p.ks); hi = Math.max(hi, p.ke); }
  const span = hi - lo || 1;
  for (const p of prims) { p.ks = (p.ks - lo) / span; p.ke = (p.ke - lo) / span; }
}

function drawPrim(g: Ctx, p: Prim, f: number) {
  const col = p.color || '#000';
  let pts = p.pts;
  if (p.rev && !p.closed) { pts = []; for (let k = p.pts.length - 2; k >= 0; k -= 2) pts.push(p.pts[k], p.pts[k + 1]); }
  if (p.fill) {
    // blocks grow from their centre as the pen reaches them
    let cx = 0, cy = 0; const m = pts.length / 2;
    for (let k = 0; k < pts.length; k += 2) { cx += pts[k]; cy += pts[k + 1]; } cx /= m; cy /= m;
    const s = f >= 1 ? 1 : ease('out', f);
    g.fillStyle = col; g.beginPath();
    for (let k = 0; k < pts.length; k += 2) { const x = cx + (pts[k] - cx) * s, y = cy + (pts[k + 1] - cy) * s; if (k) g.lineTo(x, y); else g.moveTo(x, y); }
    g.closePath(); g.fill();
    return;
  }
  const seq = p.closed ? [...pts, pts[0], pts[1]] : pts;
  let total = 0;
  for (let k = 2; k < seq.length; k += 2) total += Math.hypot(seq[k] - seq[k - 2], seq[k + 1] - seq[k - 1]);
  let left = total * f;
  g.strokeStyle = col; g.lineWidth = p.w; g.beginPath(); g.moveTo(seq[0], seq[1]);
  for (let k = 2; k < seq.length && left > 0; k += 2) {
    const dx = seq[k] - seq[k - 2], dy = seq[k + 1] - seq[k - 1], d = Math.hypot(dx, dy);
    if (d <= left) { g.lineTo(seq[k], seq[k + 1]); left -= d; }
    else { const t = left / d; g.lineTo(seq[k - 2] + dx * t, seq[k - 1] + dy * t); left = 0; }
  }
  if (total === 0) g.lineTo(seq[0] + 0.01, seq[1]);
  g.stroke();
}

/* ---------------- the tool's ink shader (paper-off branch), on the CPU ---------------- */
function inkShader(g: Ctx, W: number, H: number, P: Props, colourOn: boolean) {
  const img = g.getImageData(0, 0, W, H);
  const d = img.data as Uint8ClampedArray;
  const A = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) A[i] = d[i * 4 + 3] / 255;
  const a = (x: number, y: number) => { x = x < 0 ? 0 : x > W - 1 ? W - 1 : x; y = y < 0 ? 0 : y > H - 1 ? H - 1 : y; return A[y * W + x]; };
  const bil = (x: number, y: number) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    if (x0 >= 0 && y0 >= 0 && x0 < W - 1 && y0 < H - 1) { // all four taps inside the canvas: no clamping needed
      const j = y0 * W + x0;
      return (A[j] * (1 - fx) + A[j + 1] * fx) * (1 - fy) + (A[j + W] * (1 - fx) + A[j + W + 1] * fx) * fy;
    }
    return (a(x0, y0) * (1 - fx) + a(x0 + 1, y0) * fx) * (1 - fy) + (a(x0, y0 + 1) * (1 - fx) + a(x0 + 1, y0 + 1) * fx) * fy;
  };
  const ink = hex(P.ink);
  const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [-2, -2], [3, 0], [-3, 0], [0, 3], [0, -3]];
  const bleedOn = P.bleed > 0.001;
  const r = 1 + P.bleed * 2.5;
  // A pixel with no ink within reach has no bleed, no edge and so no coverage: it is skipped below
  // exactly as the loop would skip it. `reach` covers the widest bleed tap (ceil(r) + 1) and the edge taps (1).
  const reach = bleedOn ? Math.ceil(r) + 1 : 1;
  const W1 = W + 1;
  const sat = new Int32Array(W1 * (H + 1));
  for (let y = 0; y < H; y++) {
    let run = 0;
    for (let x = 0; x < W; x++) { if (A[y * W + x] > 0) run++; sat[(y + 1) * W1 + x + 1] = sat[y * W1 + x + 1] + run; }
  }
  const out = g.createImageData(W, H);
  const o = out.data as Uint8ClampedArray;
  for (let y = 0; y < H; y++) {
    const ya = y - reach < 0 ? 0 : y - reach, yb = y + reach + 1 > H ? H : y + reach + 1;
    for (let x = 0; x < W; x++) {
      const xa = x - reach < 0 ? 0 : x - reach, xb = x + reach + 1 > W ? W : x + reach + 1;
      if (sat[yb * W1 + xb] - sat[ya * W1 + xb] - sat[yb * W1 + xa] + sat[ya * W1 + xa] === 0) continue;
      const i = y * W + x;
      let m = A[i];
      if (bleedOn) {
        let acc = m;
        acc = Math.max(acc, bil(x + r, y) * 0.85, bil(x - r, y) * 0.85, bil(x, y + r) * 0.82, bil(x, y - r) * 0.82, bil(x + r, y + r) * 0.72, bil(x - r, y - r) * 0.72);
        m = Math.max(m, acc);
      }
      const edge = Math.min(1, (Math.abs(a(x + 1, y) - a(x - 1, y)) + Math.abs(a(x, y + 1) - a(x, y - 1))) * 0.9);
      if (m <= 0 && edge <= 0) continue;
      const gx = x + 0.5, gy = y + 0.5;
      const ts = smoothstep(0.25, 0.85, vn(gx * 0.6, gy * 0.6));
      const tooth = 1 - P.tooth * ts;
      const coverage = clamp01(m * tooth + edge * 0.35);
      if (coverage <= 0) continue;
      const inkN = fbm(gx * 0.09 + 19, gy * 0.09 + 19);
      const k = i * 4;
      let sr = ink[0], sg = ink[1], sb = ink[2];
      if (colourOn && A[i] > 0) { sr = d[k] / 255; sg = d[k + 1] / 255; sb = d[k + 2] / 255; }
      else if (colourOn) { // bleed halo: borrow the nearest stroke colour
        for (const [ox, oy] of NEIGHBOURS) { const xx = x + ox, yy = y + oy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const kk = (yy * W + xx) * 4; if (d[kk + 3] > 0) { sr = d[kk] / 255; sg = d[kk + 1] / 255; sb = d[kk + 2] / 255; break; } }
      }
      const n = (inkN - 0.5) * 0.06 - edge * 0.22;
      o[k] = clamp01(sr + n) * 255; o[k + 1] = clamp01(sg + n) * 255; o[k + 2] = clamp01(sb + n) * 255; o[k + 3] = coverage * 255;
    }
  }
  g.putImageData(out, 0, 0);
}
