// still-crop: Crop by fractions of the frame and straighten by a few degrees. The defaults keep the whole frame.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Still Crop and Level',
  icon: 'Image',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'any' },
  },
  outputs: {
    image: { kind: 'data', type: 'any' },
    preview: { kind: 'data', type: 'image' },
  },
  props: {
    x0: { type: 'float', default: 0, label: 'Left (share of width)' },
    y0: { type: 'float', default: 0, label: 'Top (share of height)' },
    x1: { type: 'float', default: 1, label: 'Right' },
    y1: { type: 'float', default: 1, label: 'Bottom' },
    level: { type: 'float', default: 0, label: 'Straighten (degrees)' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder for intermediates (default renders/still-cache)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image) return;
  const r = (await runStage('still_crop', {
    level: P.level,
    cache_dir: P.cacheDir,
    box: [P.x0, P.y0, P.x1, P.y1],
    image: context.inputs.image,
  })) as any;
  context.outputs.image.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
}
