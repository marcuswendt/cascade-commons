// still-crop: Crop by fractions of the frame and straighten by a few degrees. The defaults keep the whole frame.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Still Crop and Level',
  description: 'Crops a still by fractions of the frame and straightens it by a few degrees. For native images prefer the core Crop node; this one works on still-pipeline handles. Kept because still handles are float and are not native images, so cascade.image.Crop (units, rotate) cannot take them.',
  category: 'adjust',
  tags: ['crop', 'straighten', 'level', 'rotate', 'trim'],
  icon: 'Image',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'any', description: 'Image to crop: a still-pipeline image handle or a native image reference.' },
  },
  outputs: {
    image: { kind: 'data', type: 'object', description: 'The cropped image as a still-pipeline image handle.' },
    preview: { kind: 'data', type: 'image', description: 'Small preview of the result for the viewer.' },
  },
  props: {
    x0: { type: 'float', default: 0, label: 'Left (share of width)', description: 'Left edge of the crop as a fraction 0 to 1 of the width.' },
    y0: { type: 'float', default: 0, label: 'Top (share of height)', description: 'Top edge of the crop as a fraction 0 to 1 of the height.' },
    x1: { type: 'float', default: 1, label: 'Right', description: 'Right edge of the crop as a fraction 0 to 1 of the width.' },
    y1: { type: 'float', default: 1, label: 'Bottom', description: 'Bottom edge of the crop as a fraction 0 to 1 of the height.' },
    level: { type: 'float', default: 0, label: 'Straighten (degrees)', description: 'Rotation in degrees to level the horizon; positive turns clockwise.' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder for intermediates (default renders/still-cache)', description: 'Folder for intermediate files; empty uses renders/still-cache in the project.' },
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
