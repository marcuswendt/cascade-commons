// image-upscale-topaz: Topaz Image API upscale to a print size, then an exact resize to width x height. COSTS CREDITS (1 up to 24 MP output, more above), so it only calls the API when `enabled` is on AND `approve` equals the code in the report for this image and these settings; otherwise it passes a plain Lanczos resize and reports the code. The sync API caps output at 96 MP: a larger final size is asked of Topaz at 96 MP and finished by resize. Cached by image and settings, so a re-cook is free. Key TOPAZ_API_KEY (environment, project .env, or the shared commons/.env). Magnific is the other hosted engine: Image Superres.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Image Upscale (Topaz, costs credits)',
  description: 'Deprecated, use Upres: Topaz. Topaz Image API upscale to an exact size; costs credits and only runs when enabled and approved. Kept so existing graphs keep their approval codes and caches.',
  category: 'upscale',
  tags: ['deprecated', 'upscale', 'topaz', 'paid'],
  icon: 'Maximize2',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'any', description: 'Image to enlarge: a still-pipeline image handle or a native image reference.' },
  },
  outputs: {
    image: { kind: 'data', type: 'object', description: 'The enlarged image as a still-pipeline image handle, exactly width x height pixels.' },
    preview: { kind: 'data', type: 'image', description: 'Small preview of the result for the viewer.' },
    report: { kind: 'data', type: 'string', description: 'What ran, the sizes, and the approval code the paid call needs.' },
  },
  props: {
    enabled: { type: 'bool', default: false, label: 'Enabled (paid call)', description: 'Allows the paid Topaz API call; off passes a plain resize through.' },
    approve: { type: 'string', default: '', label: 'Approve (code from the report)', description: 'Approval code printed in the report for this image and settings; the call only happens when it matches.' },
    width: { type: 'int', default: 9933, label: 'Final width (px)', description: 'Final width in pixels; the Topaz output is resized to exactly this.' },
    height: { type: 'int', default: 0, label: 'Final height (px), 0 = keep aspect', description: 'Final height in pixels; 0 keeps the aspect ratio of the input.' },
    model: { type: 'string', default: '', label: 'Topaz model (empty = Autopilot)', description: 'Topaz model name; empty lets Topaz Autopilot choose.' },
    background: { type: 'string', default: 'ffffff', label: 'Flatten transparency over (hex)', description: 'Hex colour (without #) that transparent pixels are flattened over before upscaling.' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder (default renders/still-cache)', description: 'Folder for the Topaz result, keyed by image and settings; empty uses renders/still-cache in the project.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image) return;
  const r = (await runStage('image_upscale_topaz', {
    enabled: P.enabled,
    approve: P.approve,
    width: P.width,
    height: P.height,
    model: P.model,
    background: P.background,
    cache_dir: P.cacheDir,
    image: context.inputs.image,
  })) as any;
  context.outputs.image.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
  context.outputs.report.set(r.report ?? '');
}
