// nc-flip-dither — the film frame: Jann's shots (with their slow push) and the rendered book, joined
// by a dither dissolve, never an alpha crossfade. Each pixel shows one layer or the other: an 8×8
// Bayer threshold in cells of `cell` px, broken up by low-frequency noise so the dissolve spreads in
// drifting patches rather than as a uniform screen.
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { canvas, clamp01, loadImage, refPath, savePng, vn } from '../../lib/plotter-kit';
import { BAYER8 as BAYER, imageCache, type FlipState, type Layer, type PhotoSet } from '../../lib/nc-flip';

export const definition = {
  apiVersion: 1,
  label: 'NC Flip: Dither',
  description: 'Composes one flip film frame from the photo shots and the rendered book, joined by a patchy Bayer dither dissolve instead of a crossfade.',
  category: 'project',
  tags: ['nc', 'flip', 'dither', 'transition'],
  icon: 'Grid3x3',
  runsOn: 'server',
  inputs: {
    photos: { kind: 'data', type: 'object', description: 'Photo set from NC Flip: Photos (shot name to cropped PNG).' },
    book: { kind: 'data', type: 'image', description: 'The rendered book frame from NC Flip: Book.' },
    state: { kind: 'data', type: 'object', description: 'Frame state from NC Flip: Timeline (layers, push zoom, dither mix).' },
  },
  outputs: { image: { kind: 'data', type: 'image', description: 'The finished film frame as a PNG.' } },
  props: {
    width: { type: 'int', default: 540, label: 'Width (px)', description: 'Frame width in px.' },
    height: { type: 'int', default: 676, label: 'Height (px; even for H.264)', description: 'Frame height in px; keep it even for H.264.' },
    cell: { type: 'int', default: 2, label: 'Dither cell (px; 2 at 50%, 4 at full size)', description: 'Dither cell size in px (2 at 50% size, 4 at full size).' },
    noise: { type: 'float', default: 0.45, label: 'Noise share of the threshold (0 = pure Bayer)', description: 'Share 0..1 of the threshold taken from low-frequency noise; 0 is a pure Bayer screen.' },
    noiseScale: { type: 'float', default: 0.012, label: 'Noise frequency (per px at 540 wide)', description: 'Noise frequency per px at 540 wide; scaled with the width.' },
    out: { type: 'string', default: 'renders/page-nc-flip/_work', label: 'Work folder', description: 'Folder the frame PNGs are written to, named by node id and frame.' },
  },
} as const satisfies NodeDefinition;

async function drawLayer(l: Layer, W: number, H: number, photos: PhotoSet, book: unknown): Promise<Uint8ClampedArray> {
  const { g } = canvas(W, H);
  g.imageSmoothingQuality = 'high';
  if (l.kind === 'book') {
    const p = refPath(book);
    if (p) g.drawImage(await loadImage(p), 0, 0, W, H);
  } else {
    const file = photos.photos[l.name];
    let img = imageCache.get(file);
    if (!img) { img = await loadImage(file); imageCache.set(file, img); }
    // push in about the focus point: it stays put on screen while the shot scales
    const z = l.zoom, sw = W * z, sh = H * z;
    g.drawImage(img, l.fx * W - l.fx * sw, l.fy * H - l.fy * sh, sw, sh);
  }
  return g.getImageData(0, 0, W, H).data as Uint8ClampedArray;
}

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const st = context.inputs.state as unknown as FlipState;
  const photos = context.inputs.photos as unknown as PhotoSet;
  const W = P.width, H = P.height;
  const A = await drawLayer(st.a, W, H, photos, context.inputs.book);
  const { cv, g } = canvas(W, H);
  const img = g.createImageData(W, H);
  const d = img.data as Uint8ClampedArray;
  d.set(A);
  if (st.b && st.mix > 0) {
    const B = await drawLayer(st.b, W, H, photos, context.inputs.book);
    const m = st.mix * 1.04 - 0.02, c = Math.max(1, P.cell), k = P.noiseScale * (540 / W);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const cx = Math.floor(x / c), cy = Math.floor(y / c);
      const nz = clamp01((vn(cx * c * k + 3.1, cy * c * k + 7.7) - 0.5) * 1.8 + 0.5);
      const thr = (1 - P.noise) * BAYER[cy & 7][cx & 7] + P.noise * nz;
      if (thr < m) { const o = (y * W + x) * 4; d[o] = B[o]; d[o + 1] = B[o + 1]; d[o + 2] = B[o + 2]; }
    }
  }
  for (let i = 3; i < d.length; i += 4) d[i] = 255;
  g.putImageData(img, 0, 0);
  context.outputs.image.set(savePng(cv, `${P.out}/${context.nodeId}.${String(st.frame).padStart(4, '0')}.png`) as ImageRef);
}
