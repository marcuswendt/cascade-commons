// ntl-huge-letters — the solid hits of the v2 tunnel (P371, 16 Nov 2026): for a few frames a sign
// comes so close that one or two of its letters fill the frame, as a flat colour shape or a lit
// lightbox, whipping across. The type is cropped and scaled from the rebuilt sign, never redrawn.
// Timing comes from the score's hits (off the gate clock in the ride, every 0.3–0.5 s in the build).
// Transparent outside the letters, laid over the finished street by the finish node.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { readImage, surface, writeImage } from 'cascade/image';
import { hashN } from '../../lib/ntl-tunnel';
import type { LookSign, Score } from '../../lib/ntl-tunnel-v2';

export const definition = {
  apiVersion: 1,
  label: 'NTL Huge Letters',
  description: 'On each score hit, crops one or two letters from a sign and whips them across the frame at huge size, as flat colour or a lit lightbox, on a transparent layer. Free.',
  category: 'project',
  tags: ['ntl', 'tunnel', 'letters', 'overlay'],
  icon: 'Type',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {
    route: { kind: 'data', type: 'array', description: 'Route signs with their looks (from NTL Sign Looks); only signs with fill and block looks are used.' },
    ride: { kind: 'data', type: 'object', description: 'The NTL Ride Score for this frame: size, time, fps and the hits to draw.' },
  },
  outputs: { image: { kind: 'data', type: 'image', description: 'Transparent layer with the huge letters, to lay over the street.' } },
  props: {
    crop: { type: 'string', default: '0.07, 0.2', label: 'Crop width (share of the sign: about one to two letters)', description: 'Min and max crop width as a share of the sign width, comma-separated.' },
    scale: { type: 'string', default: '1.15, 2.1', label: 'Height (x frame height)', description: 'Min and max letter height as a multiple of frame height, comma-separated.' },
    blockShare: { type: 'float', default: 0.4, label: 'Share as lightbox blocks (else flat letters)', description: 'Share of hits drawn as lit lightbox blocks rather than flat letters, 0..1.' },
    smear: { type: 'int', default: 3, label: 'Smear copies behind the motion', description: 'Number of faded copies trailing behind the motion.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const ride = context.inputs.ride as Score;
  if (!ride?.W) throw new Error('ntl-huge-letters: wire an NTL Ride Score into ride');
  const W = ride.W, H = ride.H;
  const pool = ((context.inputs.route ?? []) as LookSign[]).filter((s) => s.looks?.fill && s.looks?.block);
  const out = surface(W, H);
  const g = out.context;
  g.clearRect(0, 0, W, H);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  const [c0, c1] = String(P.crop).split(',').map(Number);
  const [h0, h1] = String(P.scale).split(',').map(Number);
  // a frame's shutter: hits are drawn at sub-moments too, so the whip smears
  for (const hit of ride.hits ?? []) {
    const p = (ride.t - hit.t0) / hit.dur;
    if (p < 0 || p > 1 || !pool.length) continue;
    const s = pool[Math.floor(hashN(hit.seed, 1) * pool.length) % pool.length];
    const block = hashN(hit.seed, 2) < P.blockShare;
    const t = await readImage(context, block ? s.looks.block! : s.looks.fill!);
    const TW = t.width;
    // aim the crop at lettering: a column with ink, then the rows the ink spans inside that window
    const ink = await inkMap(context, s.looks.fill!);
    let cw = (c0 + (c1 - c0) * hashN(hit.seed, 3)) * TW;
    const cols = ink.cols.length ? ink.cols : [0.5];
    const cx = cols[Math.floor(hashN(hit.seed, 4) * cols.length) % cols.length] * TW;
    let sx = Math.max(0, Math.min(TW - cw, cx - cw / 2));
    let [r0, r1] = ink.rows(sx / TW, (sx + cw) / TW);
    // a thin line of small type: narrow the window so it stays one or two letters wide
    const maxW = 1.4 * (r1 - r0) * t.height;
    if (cw > maxW) {
      cw = Math.max(maxW, 0.02 * TW);
      sx = Math.max(0, Math.min(TW - cw, cx - cw / 2));
      [r0, r1] = ink.rows(sx / TW, (sx + cw) / TW);
    }
    const sy = r0 * t.height, TH = Math.max(8, (r1 - r0) * t.height);
    const dh = H * (h0 + (h1 - h0) * hashN(hit.seed, 5));
    const dw = (dh * cw) / TH;
    const dy = (H - dh) * (0.3 + 0.4 * hashN(hit.seed, 6));
    // whip across: from one side to the other, accelerating as it passes
    const dir = hashN(hit.seed, 7) < 0.5 ? 1 : -1;
    const flip = hashN(hit.seed, 8) < 0.3;
    const pos = (q: number) => {
      const e = q * q * (3 - 2 * q);
      const from = dir > 0 ? W * 0.55 : W * 0.45 - dw;
      const to = dir > 0 ? -dw * 0.8 : W - dw * 0.2;
      return from + (to - from) * e;
    };
    const step = 1 / (ride.fps * hit.dur);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const put = (c: any, x: number) => {
      if (flip) {
        c.save(); c.translate(x + dw, dy); c.scale(-1, 1);
        c.drawImage(t, sx, sy, cw, TH, 0, 0, dw, dh);
        c.restore();
      } else c.drawImage(t, sx, sy, cw, TH, x, dy, dw, dh);
    };
    // the smear behind, soft
    for (let j = P.smear; j >= 1; j--) {
      g.globalAlpha = 0.22 * (1 - j / (P.smear + 1));
      put(g, pos(Math.max(0, p - j * step * 0.3)));
    }
    g.globalAlpha = 1;
    // the letter itself, cut hard: the scaled-up mask is thresholded so its edge is a clean shape
    const cut = surface(W, H);
    cut.context.clearRect(0, 0, W, H);
    cut.context.imageSmoothingQuality = 'high';
    put(cut.context, pos(p));
    const img = cut.context.getImageData(0, 0, W, H);
    const d = img.data as Uint8ClampedArray;
    for (let i = 3; i < d.length; i += 4) d[i] = Math.max(0, Math.min(255, (d[i] - 120) * 8));
    cut.context.putImageData(img, 0, 0);
    g.drawImage(cut.canvas, 0, 0);
  }
  context.outputs.image.set(await writeImage(context, out.canvas, `${context.nodeId}.png`));
}

/** Where a flat-fill texture has ink: columns (0..1) with letters, and the row span inside a window. */
async function inkMap(context: NodeExecutionContext<typeof definition>, path: string) {
  const im = await readImage(context, path);
  const w = 240, h = Math.max(8, Math.round((240 * im.height) / im.width));
  const s = surface(w, h);
  s.context.clearRect(0, 0, w, h);
  s.context.drawImage(im, 0, 0, w, h);
  const a = s.context.getImageData(0, 0, w, h).data as Uint8ClampedArray;
  const on = (x: number, y: number) => a[(y * w + x) * 4 + 3] > 110;
  const cols: number[] = [];
  for (let x = 0; x < w; x++) { let n = 0; for (let y = 0; y < h; y++) if (on(x, y)) n++; if (n > 2) cols.push(x / w); }
  const rows = (u0: number, u1: number): [number, number] => {
    let lo = h, hi = -1;
    for (let x = Math.floor(u0 * w); x < Math.min(w, Math.ceil(u1 * w)); x++) for (let y = 0; y < h; y++) if (on(x, y)) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
    return hi < lo ? [0, 1] : [Math.max(0, (lo - 1) / h), Math.min(1, (hi + 2) / h)];
  };
  return { cols, rows };
}
