// still-upscale: Resize a still to a print size in float (Lanczos up, area down). Height 0 keeps the aspect ratio.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Still Upscale',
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
    width: { type: 'int', default: 7087, label: 'Width (px)' },
    height: { type: 'int', default: 5315, label: 'Height (px), 0 = keep aspect' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder for intermediates (default renders/still-cache)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image) return;
  const r = (await runStage('still_upscale', {
    width: P.width,
    height: P.height,
    cache_dir: P.cacheDir,
    image: context.inputs.image,
  })) as any;
  context.outputs.image.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
}
