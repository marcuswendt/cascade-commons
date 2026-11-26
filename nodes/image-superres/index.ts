// image-superres: general super-resolution, then a resize to a print size. Engines: off (plain resize) | realesrgan (Real-ESRGAN x2plus, free, local, run under a torch Python) | magnific (hosted, COSTS MONEY, OFF by default: only calls the API when `approve` equals the code in the report; key MAGNIFIC_KEY from commons/.env). Lifted from cloud-plots photo-superres / uprez.py / magnific.py.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Image Superres',
  icon: 'Maximize2',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'any' },
  },
  outputs: {
    image: { kind: 'data', type: 'any' },
    preview: { kind: 'data', type: 'image' },
    report: { kind: 'data', type: 'string' },
  },
  props: {
    engine: {
      type: 'string', default: 'off', label: 'Engine', control: 'select',
      options: [
        { value: 'off', label: 'Off (plain resize)' },
        { value: 'realesrgan', label: 'Real-ESRGAN x2 (free, local)' },
        { value: 'magnific', label: 'Magnific (costs money, needs approval)' },
      ],
    },
    approve: { type: 'string', default: '', label: 'Approve Magnific (code from the report)' },
    width: { type: 'int', default: 7087, label: 'Final width (px)' },
    height: { type: 'int', default: 5315, label: 'Final height (px), 0 = keep aspect' },
    tile: { type: 'int', default: 512, label: 'Real-ESRGAN tile (px)' },
    weights: { type: 'string', default: '', label: 'Weights file (default commons/assets/models/RealESRGAN_x2plus.pth)' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder for intermediates (default renders/still-cache)' },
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
