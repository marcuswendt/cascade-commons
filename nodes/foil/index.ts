// foil — the finishing pass. Composites the layout's layers (paper base, marks, type, headline) and,
// when on, prints an iridescent metallic foil on the chosen layer instead of ink.
// Foil model: the layer's alpha is blurred into a relief, its gradient gives a normal per pixel, and
// colour is computed in OKLCH from that normal, the position along a sheen axis and time:
//   holo   — the New Conditions cover: thin-film rainbow (hue runs with film phase), high key, silver
//            where the film thins, a soft bright sheen band travelling across the frames.
//   chrome — the iPhone 18 Pro type: neutral silver from a reflected studio environment, white
//            streaks, narrow prismatic fringes only on the mid-tone band edges.
// Foil replaces ink (never multiplies it): paper and ink stay hard-edged; the only blend is foil over
// what lies beneath, done in OKLab.
// Portable since 6 Nov 2026: reads and writes through `cascade/image`, so the same body cooks under
// `cascade run` and in an exported browser editor (the server version is in _archive/2026-11-06-server-nodes).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { readImage, surface, writeImage } from 'cascade/image';
import { clamp01, fbm, hash2, oklch, refPath, srgbToOklab, vn, type Ctx } from '../../lib/plotter-pure';

function canvas(w: number, h: number) { const s = surface(w, h); return { cv: s.canvas, g: s.context as Ctx }; }

export const definition = {
  apiVersion: 1,
  label: 'Foil',
  description: 'Composites the layout layers (paper, marks, type, headline) and prints an animated iridescent or chrome metallic foil on the chosen layer instead of ink.',
  category: 'composite',
  tags: ['holographic', 'iridescent', 'metallic', 'chrome', 'sheen', 'print'],
  icon: 'Sparkles',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {
    base: { kind: 'data', type: 'image', description: 'Paper base layer; sets the output size.' },
    marks: { kind: 'data', type: 'image', description: 'Marks layer (transparent), drawn over the base.' },
    type: { kind: 'data', type: 'image', description: 'Body type layer (transparent).' },
    headline: { kind: 'data', type: 'image', description: 'Headline layer (transparent).' },
  },
  outputs: {
    image: { kind: 'data', type: 'image', description: 'The composited frame.' },
  },
  props: {
    enabled: { type: 'bool', default: true, label: 'Foil on', description: 'Print the target layer in foil; off composites the layers as ink.' },
    target: { type: 'string', control: 'select', options: ['headline', 'marks', 'both'], default: 'headline', label: 'Foil on layer', description: 'Which layer is foiled: headline, marks or both.' },
    look: { type: 'string', control: 'select', options: ['holo', 'chrome'], default: 'holo', label: 'Look (holo = cover, chrome = Apple type)', description: 'Foil look: holo (thin-film rainbow) or chrome (neutral silver with prismatic fringes).' },
    frame: { type: 'float', default: 0, label: 'Frame (drive with $F)', description: 'Frame number for the sheen animation; drive with $F.' },
    period: { type: 'float', default: 120, label: 'Sheen loop (frames)', description: 'Frames for one full sheen loop.' },
    angle: { type: 'float', default: 28, label: 'Sheen axis (degrees)', description: 'Angle of the sheen axis in degrees.' },
    bands: { type: 'float', default: 1.6, label: 'Colour bands across the frame', description: 'Number of colour bands across the frame.' },
    relief: { type: 'float', default: 7, label: 'Relief radius (px)', description: 'Blur radius in pixels of the relief that gives the foil its normals.' },
    sparkle: { type: 'float', default: 0.6, label: 'Foil grain', description: 'Amount of fine foil grain (0 = smooth).' },
    silver: { type: 'float', default: 0, label: 'Silver (0 rainbow .. 1 neutral)', description: 'Colour of the foil from 0 full rainbow to 1 neutral silver.' },
    sheen: { type: 'float', default: 0.8, label: 'Sheen band strength', description: 'Strength of the travelling bright sheen band (0 = none).' },
  },
} as const satisfies NodeDefinition;

type Props = NodeExecutionContext<typeof definition>['props'];

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const I = context.inputs;
  if (!I.base) throw new Error('foil: connect a base image');
  const base = await readImage(context, I.base);
  const W = base.width, H = base.height;
  const read = async (r: unknown) => {
    const { g } = canvas(W, H);
    if (refPath(r)) g.drawImage(await readImage(context, refPath(r)), 0, 0, W, H);
    return g.getImageData(0, 0, W, H).data as Uint8ClampedArray;
  };
  const out = canvas(W, H);
  const og: Ctx = out.g;
  og.drawImage(base, 0, 0);
  const layers: Array<[Uint8ClampedArray, boolean]> = [
    [await read(I.marks), P.enabled && (P.target === 'marks' || P.target === 'both')],
    [await read(I.type), false],
    [await read(I.headline), P.enabled && (P.target === 'headline' || P.target === 'both')],
  ];
  const img = og.getImageData(0, 0, W, H);
  const d = img.data as Uint8ClampedArray;
  for (const [layer, foiled] of layers) {
    if (foiled) foil(d, layer, W, H, P);
    else over(d, layer);
  }
  og.putImageData(img, 0, 0);
  context.outputs.image.set(await writeImage(context, out.cv, `${context.nodeId}.png`));
}

/** Straight-alpha source-over in sRGB, as the tool's mix(paper, ink, coverage). */
function over(d: Uint8ClampedArray, s: Uint8ClampedArray) {
  for (let k = 0; k < d.length; k += 4) {
    const a = s[k + 3] / 255; if (a <= 0) continue;
    d[k] += (s[k] - d[k]) * a; d[k + 1] += (s[k + 1] - d[k + 1]) * a; d[k + 2] += (s[k + 2] - d[k + 2]) * a;
  }
}

function boxBlur(src: Float32Array, W: number, H: number, r: number) {
  const tmp = new Float32Array(W * H), dst = new Float32Array(W * H);
  const n = 2 * r + 1;
  for (let y = 0; y < H; y++) {
    let acc = 0; const row = y * W;
    for (let x = -r; x <= r; x++) acc += src[row + Math.min(W - 1, Math.max(0, x))];
    for (let x = 0; x < W; x++) {
      tmp[row + x] = acc / n;
      acc += src[row + Math.min(W - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < W; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(H - 1, Math.max(0, y)) * W + x];
    for (let y = 0; y < H; y++) {
      dst[y * W + x] = acc / n;
      acc += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x];
    }
  }
  return dst;
}

function foil(d: Uint8ClampedArray, s: Uint8ClampedArray, W: number, H: number, P: Props) {
  const A = new Float32Array(W * H);
  let any = false;
  for (let i = 0; i < W * H; i++) { A[i] = s[i * 4 + 3] / 255; if (A[i] > 0) any = true; }
  if (!any) return;
  const r = Math.max(1, Math.round(P.relief));
  const h1 = boxBlur(A, W, H, Math.max(1, Math.round(r / 2)));
  const Hf = boxBlur(h1, W, H, Math.max(1, Math.round(r / 2))); // ~gaussian relief
  const K = r * 2.2;
  const t = P.period > 0 ? P.frame / P.period : 0;
  const ang = (P.angle * Math.PI) / 180, ca = Math.cos(ang), sa = Math.sin(ang);
  const diag = Math.abs(W * ca) + Math.abs(H * sa);
  const at = (x: number, y: number) => Hf[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  const chrome = P.look === 'chrome';
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, a = A[i];
    if (a <= 0) continue;
    // relief normal
    let nx = -(at(x + 1, y) - at(x - 1, y)) * 0.5 * K, ny = -(at(x, y + 1) - at(x, y - 1)) * 0.5 * K, nz = 1;
    const grainN = P.sparkle > 0 ? (vn(x * 0.45, y * 0.45) - 0.5) * P.sparkle * (chrome ? 0.2 : 1) : 0;
    nx += grainN * 0.6; ny -= grainN * 0.4;
    const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
    const u = ((x - W / 2) * ca + (y - H / 2) * sa) / diag + 0.5; // 0..1 along the sheen axis
    const tilt = nx * ca + ny * sa; // normal leaning along the axis
    const drift = fbm(x / W * 2.3 + 7, y / W * 2.3) - 0.5;
    let L: number, Cc: number, hue: number;
    if (!chrome) {
      // hot-foil stamp: an opaque spectral ramp (cyan, blue, violet, magenta, gold, green) laid across
      // the whole frame, so bands run through each letter and across the word; the relief and a fine
      // diffraction texture bend it. A narrow silver-white specular band and a smoky band beside it
      // travel with the frame so it reads as a reflection, not a gradient.
      const diffr = Math.sin((x * 0.71 + y * 0.29) * 1.7 + vn(x * 0.06, y * 0.06) * 7) * 0.5 + 0.5;
      const fine = hash2(x, y);
      const phase = u * P.bands + tilt * 0.22 + drift * 0.55 + (diffr - 0.5) * 0.05 * P.sparkle - t;
      const lit = -nx * 0.45 - ny * 0.6 + nz * 0.66;
      [L, Cc, hue] = spectral(phase);
      const v = u * 1.3 + tilt * 0.12 + drift * 0.35 - t * 0.85;
      const spec = Math.min(1, sheenBand(v, 0.05) * 1.15) * P.sheen;
      const smoke = sheenBand(v + 0.2, 0.07) * P.sheen;
      L += 0.08 * (lit - 0.62) + (fine - 0.5) * 0.07 * P.sparkle + (diffr - 0.5) * 0.04 * P.sparkle;
      Cc *= 1 - P.silver * 0.5;
      L = L * (1 - 0.5 * smoke) + 0.12 * smoke; Cc *= 1 - 0.6 * smoke;
      L = L + (0.975 - L) * spec; Cc *= 1 - 0.92 * spec;
      L = Math.max(0.3, L);
    } else {
      // chrome: reflect the view about the normal, read a soft studio environment, fringe its edges
      const ry = 2 * nz * ny, rx = 2 * nz * nx;
      const envPhase = u * 1.1 + ry * 0.9 + rx * 0.35 + drift * 0.5 - t;
      const env = 0.5 + 0.5 * Math.sin(2 * Math.PI * envPhase);
      const streak = sheenBand(u * 0.9 + ry * 0.4 - t * 0.9, 0.05) * P.sheen;
      const fringe = 4 * env * (1 - env);
      L = 0.42 + 0.48 * env ** 1.3 + 0.14 * streak;
      Cc = 0.11 * fringe * fringe * (1 - P.silver * 0.6) * (1 - streak);
      hue = 30 + 360 * (envPhase * 1.6);
    }
    const [fr, fg, fb] = oklch(Math.min(0.99, L), Math.max(0, Cc), hue);
    const k = i * 4;
    if (a >= 0.999) { d[k] = fr * 255; d[k + 1] = fg * 255; d[k + 2] = fb * 255; continue; }
    // edge pixels: foil over base, blended in OKLab
    const p = srgbToOklab(d[k] / 255, d[k + 1] / 255, d[k + 2] / 255), q = srgbToOklab(fr, fg, fb);
    const Lm = p[0] + (q[0] - p[0]) * a, am = p[1] + (q[1] - p[1]) * a, bm = p[2] + (q[2] - p[2]) * a;
    const Cm = Math.hypot(am, bm), hm = (Math.atan2(bm, am) * 180) / Math.PI;
    const [mr, mg, mb] = oklch(Lm, Cm, hm);
    d[k] = clamp01(mr) * 255; d[k + 1] = clamp01(mg) * 255; d[k + 2] = clamp01(mb) * 255;
  }
}

/** The cover foil's spectral ramp as OKLCH stops (cyclic), eased between stops on the short hue arc.
 * Warm stops are light and cool stops deep, so nothing passes through olive or brown. */
function spectral(phase: number): [number, number, number] {
  const S: Array<[number, number, number]> = [
    [0.82, 0.12, 210], // silver-cyan
    [0.62, 0.17, 258], // blue
    [0.56, 0.2, 295], // violet
    [0.68, 0.21, 345], // pink-magenta
    [0.86, 0.14, 80], // gold
    [0.84, 0.13, 155], // pale green
  ];
  const n = S.length, f = (phase - Math.floor(phase)) * n;
  const i = Math.floor(f) % n, j = (i + 1) % n;
  let k = f - Math.floor(f); k = k * k * (3 - 2 * k);
  const a = S[i], b = S[j];
  let dh = b[2] - a[2]; if (dh > 180) dh -= 360; if (dh < -180) dh += 360;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + dh * k];
}

/** A soft bright band at the wrapped centre of x (0..1 repeating). */
function sheenBand(x: number, w: number) {
  const f = x - Math.floor(x) - 0.5;
  return Math.exp(-(f * f) / (2 * w * w));
}
