// nc-header — New Conditions website header mock: centred wordmark, Human First as a plotted
// second line, plotted intro, then the secondary lines in the handwritten face or plain type.
// Reproduces the staging site's #plot filter and scanline mask so the mock reads like the site.
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'New Conditions Header',
  icon: 'Type',
  runsOn: 'server',
  inputs: {},
  outputs: {
    image: { kind: 'data', type: 'image' },
  },
  props: {
    variant: { type: 'string', default: 'hand', label: 'Secondary lines: hand or plain' },
    scale: { type: 'int', default: 2, label: 'Pixel scale' },
    height: { type: 'int', default: 560, label: 'Height (css px)' },
    seed: { type: 'int', default: 1, label: 'Seed' },
    out: { type: 'string', default: '', label: 'Output file (default renders/nc-header/header-<variant>.png)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const result = (await runStage('nc_header', { ...context.props })) as { image: ImageRef };
  context.outputs.image.set(result.image);
}
