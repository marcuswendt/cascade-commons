// pen-paper — the sheet: paper ground (kit paperSheet: mottle, tooth, vignette) with up to three
// transparent ink layers laid on it, fitted and centred inside a margin. Layers print in order
// (a, b, c), so pen colours overlap like passes on a plotter. Works with the plotter node's marks
// (Jack Grafton's plotter tool) and with pen-strokes.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { paperSheet } from '@field/cascade-kit/paper';
import { readImage, surface, writeImage } from 'cascade/image';
import { refPath, type Ctx } from '../../lib/plotter-pure';

export const definition = {
  apiVersion: 1,
  label: 'Pen Paper',
  icon: 'Layers',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {
    a: { kind: 'data', type: 'image' },
    b: { kind: 'data', type: 'image' },
    c: { kind: 'data', type: 'image' },
  },
  outputs: { image: { kind: 'data', type: 'image' } },
  props: {
    width: { type: 'int', default: 1080, label: 'Width (px)' },
    height: { type: 'int', default: 1350, label: 'Height (px)' },
    paper: { type: 'string', default: '#efece3', label: 'Paper (hex)' },
    grain: { type: 'float', default: 0.5, label: 'Paper grain' },
    margin: { type: 'float', default: 0.06, label: 'Margin (fraction of width)' },
    fit: { type: 'string', control: 'select', options: ['contain', 'stretch'], default: 'contain', label: 'Layer fit' },
    seed: { type: 'float', default: 0, label: 'Paper grain offset' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const s = surface(P.width, P.height);
  const g = s.context as Ctx;
  paperSheet(g, P.width, P.height, P.paper, P.grain, P.seed);
  const m = P.margin * P.width;
  for (const port of ['a', 'b', 'c'] as const) {
    const ref = context.inputs[port];
    if (!refPath(ref)) continue;
    const img = await readImage(context, refPath(ref));
    let dx = 0, dy = 0, dw = P.width, dh = P.height;
    if (P.fit === 'contain') {
      const k = Math.min((P.width - 2 * m) / img.width, (P.height - 2 * m) / img.height);
      dw = img.width * k; dh = img.height * k; dx = (P.width - dw) / 2; dy = (P.height - dh) / 2;
    }
    g.imageSmoothingEnabled = true;
    g.drawImage(img, dx, dy, dw, dh);
  }
  context.outputs.image.set(await writeImage(context, s.canvas, `${context.nodeId}.png`));
}
