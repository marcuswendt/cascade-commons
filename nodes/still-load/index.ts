// still-load: Load one still as float sRGB with its orientation applied once. HEIC through pillow-heif, or macOS sips when that is missing. Relative paths resolve against `base`.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Still Load (JPEG, PNG, TIFF, HEIC)',
  icon: 'Image',
  runsOn: 'server',
  inputs: {
  },
  outputs: {
    image: { kind: 'data', type: 'any' },
    preview: { kind: 'data', type: 'image' },
  },
  props: {
    src: { type: 'string', default: '', label: 'Image path' },
    base: { type: 'string', default: '', label: 'Folder that relative paths resolve against' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder for intermediates (default renders/still-cache)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!P.src) return;
  const r = (await runStage('still_load', {
    src: P.src,
    base: P.base,
    cache_dir: P.cacheDir,
  })) as any;
  context.outputs.image.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
}
