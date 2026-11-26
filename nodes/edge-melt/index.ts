// edge-melt — the Melt variant of the New Conditions Edge Smear direction. Real printed spreads come
// in one at a time (book order, loop 08 → 01). Each holds on the paper, then its ink melts away from
// its own lower edges: in every pixel column, each run of ink lets go from the bottom first, the
// pixels above follow one by one, so a glyph stretches into a drip that falls down the frame. Columns
// fall at their own rates (neighbours agree, the odd one runs), and the drip accelerates as it goes.
// A pulled-thin stretch of ink steps down a tint ladder towards paper (OKLab, quantised, never a
// smooth blend); the head of each drip keeps full ink. The next spread forms as the same process run
// backwards (ink pulls up out of the drips into its shapes). Black, silver and any colour stay their
// own inks: the only blend is ink towards paper. Loops exactly every spreads × framesPerSpread frames.
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { canvas, clamp01, hash1, loadImage, savePng, vn } from '../../lib/plotter-kit';
import { PAPER, mod } from '../../lib/nc-smear-kit';
import { BAYER8, type SpreadSet } from '../../lib/nc-flip';

export const definition = {
  apiVersion: 1,
  label: 'Edge Melt',
  description: 'Animates printed spreads melting: each spread’s ink drips down the frame column by column, then the next spread forms from drips running backwards, in a seamless loop.',
  category: 'video',
  tags: ['drip', 'melt', 'animation', 'loop', 'spreads', 'pixel'],
  icon: 'Droplets',
  runsOn: 'server',
  inputs: { spreads: { kind: 'data', type: 'object', description: 'The spread set from nc-flip-spreads ({ pages: [{ file }] }), in book order.' } },
  outputs: { image: { kind: 'data', type: 'image', description: 'The frame.' } },
  props: {
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F; loop starts at 1)', description: 'Frame number; drive with $F, the loop starts at 1.' },
    format: { type: 'string', control: 'select', options: ['9:16', '4:5'], default: '9:16', label: 'Format', description: 'Frame aspect ratio, 9:16 or 4:5.' },
    width: { type: 'int', default: 540, label: 'Width (540 = 50% preview, 1080 final)', description: 'Frame width in pixels (540 = half-size preview, 1080 = final).' },
    cell: { type: 'float', default: 4, label: 'Glyph pixel (px at 1080 wide)', description: 'Size of one glyph pixel in pixels at 1080 wide; scales with width.' },
    top: { type: 'float', default: 0, label: 'Spread top (× height, 0 = format default)', description: 'Top of the spread as a fraction of the frame height; 0 uses the format default.' },
    framesPerSpread: { type: 'int', default: 36, label: 'Frames per spread', description: 'Frames between one spread and the next (at least 8); the loop is spreads × this.' },
    form: { type: 'int', default: 8, label: 'Forming frames (melt run backwards)', description: 'Frames a spread takes to form (the melt run backwards).' },
    hold: { type: 'int', default: 8, label: 'Hold frames', description: 'Frames a formed spread holds still before it melts.' },
    life: { type: 'int', default: 34, label: 'Melt frames before the last ink is gone', description: 'Frames of melting before the last ink is gone.' },
    speed: { type: 'float', default: 0.003, label: 'Drip speed (× width per frame)', description: 'Starting drip speed as a fraction of the width per frame.' },
    gravity: { type: 'float', default: 0.0045, label: 'Drip acceleration (× width per frame²)', description: 'Drip acceleration as a fraction of the width per frame squared.' },
    lag: { type: 'float', default: 0.6, label: 'Speed spread between columns', description: 'How much column speeds differ (0 = all the same).' },
    runners: { type: 'float', default: 0.07, label: 'Runners (share of columns that fall fast)', description: 'Share of columns (0-1) that fall fast as runners.' },
    stagger: { type: 'float', default: 8, label: 'Melt front stagger (frames across the sheet)', description: 'How many frames the melt front takes to sweep across the sheet.' },
    pull: { type: 'float', default: 0.15, label: 'Frames before the next pixel up lets go', description: 'Frames before the next pixel up a run lets go.' },
    pullMax: { type: 'float', default: 4, label: 'Longest wait before the top of a run lets go (frames)', description: 'Longest wait in frames before the top of a run lets go.' },
    ink: { type: 'float', default: 0.86, label: 'Ink below this OKLab lightness', description: 'OKLab lightness (0-1) below which a pixel counts as ink.' },
    stain: { type: 'float', default: 0.5, label: 'Stain left where ink let go (0..1)', description: 'Pale stain left where ink let go (0 none, 1 full).' },
    seed: { type: 'int', default: 3, label: 'Seed', description: 'Random seed for the column rates.' },
  },
} as const satisfies NodeDefinition;

type Grid = { w: number; h: number; ink: Uint8Array; lab: Float32Array };

function lin(c: number) { return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
function gam(c: number) { return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; }
function toLab(r: number, g: number, b: number): [number, number, number] {
  r = lin(r); g = lin(g); b = lin(b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806980373 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720409 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function toRgb(L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)].map(clamp01) as [number, number, number];
}

/** A spread sampled down to the glyph-pixel grid: which cells are ink, and their colour in OKLab. */
async function grid(file: string, gw: number, inkL: number): Promise<Grid> {
  const im = await loadImage(file);
  const gh = Math.round((gw * im.height) / im.width);
  const { g } = canvas(gw, gh);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(im, 0, 0, gw, gh);
  const d = g.getImageData(0, 0, gw, gh).data as Uint8ClampedArray;
  const ink = new Uint8Array(gw * gh), lab = new Float32Array(gw * gh * 3);
  for (let i = 0; i < gw * gh; i++) {
    const c = toLab(d[i * 4] / 255, d[i * 4 + 1] / 255, d[i * 4 + 2] / 255);
    ink[i] = c[0] < inkL ? 1 : 0;
    // inks stay distinct: near-neutral ink snaps to a neutral, so black stays black and silver silver
    if (Math.hypot(c[1], c[2]) < 0.03) { c[1] = 0; c[2] = 0; }
    lab[i * 3] = c[0]; lab[i * 3 + 1] = c[1]; lab[i * 3 + 2] = c[2];
  }
  return { w: gw, h: gh, ink, lab };
}

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const set = context.inputs.spreads as SpreadSet | undefined;
  if (!set?.pages?.length) throw new Error('edge-melt needs the spreads from nc-flip-spreads');
  const W = Math.max(64, P.width), H = Math.round(P.format === '4:5' ? (W * 5) / 4 : (W * 16) / 9);
  const cell = Math.max(1, Math.round((P.cell * W) / 1080));
  const gw = Math.ceil(W / cell), gh = Math.ceil(H / cell);
  const n = set.pages.length, F = Math.max(8, P.framesPerSpread), period = n * F;
  const t = mod(P.frame - 1, period);
  const row0 = Math.round(gh * (P.top > 0 ? P.top : P.format === '4:5' ? 0.1 : 0.16));
  const paper = toLab(PAPER[0], PAPER[1], PAPER[2]);

  // the frame on the glyph-pixel grid, in OKLab
  const out = new Float32Array(gw * gh * 3);
  for (let i = 0; i < gw * gh; i++) { out[i * 3] = paper[0]; out[i * 3 + 1] = paper[1]; out[i * 3 + 2] = paper[2]; }
  const put = (x: number, y: number, L: number, a: number, b: number) => { if (y < 0 || y >= gh) return; const o = (y * gw + x) * 3; out[o] = L; out[o + 1] = a; out[o + 2] = b; };

  const v0 = P.speed * gw, acc = P.gravity * gw, pullF = Math.max(0.05, P.pull);
  // drip distance (cells) after u frames of falling
  const fall = (u: number, k: number) => (u <= 0 ? 0 : k * v0 * u + 0.5 * acc * k * u * u);

  // draw spread k at melt time e (frames since it let go; e ≤ 0 = intact). seed varies the columns.
  // cull (0..1): share of cells dithered out, for the very end of a melt and the start of forming.
  // stain (0..1): the share of the sheet's own stain still showing where ink let go (lightest tint
  // step, dithered away as the melt runs on).
  const draw = (G: Grid, e: number, seed: number, cull: number, stain = 0) => {
    if (stain > 0) {
      for (let y = 0; y < G.h; y++) for (let x = 0; x < gw && x < G.w; x++) {
        if (!G.ink[y * G.w + x] || BAYER8[(row0 + y) & 7][x & 7] > stain) continue;
        const i = (y * G.w + x) * 3, f = 0.82;
        put(x, row0 + y, G.lab[i] + (paper[0] - G.lab[i]) * f, G.lab[i + 1] * (1 - f), G.lab[i + 2] * (1 - f));
      }
    }
    for (let x = 0; x < gw && x < G.w; x++) {
      const nz = vn(x * 0.06 + seed * 17.3, seed * 3.1) * 0.85 + hash1(x * 1.91 + seed * 7.7) * 0.15;
      let k = 1 + P.lag * (nz - 0.5) * 2; // this column's rate
      const run = hash1(x * 0.37 + seed * 29.1) < P.runners;
      if (run) k *= 2.4; // a runner
      // how long the ink above hangs on: most columns let go as a block, the odd one draws a long drip
      const hh = hash1(x * 2.71 + seed * 11.3) ** 4, pk = pullF * (0.4 + 3 * hh), pm = P.pullMax * (1 + 3 * hh + (run ? 2 : 0));
      const ex = e - P.stagger * vn(x * 0.012 + seed * 5.3, 1.7 + seed); // the melt front sweeps the sheet
      // runs of ink in this column, bottom-up
      let y = G.h - 1;
      while (y >= 0) {
        if (!G.ink[y * G.w + x]) { y--; continue; }
        const b = y; while (y >= 0 && G.ink[y * G.w + x]) y--;
        const a = y + 1;
        // the pixel at depth d above the run's lower edge lets go d × pull frames after it
        let below = -1; // new row of the pixel under this one
        for (let s = b; s >= a; s--) {
          const D = fall(ex - Math.min(pm, (b - s) * pk), k);
          const ny = row0 + s + Math.floor(D);
          const i = (s * G.w + x) * 3;
          const L = G.lab[i], A = G.lab[i + 1], B = G.lab[i + 2];
          if (below < 0) { // the head of the drip: full ink
            if (cull <= 0 || BAYER8[ny & 7][x & 7] > cull) put(x, ny, L, A, B);
          } else {
            const len = below - ny; // this pixel is pulled over len cells
            for (let yy = ny; yy < below; yy++) {
              if (cull > 0 && BAYER8[yy & 7][x & 7] <= cull) continue;
              // thinned ink: tint ladder towards paper, 4 steps, deeper into the stretch = thinner
              const th = len <= 2 || yy === ny ? 0 : Math.min(2, Math.floor(3.2 * (1 - 1.5 / Math.sqrt(len))));
              const f = th / 4.4;
              put(x, yy, L + (paper[0] - L) * f, A + (paper[1] - A) * f, B + (paper[2] - B) * f);
            }
          }
          below = ny;
        }
      }
    }
  };

  // every spread's own clock; older melts first, the forming/holding spread on top
  const jobs: { k: number; c: number }[] = [];
  for (let k = 0; k < n; k++) {
    const c = mod(t - k * F, period);
    if (c < P.form + P.hold + P.life) jobs.push({ k, c });
  }
  jobs.sort((p, q) => q.c - p.c);
  for (const { k, c } of jobs) {
    const G = await grid(set.pages[k].file, gw, P.ink);
    if (c < P.form) { // forming: the melt run backwards, dithering in over its first frames
      const r = 1 - c / P.form, e = P.form * r * r;
      draw(G, e, P.seed * 31 + k * 7 + 101, clamp01(1 - c / 5));
    } else if (c < P.form + P.hold) draw(G, 0, 0, 0);
    else {
      const e = c - P.form - P.hold;
      draw(G, e, P.seed * 31 + k * 7, clamp01((e - (P.life - 10)) / 10), clamp01(1 - e / (P.life * 0.7)) * P.stain);
    }
  }

  const { cv, g } = canvas(W, H);
  const img = g.createImageData(W, H);
  const o = img.data as Uint8ClampedArray;
  for (let y = 0; y < H; y++) {
    const gy = Math.floor(y / cell);
    for (let x = 0; x < W; x++) {
      const gi = (gy * gw + Math.floor(x / cell)) * 3;
      const rgb = toRgb(out[gi], out[gi + 1], out[gi + 2]);
      const di = (y * W + x) * 4;
      o[di] = rgb[0] * 255; o[di + 1] = rgb[1] * 255; o[di + 2] = rgb[2] * 255; o[di + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  context.outputs.image.set(savePng(cv, `renders/nc-melt/_work/${context.nodeId}.png`) as ImageRef);
}
