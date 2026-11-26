// upres: the master upres node. Upscale to an exact print size with a choice of engine, then an exact resize to width x height. Engines: off (plain resize) | realesrgan (local, free) | gigapixel (Topaz Gigapixel CLI, local, free) | magnific (hosted, COSTS MONEY, MAGNIFIC_KEY) | topaz (Topaz Image API, COSTS CREDITS, TOPAZ_API_KEY). Paid engines only call when `enabled` is on AND `approve` equals the code in the report; until then a plain resize passes through. Raw engine output is cached by image and settings, so a re-cook is free. The engine nodes upres-magnific and upres-topaz are presets of this stage with their own controls; image-superres and image-upscale-topaz are older spellings kept for existing graphs (see aliases in cascade.json). Stage: runtime/print_stages.py image_upres.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Upres',
  description: 'Raises an image to an exact print size with a choice of engine (plain resize, Real-ESRGAN, Gigapixel, Magnific or Topaz). Paid engines only run when enabled and approved with the code from the report.',
  category: 'upscale',
  tags: ['upscale', 'superres', 'enlarge', 'resolution', 'print', 'magnific', 'topaz', 'gigapixel', 'realesrgan'],
  icon: 'Maximize2',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'any', description: 'Image to enlarge: a still-pipeline image handle (from still-load or another still/image node) or a native image reference.' },
  },
  outputs: {
    image: { kind: 'data', type: 'object', description: 'The enlarged image as a still-pipeline image handle, exactly width x height pixels.' },
    preview: { kind: 'data', type: 'image', description: 'Small preview of the result for the viewer.' },
    report: { kind: 'data', type: 'string', description: 'What ran, the sizes, and the approval code a paid engine needs.' },
  },
  props: {
    engine: {
      type: 'string', default: 'off', label: 'Engine', control: 'select',
      description: 'Which upscaler to use: off is a plain resize, realesrgan and gigapixel run locally for free, magnific and topaz are paid hosted services.',
      options: [
        { value: 'off', label: 'Off (plain resize)' },
        { value: 'realesrgan', label: 'Real-ESRGAN x2 (local, free)' },
        { value: 'gigapixel', label: 'Gigapixel (local, free)' },
        { value: 'magnific', label: 'Magnific (costs money)' },
        { value: 'topaz', label: 'Topaz API (costs credits)' },
      ],
    },
    width: { type: 'int', default: 9933, label: 'Final width (px)', description: 'Final width in pixels; the engine output is resized to exactly this.' },
    height: { type: 'int', default: 0, label: 'Final height (px), 0 = keep aspect', description: 'Final height in pixels; 0 keeps the aspect ratio of the input.' },
    scale: { type: 'string', default: '', label: 'Engine scale, e.g. 2x (empty = smallest that reaches width)', description: 'Scale factor asked of the engine, such as 2x or 4x; empty picks the smallest that reaches the final width.' },
    enabled: { type: 'bool', default: false, label: 'Enabled (paid engines)', description: 'Master switch for the paid engines (magnific, topaz); off passes a plain resize through.' },
    approve: { type: 'string', default: '', label: 'Approve (code from the report)', description: 'Approval code printed in the report for this image and settings; a paid engine only calls when it matches.' },
    background: { type: 'string', default: 'ffffff', label: 'Flatten transparency over (hex)', description: 'Hex colour (without #) that transparent pixels are flattened over before upscaling.' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder (default renders/still-cache)', description: 'Folder for engine outputs, keyed by image and settings; empty uses renders/still-cache in the project.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image) return;
  const r = (await runStage('image_upres', {
    engine: P.engine,
    width: P.width,
    height: P.height,
    scale: P.scale,
    enabled: P.enabled,
    approve: P.approve,
    background: P.background,
    cache_dir: P.cacheDir,
    image: context.inputs.image,
  })) as any;
  context.outputs.image.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
  context.outputs.report.set(r.report ?? '');
}
