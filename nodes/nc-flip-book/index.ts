// nc-flip-book — renders the New Conditions book with its real spreads as page textures, at the
// frame's leaf turns and camera (from nc-flip-timeline). Software render: textured grids into a
// supersampled deferred z-buffer (lib/nc-flip), shaded per vertex from the curl's normals, resolved in
// OKLab (lighting changes L only). Turning leaves cast a soft shadow onto the pages beneath and the
// ground; the whole book casts a contact shadow. Ground: a neutral warm grey, as the book's card.
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { canvas, hash1, loadImage, savePng } from '../../lib/plotter-kit';
import { Camera, Raster, blur, drawGrid, imageCache, norm, type FlipState, type SpreadSet, type V3 } from '../../lib/nc-flip';
import { EDGE, buildBook } from '../../lib/nc-flip-book';
import { labToRgb8, lch, rgb8ToLab } from '../../lib/nc-flip-colour';

export const definition = {
  apiVersion: 1,
  label: 'NC Flip: Book',
  description: 'Renders the New Conditions book in 3D with its real spreads as pages, at the leaf turns and camera of one flip frame, with soft shadows on a grey ground.',
  category: 'project',
  tags: ['nc', 'flip', 'book', 'render'],
  icon: 'BookOpen',
  runsOn: 'server',
  inputs: {
    spreads: { kind: 'data', type: 'object', description: 'Spread set from NC Flip: Spreads (page files, count, page size).' },
    state: { kind: 'data', type: 'object', description: 'Frame state from NC Flip: Timeline (leaf turns, camera, whether the book shows).' },
  },
  outputs: { image: { kind: 'data', type: 'image', description: 'The rendered book frame as a PNG (a 2×2 placeholder when the book is not on screen).' } },
  props: {
    width: { type: 'int', default: 540, label: 'Width (px)', description: 'Frame width in px.' },
    height: { type: 'int', default: 676, label: 'Height (px; even for H.264)', description: 'Frame height in px; keep it even for H.264.' },
    ss: { type: 'int', default: 3, label: 'Supersampling (per axis)', description: 'Supersampling factor per axis, clamped to 1..4.' },
    thick: { type: 'float', default: 1.1, label: 'Block thickness (cm)', description: 'Thickness of the page block in cm.' },
    dip: { type: 'float', default: 0.45, label: 'Gutter dip (cm)', description: 'How far the pages sink into the gutter, in cm.' },
    bend: { type: 'float', default: 0.9, label: 'Curl (radians the fore-edge trails)', description: 'Curl of a turning leaf: radians the fore-edge trails behind the spine.' },
    strips: { type: 'int', default: 36, label: 'Strips per leaf', description: 'Mesh strips across each leaf (minimum 4); more gives a smoother curl.' },
    ground: { type: 'string', default: '0.885,0.004,85', label: 'Ground OKLCH (L, C, h)', description: 'Ground colour as OKLCH "L,C,h".' },
    shadow: { type: 'float', default: 0.42, label: 'Leaf shadow strength', description: 'Strength 0..1 of the shadow turning leaves cast on the pages beneath.' },
    out: { type: 'string', default: 'renders/page-nc-flip/_work', label: 'Work folder', description: 'Folder the frame PNGs are written to, named by node id and frame.' },
  },
} as const satisfies NodeDefinition;

type Tex = { w: number; h: number; lab: Float32Array };

/** A spread as two OKLab page textures [left, right]; the cover is one page used for both. */
async function pageTex(file: string, cover: boolean): Promise<Tex[]> {
  const key = `tex:${file}`;
  const hit = imageCache.get(key) as Tex[] | undefined;
  if (hit) return hit;
  const img = await loadImage(file);
  const { g } = canvas(img.width, img.height);
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, img.width, img.height).data as Uint8ClampedArray;
  const half = (x0: number, w: number): Tex => {
    const h = img.height, lab = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = (y * img.width + x0 + x) * 4; rgb8ToLab(d[s], d[s + 1], d[s + 2], lab, (y * w + x) * 3); }
    return { w, h, lab };
  };
  const hw = Math.floor(img.width / 2);
  const out = cover ? [half(0, img.width), half(0, img.width)] : [half(0, hw), half(hw, img.width - hw)];
  if (cover) out[1] = out[0];
  imageCache.set(key, out);
  return out;
}

function sample(t: Tex, u: number, v: number, o: Float32Array) {
  const x = Math.min(t.w - 1.001, Math.max(0, u * t.w - 0.5)), y = Math.min(t.h - 1.001, Math.max(0, v * t.h - 0.5));
  const x0 = x | 0, y0 = y | 0, ax = x - x0, ay = y - y0;
  const i00 = (y0 * t.w + x0) * 3, i10 = i00 + 3, i01 = i00 + t.w * 3, i11 = i01 + 3, L = t.lab;
  for (let c = 0; c < 3; c++) o[c] = (L[i00 + c] * (1 - ax) + L[i10 + c] * ax) * (1 - ay) + (L[i01 + c] * (1 - ax) + L[i11 + c] * ax) * ay;
}

/** Soft shadow masks at output resolution: polygons projected along the light onto a plane. */
function shadowMask(W: number, H: number, cam: Camera, polys: { pts: V3[]; alpha: number }[], y0: number, ld: V3, r: number) {
  const { g } = canvas(W, H);
  g.fillStyle = '#000';
  for (const p of polys) {
    g.globalAlpha = Math.min(1, Math.max(0, p.alpha));
    g.beginPath();
    p.pts.forEach((q, i) => {
      const k = (q[1] - y0) / ld[1];
      const s = cam.project([q[0] - ld[0] * k, y0, q[2] - ld[2] * k]);
      if (i === 0) g.moveTo(s[0], s[1]); else g.lineTo(s[0], s[1]);
    });
    g.closePath(); g.fill();
  }
  const d = g.getImageData(0, 0, W, H).data as Uint8ClampedArray;
  const m = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) m[i] = d[i * 4 + 3] / 255;
  return blur(m, W, H, r);
}

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const set = context.inputs.spreads as unknown as SpreadSet;
  const st = context.inputs.state as unknown as FlipState;
  const W = P.width, H = P.height, SS = Math.max(1, Math.min(4, P.ss));
  const file = `${P.out}/${context.nodeId}.${String(st.frame).padStart(4, '0')}.png`;
  if (!st.needsBook) {
    const { cv } = canvas(2, 2);
    context.outputs.image.set(savePng(cv, file) as ImageRef);
    return;
  }
  const tex: Tex[] = [];
  for (const p of set.pages) tex.push(...(await pageTex(p.file, p.cover)));

  const ld = norm([-0.5, 0.85, 0.32]);
  const cam = new Camera(st.cam, W, H);
  const geo = buildBook(set, st.turns, { thick: P.thick, dip: P.dip, bend: P.bend, nu: Math.max(4, P.strips), nv: 6 });
  const R = new Raster(W * SS, H * SS);
  for (const g of geo.grids) drawGrid(R, cam, g, ld, SS);

  const r = Math.max(2, Math.round(W * 0.012));
  const pageM = shadowMask(W, H, cam, geo.shadows.map((s) => ({ pts: s.pts, alpha: 0.75 * Math.exp(-(s.h - geo.hMean) / 16) })), geo.hMean, ld, r);
  const foot = geo.footprint.map((pts) => ({ pts, alpha: 0.5 }));
  const groundM = shadowMask(W, H, cam, [...foot, ...geo.shadows.map((s) => ({ pts: s.pts, alpha: 0.45 * Math.exp(-s.h / 18) }))], 0, ld, r * 2);
  const contact = shadowMask(W, H, cam, foot.map((f) => ({ ...f, alpha: 0.6 })), 0, ld, Math.max(1, Math.round(r * 0.35)));

  const [gL, gC, gh] = String(P.ground).split(',').map(parseFloat);
  const G = lch(gL, gC, gh);
  const edge = lch(0.9, 0.006, 85);
  const { cv, g } = canvas(W, H);
  const img = g.createImageData(W, H);
  const out = img.data as Uint8ClampedArray;
  const s3 = new Float32Array(3), n = SS * SS;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      const vx = x / W - 0.5, vy = y / H - 0.45;
      const gr = G[0] * (1 - 0.07 * (vx * vx + vy * vy) * 2) * (1 - 0.32 * groundM[p] - 0.25 * contact[p]) + (hash1(x * 12.9898 + y * 78.233) - 0.5) * 0.006;
      let aL = 0, aA = 0, aB = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const i = (y * SS + sy) * R.W + x * SS + sx, id = R.id[i];
        if (id < 0) { aL += gr; aA += G[1]; aB += G[2]; continue; }
        const sh = R.stat[i] ? 1 - P.shadow * pageM[p] : 1;
        if (id === EDGE) {
          const lines = 0.985 + 0.015 * Math.sin(R.V[i] * 160);
          aL += edge[0] * R.S[i] * sh * lines * (0.9 + 0.1 * R.V[i]); aA += edge[1]; aB += edge[2];
          continue;
        }
        sample(tex[id], R.U[i], R.V[i], s3);
        aL += s3[0] * R.S[i] * sh; aA += s3[1]; aB += s3[2];
      }
      labToRgb8(aL / n, aA / n, aB / n, out, p * 4);
      out[p * 4 + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  context.outputs.image.set(savePng(cv, file) as ImageRef);
}
