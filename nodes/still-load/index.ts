// still-load: Load one still as float sRGB with its orientation applied once. HEIC through pillow-heif, or macOS sips when that is missing. Relative paths resolve against `base`.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Still Load (JPEG, PNG, TIFF, HEIC)',
  description: 'Loads one JPEG, PNG, TIFF or HEIC photo into the float still pipeline with its orientation applied once. HEIC needs pillow-heif or macOS sips. Kept because the core cascade.image.Image node rejects .tif and .heic; use Image for PNG and JPEG.',
  category: 'load',
  tags: ['photo', 'heic', 'jpeg', 'tiff', 'orientation', 'exif', 'still pipeline', 'float'],
  icon: 'Image',
  runsOn: 'server',
  inputs: {
  },
  outputs: {
    image: { kind: 'data', type: 'object', description: 'Still-pipeline image handle (float32 sRGB array on disk, with size and preview) for the other still-* nodes.' },
    preview: { kind: 'data', type: 'image', description: 'PNG preview of the loaded photo.' },
  },
  props: {
    src: { type: 'string', default: '', label: 'Image path', description: 'Photo file, absolute or relative to Base. Empty does nothing.' },
    base: { type: 'string', default: '', label: 'Folder that relative paths resolve against', description: 'Folder that a relative Image path resolves against; empty = the project.' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder for intermediates (default renders/still-cache)', description: 'Folder for cached intermediates; empty = renders/still-cache.' },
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
