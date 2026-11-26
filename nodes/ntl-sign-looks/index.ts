// ntl-sign-looks — v2 of the Mare Street tunnel (P371, 16 Nov 2026): every graded sign gets more than
// one look, so repeats don't read and the street can go solid. The type itself is never redrawn:
// - glow variants: the graded PNG with its hue turned inside the blue grade (OKLab a/b rotation)
// - fill: the letter cores as flat, full-saturation colour on transparent (solid letters)
// - block: a lit lightbox, the panel one flat colour with the letters knocked out dark
// The letter mask comes from the rebuilt glowing PNG (its cores are bright, its halos dim), at the
// source resolution so huge crops stay sharp. Cached in renders/nike-ntl-tunnel/_looks.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { canvas, exists, loadImage, savePng } from '../../lib/plotter-kit';
import { labToRgb8, rgb8ToLab } from '../../lib/nc-flip-colour';
import { hashN, type RouteSign } from '../../lib/ntl-tunnel';
import { parseList, parseNums, type LookSign } from '../../lib/ntl-tunnel-v2';

export const definition = {
  apiVersion: 1,
  label: 'NTL Sign Looks',
  description: 'Makes extra looks for each graded sign: hue-turned glow variants, solid flat-fill letters and a lit lightbox block; results are cached.',
  category: 'project',
  tags: ['ntl', 'signs', 'looks', 'variants'],
  icon: 'Layers',
  runsOn: 'server',
  inputs: { route: { kind: 'data', type: 'array', description: 'Graded route signs (from NTL Sign Grade).' } },
  outputs: { route: { kind: 'data', type: 'array', description: 'Graded signs with their looks (glow variants, fill, block, colour).' } },
  props: {
    turns: { type: 'string', default: '-20, 24', label: 'Glow variants: hue turns inside the grade (degrees)', description: 'Comma-separated hue rotations in degrees, one glow variant each.' },
    colours: { type: 'string', default: '#2440ff, #00a6ff, #7a36ff, #eef3ff, #00d6c4, #3a1cff', label: 'Solid colours (flat fills and lightbox panels)', description: 'Comma-separated hex colours; each sign picks one for its fill and block looks.' },
    ink: { type: 'string', default: '#04050c', label: 'Knock-out ink (letters on a lightbox)', description: 'Hex colour of the letters knocked out of a lightbox block.' },
    core0: { type: 'float', default: 0.47, label: 'Letter mask starts (brightest channel, 0..1)', description: 'Brightest-channel level (0 to 1) where the letter mask begins.' },
    core1: { type: 'float', default: 0.57, label: 'Letter mask full', description: 'Brightest-channel level (0 to 1) where the letter mask is fully on.' },
    width: { type: 'int', default: 2400, label: 'Solid texture width (px)', description: 'Width in pixels of the fill and block textures (never larger than the source).' },
    out: { type: 'string', default: 'renders/nike-ntl-tunnel/_looks', label: 'Cache folder', description: 'Folder the look PNGs are cached in.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const route = (context.inputs.route ?? []) as RouteSign[];
  const turns = parseNums(P.turns);
  const colours = parseList(P.colours);
  const out: LookSign[] = [];
  for (const s of route) {
    if (!s.graded) continue;
    const dir = s.png.split('/').slice(-2, -1)[0] ?? '';
    const src = dir && dir !== 'svg' ? `.${dir}` : '';
    const glow = [s.graded];
    for (const deg of turns) {
      const rel = `${P.out}/${s.slug}${src}.glow${Math.round(deg)}.png`;
      if (!exists(rel)) await turn(s.graded, deg, rel);
      glow.push(rel);
    }
    const colour = colours[Math.floor(hashN(s.order + 5, 41) * colours.length) % colours.length];
    let fill: string | null = null, block: string | null = null;
    if (!s.accent) {
      const tag = `${Math.round(P.core0 * 100)}-${Math.round(P.core1 * 100)}-${colour.replace('#', '')}`;
      fill = `${P.out}/${s.slug}${src}.fill.${tag}.png`;
      block = `${P.out}/${s.slug}${src}.block.${tag}.png`;
      if (!exists(fill) || !exists(block)) await solids(s.png, colour, fill, block, P);
    }
    out.push({ ...s, looks: { glow, fill, block, colour } });
  }
  context.outputs.route.set(out);
}

type Props = NodeExecutionContext<typeof definition>['props'];

async function turn(rel: string, deg: number, outRel: string) {
  const img = await loadImage(rel);
  const { cv, g } = canvas(img.width, img.height);
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, img.width, img.height);
  const d = data.data as Uint8ClampedArray;
  const lab = new Float32Array(3);
  const c = Math.cos((deg * Math.PI) / 180), sn = Math.sin((deg * Math.PI) / 180);
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] + d[i + 1] + d[i + 2] === 0) continue;
    rgb8ToLab(d[i], d[i + 1], d[i + 2], lab, 0);
    labToRgb8(lab[0], lab[1] * c - lab[2] * sn, lab[1] * sn + lab[2] * c, d, i);
  }
  g.putImageData(data, 0, 0);
  savePng(cv, outRel);
}

const hexRgb = (h: string) => {
  const v = parseInt(h.replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};

async function solids(png: string, colour: string, fillRel: string, blockRel: string, P: Props) {
  const img = await loadImage(png);
  const W = Math.min(img.width, Math.max(64, P.width));
  const H = Math.round((img.height * W) / img.width);
  const { g } = canvas(W, H);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, W, H);
  const src = g.getImageData(0, 0, W, H).data as Uint8ClampedArray;
  const [cr, cg, cb] = hexRgb(colour);
  const [ir, ig, ib] = hexRgb(P.ink);
  const f = canvas(W, H), b = canvas(W, H);
  const fd = f.g.createImageData(W, H), bd = b.g.createImageData(W, H);
  const F = fd.data as Uint8ClampedArray, B = bd.data as Uint8ClampedArray;
  const k0 = P.core0 * 255, k1 = P.core1 * 255;
  for (let i = 0; i < src.length; i += 4) {
    const m = Math.max(src[i], src[i + 1], src[i + 2]);
    const t = Math.min(1, Math.max(0, (m - k0) / (k1 - k0)));
    const a = t * t * (3 - 2 * t);
    F[i] = cr; F[i + 1] = cg; F[i + 2] = cb; F[i + 3] = Math.round(a * 255);
    B[i] = cr + (ir - cr) * a; B[i + 1] = cg + (ig - cg) * a; B[i + 2] = cb + (ib - cb) * a; B[i + 3] = 255;
  }
  f.g.putImageData(fd, 0, 0);
  b.g.putImageData(bd, 0, 0);
  savePng(f.cv, fillRel);
  savePng(b.cv, blockRel);
}
