// nc-header — New Conditions website header mock: centred wordmark, Human First as a plotted
// second line, plotted intro, then the secondary lines in the handwritten face or plain type.
// Reproduces the staging site's #plot filter and scanline mask so the mock reads like the site.
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'New Conditions Header',
  description: 'Renders a mock of the New Conditions website header: wordmark, plotted Human First line and intro, then the secondary lines. Fetches fonts from the web on first run.',
  category: 'project',
  tags: ['nc', 'header', 'website', 'mockup'],
  icon: 'Type',
  runsOn: 'server',
  inputs: {},
  outputs: {
    image: { kind: 'data', type: 'image', description: 'The rendered header mock as a PNG.' },
  },
  props: {
    variant: { type: 'string', default: 'hand', label: 'Secondary lines: hand or plain', description: "Face for the secondary lines: 'hand' uses the handwritten face, 'plain' uses plain type." },
    scale: { type: 'int', default: 2, label: 'Pixel scale', description: 'Pixels per css px; the image is 1440 × height times this.' },
    height: { type: 'int', default: 560, label: 'Height (css px)', description: 'Header height in css px (width is fixed at 1440).' },
    seed: { type: 'int', default: 1, label: 'Seed', description: 'Random seed for the plotted-line wobble.' },
    out: { type: 'string', default: '', label: 'Output file (default renders/nc-header/header-<variant>.png)', description: 'Output PNG path relative to the project; empty uses renders/nc-header/header-<variant>.png.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const result = (await runStage('nc_header', { ...context.props })) as { image: ImageRef };
  context.outputs.image.set(result.image);
}
