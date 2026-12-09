// image-sample-ink — GENERAL: the colour of the ink (type, linework) inside a box of an image.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Image Sample Ink',
  description: 'Measures the colour of ink inside a box: the median of the pixels whose lightness differs most from the box median (the top `share`), plus the paper colour. Use it to read a printed or previewed type colour off a page render.',
  category: 'data',
  tags: ['colour', 'sample', 'measure', 'ink', 'type'],
  icon: 'Sparkles',
  runsOn: 'server',
  inputs: { image: { kind: 'data', type: 'image', description: 'Image to sample.' } },
  outputs: {
    hex: { kind: 'data', type: 'string', description: 'Ink colour as #rrggbb.' },
    report: { kind: 'data', type: 'string', description: 'Json: ink, paper, pixel count, box.' },
  },
  props: {
    box: { type: 'string', default: '0,0,1,1', label: 'Box x0,y0,x1,y1 (shares)', description: 'Region to sample, as shares of width and height.' },
    share: { type: 'float', default: 0.03, label: 'Ink share', description: 'Share of the box\'s pixels counted as ink (those furthest from the median lightness).' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const image = context.inputs.image;
  if (!image) return;
  const r = (await runStage('image_sample_ink', { ...context.props, image })) as { hex: string; report: string };
  context.outputs.hex.set(r.hex);
  context.outputs.report.set(r.report);
}
