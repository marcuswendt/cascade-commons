// image-superres: general super-resolution, then a resize to a print size. Engines: off (plain resize) | realesrgan (Real-ESRGAN x2plus, free, local, run under a torch Python) | magnific (hosted, COSTS MONEY, OFF by default: only calls the API when `approve` equals the code in the report; key MAGNIFIC_KEY from commons/.env). Lifted from cloud-plots photo-superres / uprez.py / magnific.py.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Image Superres',
  description: 'Deprecated, use Upres. Super-resolution then an exact resize to a print size, with Real-ESRGAN (free, local) or Magnific (costs money, needs an approval code). Kept for existing graphs.',
  category: 'upscale',
  tags: ['deprecated', 'upscale', 'superres', 'realesrgan', 'magnific'],
  icon: 'Maximize2',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'any', description: 'Image to enlarge: a still-pipeline image handle or a native image reference.' },
  },
  outputs: {
    image: { kind: 'data', type: 'object', description: 'The enlarged image as a still-pipeline image handle, exactly width x height pixels.' },
    preview: { kind: 'data', type: 'image', description: 'Small preview of the result for the viewer.' },
    report: { kind: 'data', type: 'string', description: 'What ran, the sizes, and the approval code Magnific needs.' },
  },
  props: {
    engine: {
      type: 'string', default: 'off', label: 'Engine', control: 'select',
      description: 'Which upscaler to use: off is a plain resize, realesrgan runs locally for free, magnific is paid and needs the approval code.',
      options: [
        { value: 'off', label: 'Off (plain resize)' },
        { value: 'realesrgan', label: 'Real-ESRGAN x2 (free, local)' },
        { value: 'magnific', label: 'Magnific (costs money, needs approval)' },
      ],
    },
    approve: { type: 'string', default: '', label: 'Approve Magnific (code from the report)', description: 'Approval code printed in the report; Magnific is only called when it matches (this node has no separate enabled switch).' },
    width: { type: 'int', default: 7087, label: 'Final width (px)', description: 'Final width in pixels.' },
    height: { type: 'int', default: 5315, label: 'Final height (px), 0 = keep aspect', description: 'Final height in pixels; 0 keeps the aspect ratio.' },
    tile: { type: 'int', default: 512, label: 'Real-ESRGAN tile (px)', description: 'Tile size in pixels for Real-ESRGAN; smaller uses less memory.' },
    weights: { type: 'string', default: '', label: 'Weights file (default commons/assets/models/RealESRGAN_x2plus.pth)', description: 'Path to the Real-ESRGAN weights file; empty uses the commons default.' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder for intermediates (default renders/still-cache)', description: 'Folder for intermediates and engine results; empty uses renders/still-cache in the project.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image) return;
  const r = (await runStage('still_superres', {
    engine: P.engine,
    approve: P.approve,
    width: P.width,
    height: P.height,
    tile: P.tile,
    weights: P.weights,
    cache_dir: P.cacheDir,
    image: context.inputs.image,
  })) as any;
  context.outputs.image.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
  context.outputs.report.set(r.report ?? '');
}
