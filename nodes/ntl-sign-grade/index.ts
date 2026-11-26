// ntl-sign-grade — one cool blue grade for the tunnel's signs, and true colour for the rare glare
// accent (red is rationed this way in the Mare Street reference). Per pixel in OKLab: the #050505
// ground is keyed to black so the signs add as light; lightness is kept, so the glow falloff survives;
// hue is pulled into a blue band per sign, while a sign's own colours stay distinct inside that band
// (orange and green lettering on one sign become two different blues, not one); near-white stays a
// cool white. Graded copies are cached in renders/nike-ntl-tunnel/_signs, keyed by the settings.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { canvas, exists, loadImage, savePng } from '../../lib/plotter-kit';
import { labToRgb8, rgb8ToLab } from '../../lib/nc-flip-colour';
import { hashN, type RouteSign } from '../../lib/ntl-tunnel';

export const definition = {
  apiVersion: 1,
  label: 'NTL Sign Grade',
  description: 'Grades each route sign PNG into one cool blue band keyed to black, keeping true colour for the glare accents; graded copies are cached.',
  category: 'project',
  tags: ['ntl', 'grade', 'signs', 'colour'],
  icon: 'Palette',
  runsOn: 'server',
  inputs: { route: { kind: 'data', type: 'array', description: 'Route signs in street order (from NTL Sign Route).' } },
  outputs: { route: { kind: 'data', type: 'array', description: 'The same signs with an accent flag and the path of the graded texture.' } },
  props: {
    hue: { type: 'float', default: 250, label: 'Blue grade hue (OKLCH degrees)', description: 'Centre hue of the blue grade, in OKLCH degrees.' },
    hueSpread: { type: 'float', default: 14, label: 'Hue drift between signs (±degrees)', description: 'Per-sign random hue shift in degrees, plus or minus.' },
    keepApart: { type: 'float', default: 26, label: 'Keep a sign’s own colours apart (±degrees inside the band)', description: 'How far in degrees a sign’s different source colours are spread inside the band.' },
    chroma: { type: 'float', default: 0.15, label: 'Grade chroma', description: 'Saturation (OKLCH chroma) of the graded colour.' },
    black: { type: 'float', default: 0.14, label: 'Black level keyed out (OKLab L of the #050505 ground)', description: 'OKLab lightness treated as black and keyed out, 0 to 1.' },
    accents: { type: 'string', default: 'facing-heaven', label: 'Glare accents, true colour (slugs)', description: 'Comma-separated sign slugs kept in true colour as glare accents.' },
    width: { type: 'int', default: 1200, label: 'Texture width (px; 1200 = 50% of the 2400 sources)', description: 'Width in pixels of the graded texture (never larger than the source, min 64).' },
    out: { type: 'string', default: 'renders/nike-ntl-tunnel/_signs', label: 'Cache folder', description: 'Folder the graded PNGs are cached in, keyed by the settings.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const accents = new Set(String(P.accents).split(',').map((s) => s.trim()).filter(Boolean));
  const route = (context.inputs.route ?? []) as RouteSign[];
  const key = [P.hue, P.hueSpread, P.keepApart, P.chroma, P.black, P.width].map((v) => Math.round(Number(v) * 1000)).join('-');
  const out: RouteSign[] = [];
  for (const s of route) {
    const accent = accents.has(s.slug);
    // a sign from another folder (svg2) gets its own cache name; svg/ keeps v1's names
    const dir = s.png.split('/').slice(-2, -1)[0] ?? '';
    const src = dir && dir !== 'svg' ? `.${dir}` : '';
    const rel = `${P.out}/${s.slug}${src}.${accent ? 'true' : 'blue'}.${key}.png`;
    if (!exists(rel)) await grade(s, accent, rel, P);
    out.push({ ...s, accent, graded: rel });
  }
  context.outputs.route.set(out);
}

type Props = NodeExecutionContext<typeof definition>['props'];

async function grade(s: RouteSign, accent: boolean, rel: string, P: Props) {
  const img = await loadImage(s.png);
  const W = Math.min(img.width, Math.max(64, P.width));
  const H = Math.round((img.height * W) / img.width);
  const { cv, g } = canvas(W, H);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, W, H);
  const data = g.getImageData(0, 0, W, H);
  const d = data.data as Uint8ClampedArray;
  const lab = new Float32Array(3);
  const signHue = P.hue + (hashN(s.order + 1, 31) * 2 - 1) * P.hueSpread;
  const k0 = P.black;
  for (let i = 0; i < d.length; i += 4) {
    rgb8ToLab(d[i], d[i + 1], d[i + 2], lab, 0);
    const L = Math.max(0, (lab[0] - k0) / (1 - k0));
    if (L <= 0.002) { d[i] = d[i + 1] = d[i + 2] = 0; d[i + 3] = 255; continue; }
    const a = lab[1], b = lab[2];
    const C = Math.hypot(a, b);
    if (accent) {
      // true colour, keyed: same hue, chroma eased down with the keyed lightness so halos stay clean
      const k = L / Math.max(1e-4, lab[0]);
      labToRgb8(L, a * Math.min(1, k * 1.15), b * Math.min(1, k * 1.15), d, i);
    } else {
      const hIn = Math.atan2(b, a);
      const coloured = Math.min(1, C / 0.06);
      // a sign's own hues map to different blues: warm -> lighter cyan side, cool -> violet side
      const h = ((signHue + P.keepApart * Math.sin(hIn - 0.6) * coloured) * Math.PI) / 180;
      // chroma: saturated in the mids, cooling to white in the hot core, capped to stay in gamut
      const core = 1 - 0.75 * sstep(0.78, 1, L);
      const gamut = Math.min(1, (1.02 - L) / 0.4);
      const Cout = (0.035 + P.chroma * (0.35 + 0.65 * coloured)) * core * Math.max(0.25, gamut);
      labToRgb8(L, Cout * Math.cos(h), Cout * Math.sin(h), d, i);
    }
    d[i + 3] = 255;
  }
  g.putImageData(data, 0, 0);
  savePng(cv, rel);
}

function sstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
