// ntl-look-details — the street details as the look tests show them (P371, 16 Nov 2026). Takes the
// keyed details from ntl-details and, in the look renders only:
// - street name plates become plain plates: the "London Borough of Hackney" line and its rule are
//   painted out in the plate's own colour, the red postcode goes to the plate's black ink
// - the borough-arms fragments (bells, tower over waves, mulberry tree) are swapped for plain plates
// - every other red (OPEN neon, 24 HRS, the theatre neon, the Maltese cross) turns to a non-red hue
// Same list, same order, same kinds apart from the swaps, so the details layer places them as in v2.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { canvas, exists, loadImage, savePng } from '../../lib/plotter-kit';
import { labToRgb8, rgb8ToLab } from '../../lib/nc-flip-colour';
import type { Detail } from '../../lib/ntl-tunnel-v2';

export const definition = {
  apiVersion: 1,
  label: 'NTL Look Details',
  icon: 'Eraser',
  runsOn: 'server',
  inputs: { details: { kind: 'data', type: 'any' } },
  outputs: { details: { kind: 'data', type: 'any' } },
  props: {
    hue: { type: 'float', default: 205, label: 'Reds turn to (OKLCH hue)' },
    arms: { type: 'string', default: 'heraldry-bells-roundel, heraldry-tower-over-waves, heraldry-mulberry-tree', label: 'Borough-arms details swapped for plain plates' },
    band: { type: 'string', default: '0.17, 0.43', label: 'Plate band painted out (top, bottom, x height)' },
    out: { type: 'string', default: 'renders/nike-ntl-tunnel/_lookdetails', label: 'Cache folder' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const details = (context.inputs.details ?? []) as Detail[];
  const arms = new Set(String(P.arms).split(',').map((s) => s.trim()).filter(Boolean));
  const tag = `h${Math.round(P.hue)}-${String(P.band).replace(/[^0-9]+/g, '_')}`;
  const plates: Detail[] = [];
  const out: Detail[] = [];
  for (const d of details) {
    const name = d.tex.split('/').pop()!.replace(/\.png$/, '');
    const isPlate = d.kind === 'plate' || /^plate-/.test(d.slug);
    const rel = `${P.out}/${name}.${isPlate ? 'plain' : 'nored'}.${tag}.png`;
    if (!exists(rel)) await recolour(d.tex, rel, isPlate, P);
    const nd: Detail = { ...d, tex: rel };
    if (isPlate) plates.push(nd);
    out.push(nd);
  }
  let k = 0;
  const swapped = out.map((d) => (arms.has(d.slug) && plates.length ? { ...plates[k++ % plates.length], slug: `${d.slug}->plain-plate` } : d));
  context.outputs.details.set(swapped);
}

type Props = NodeExecutionContext<typeof definition>['props'];

async function recolour(src: string, rel: string, plate: boolean, P: Props) {
  const img = await loadImage(src);
  const W = img.width, H = img.height;
  const { cv, g } = canvas(W, H);
  g.drawImage(img, 0, 0);
  if (plate) {
    // paint the borough line out in the plate's own colour, sampled left of the street name
    const px = g.getImageData(Math.round(W * 0.1), Math.round(H * 0.3), 1, 1).data;
    const [b0, b1] = String(P.band).split(',').map(Number);
    g.fillStyle = `rgb(${px[0]},${px[1]},${px[2]})`;
    g.fillRect(W * 0.07, H * b0, W * 0.86, H * (b1 - b0));
  }
  const data = g.getImageData(0, 0, W, H);
  const d = data.data as Uint8ClampedArray;
  const lab = new Float32Array(3);
  const h = (P.hue * Math.PI) / 180;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] < 40 || d[i] <= d[i + 2]) continue; // only red-dominant pixels can be red
    rgb8ToLab(d[i], d[i + 1], d[i + 2], lab, 0);
    const C = Math.hypot(lab[1], lab[2]);
    if (C < 0.06) continue;
    let hue = (Math.atan2(lab[2], lab[1]) * 180) / Math.PI;
    if (hue < 0) hue += 360;
    if (!(hue > 340 || hue < 50)) continue;
    if (plate) labToRgb8(Math.min(lab[0], 0.2), 0, 0, d, i); // the postcode in the plate's black
    else labToRgb8(lab[0], C * Math.cos(h), C * Math.sin(h), d, i);
  }
  g.putImageData(data, 0, 0);
  savePng(cv, rel);
}
