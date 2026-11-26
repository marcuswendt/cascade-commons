// upres: the master upres node. Upscale to an exact print size with a choice of engine, then an exact resize to width x height. Engines: off (plain resize) | realesrgan (local, free) | gigapixel (Topaz Gigapixel CLI, local, free) | magnific (hosted, COSTS MONEY, MAGNIFIC_KEY) | topaz (Topaz Image API, COSTS CREDITS, TOPAZ_API_KEY). Paid engines only call when `enabled` is on AND `approve` equals the code in the report; until then a plain resize passes through. Raw engine output is cached by image and settings, so a re-cook is free. The engine nodes upres-magnific, upres-topaz and upres-gigapixel run the same stage with their own controls. Stage: runtime/print_stages.py image_upres.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Upres',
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
        { value: 'realesrgan', label: 'Real-ESRGAN x2 (local, free)' },
        { value: 'gigapixel', label: 'Gigapixel (local, free)' },
        { value: 'magnific', label: 'Magnific (costs money)' },
        { value: 'topaz', label: 'Topaz API (costs credits)' },
      ],
    },
    width: { type: 'int', default: 9933, label: 'Final width (px)' },
    height: { type: 'int', default: 0, label: 'Final height (px), 0 = keep aspect' },
    scale: { type: 'string', default: '', label: 'Engine scale, e.g. 2x (empty = smallest that reaches width)' },
    enabled: { type: 'bool', default: false, label: 'Enabled (paid engines)' },
    approve: { type: 'string', default: '', label: 'Approve (code from the report)' },
    background: { type: 'string', default: 'ffffff', label: 'Flatten transparency over (hex)' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder (default renders/still-cache)' },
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
