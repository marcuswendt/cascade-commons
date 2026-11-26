// ntl-look-masks — letter masks for the tunnel look tests (P371, 16 Nov 2026). For every sign on the
// route: the letter shapes as a white mask (cut from the rebuilt glowing PNG's cores, the same cut as
// ntl-sign-looks' flat fills), and a thin outline of those letters (the mask minus its erosion) for
// the neon-tube look. The type is never redrawn. Adds lookMask and lookTube to each sign and passes
// the route on, so the v2 layout places the signs exactly as in v2. Cached in _lookmasks.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { canvas, exists, loadImage, savePng } from '../../lib/plotter-kit';
import type { LookSign } from '../../lib/ntl-tunnel-v2';

export const definition = {
  apiVersion: 1,
  label: 'NTL Look Masks',
  icon: 'Scissors',
  runsOn: 'server',
  inputs: { route: { kind: 'data', type: 'any' } },
  outputs: { route: { kind: 'data', type: 'any' } },
  props: {
    core0: { type: 'float', default: 0.47, label: 'Letter mask starts (brightest channel, 0..1)' },
    core1: { type: 'float', default: 0.57, label: 'Letter mask full' },
    width: { type: 'int', default: 768, label: 'Mask width (px)' },
    tube: { type: 'int', default: 5, label: 'Tube outline width (px at mask width)' },
    out: { type: 'string', default: 'renders/nike-ntl-tunnel/_lookmasks', label: 'Cache folder' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const route = (context.inputs.route ?? []) as LookSign[];
  const out: Array<LookSign & { lookMask: string; lookTube: string }> = [];
  for (const s of route) {
    const dir = s.png.split('/').slice(-2, -1)[0] ?? '';
    const src = dir && dir !== 'svg' ? `.${dir}` : '';
    const tag = `${Math.round(P.core0 * 100)}-${Math.round(P.core1 * 100)}-${P.width}`;
    const mask = `${P.out}/${s.slug}${src}.mask.${tag}.png`;
    const tube = `${P.out}/${s.slug}${src}.tube.${tag}-${P.tube}.png`;
    if (!exists(mask) || !exists(tube)) await cut(s.png, mask, tube, P);
    out.push({ ...s, lookMask: mask, lookTube: tube });
  }
  context.outputs.route.set(out);
}

type Props = NodeExecutionContext<typeof definition>['props'];

async function cut(png: string, maskRel: string, tubeRel: string, P: Props) {
  const img = await loadImage(png);
  const W = Math.min(img.width, Math.max(64, P.width));
  const H = Math.round((img.height * W) / img.width);
  const { g } = canvas(W, H);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, W, H);
  const src = g.getImageData(0, 0, W, H).data as Uint8ClampedArray;
  const k0 = P.core0 * 255, k1 = P.core1 * 255;
  const a = new Float32Array(W * H);
  for (let i = 0, p = 0; p < a.length; i += 4, p++) {
    const m = Math.max(src[i], src[i + 1], src[i + 2]);
    const t = Math.min(1, Math.max(0, (m - k0) / (k1 - k0)));
    a[p] = t * t * (3 - 2 * t);
  }
  // erosion: a separable min filter, radius = tube width
  const r = Math.max(1, P.tube);
  const tmp = new Float32Array(W * H), ero = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let m = 1;
    for (let k = -r; k <= r; k++) { const xx = x + k; m = Math.min(m, xx < 0 || xx >= W ? 0 : a[y * W + xx]); if (m === 0) break; }
    tmp[y * W + x] = m;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let m = 1;
    for (let k = -r; k <= r; k++) { const yy = y + k; m = Math.min(m, yy < 0 || yy >= H ? 0 : tmp[yy * W + x]); if (m === 0) break; }
    ero[y * W + x] = m;
  }
  const mk = canvas(W, H), tb = canvas(W, H);
  const md = mk.g.createImageData(W, H), td = tb.g.createImageData(W, H);
  const M = md.data as Uint8ClampedArray, T = td.data as Uint8ClampedArray;
  for (let p = 0, i = 0; p < a.length; p++, i += 4) {
    M[i] = M[i + 1] = M[i + 2] = 255; M[i + 3] = Math.round(a[p] * 255);
    T[i] = T[i + 1] = T[i + 2] = 255; T[i + 3] = Math.round(Math.max(0, a[p] - ero[p]) * 255);
  }
  mk.g.putImageData(md, 0, 0);
  tb.g.putImageData(td, 0, 0);
  savePng(mk.cv, maskRel);
  savePng(tb.cv, tubeRel);
}
