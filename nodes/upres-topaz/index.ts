// upres-topaz: Upres with the Topaz Image API (COSTS CREDITS: 1 up to 24 MP output, more above; key TOPAZ_API_KEY). Only calls when `enabled` is on AND `approve` equals the code in the report; until then a plain resize passes through. The sync API caps output at 96 MP, so a larger final is asked at 96 MP and finished by resize. Cached, so a re-cook is free. For the local Topaz app use upres-gigapixel. Same stage as the master node upres (runtime/print_stages.py image_upres).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Upres: Topaz API (costs credits)',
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
    enabled: { type: 'bool', default: false, label: 'Enabled (paid call)' },
    approve: { type: 'string', default: '', label: 'Approve (code from the report)' },
    width: { type: 'int', default: 9933, label: 'Final width (px)' },
    height: { type: 'int', default: 0, label: 'Final height (px), 0 = keep aspect' },
    model: { type: 'string', default: '', label: 'Topaz model (empty = Autopilot)' },
    background: { type: 'string', default: 'ffffff', label: 'Flatten transparency over (hex)' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder (default renders/still-cache)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image) return;
  const r = (await runStage('image_upres', {
    engine: 'topaz',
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
