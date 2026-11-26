// upres-magnific: Upres with the Magnific engine and its creative controls (hosted, COSTS MONEY, key MAGNIFIC_KEY). Only calls when `enabled` is on AND `approve` equals the code in the report for this image and settings; until then a plain resize passes through. Scale is the smallest of 2x/4x/8x/16x that reaches the width (empty `scale`); Magnific caps output at 10000 px a side, so larger finals are finished by resize. Cached, so a re-cook is free. Same stage as the master node upres (runtime/print_stages.py image_upres).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Upres: Magnific (costs money)',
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
    scale: {
      type: 'string', default: '', label: 'Scale', control: 'select',
      options: [
        { value: '', label: 'Auto (smallest that reaches width)' },
        { value: '2x', label: '2x' },
        { value: '4x', label: '4x' },
        { value: '8x', label: '8x' },
        { value: '16x', label: '16x' },
      ],
    },
    engine: {
      type: 'string', default: '', label: 'Magnific engine', control: 'select',
      options: [
        { value: '', label: 'Automatic' },
        { value: 'magnific_illusio', label: 'Illusio' },
        { value: 'magnific_sharpy', label: 'Sharpy' },
        { value: 'magnific_sparkle', label: 'Sparkle' },
      ],
    },
    optimizedFor: { type: 'string', default: '', label: 'Optimized for (empty = standard)' },
    prompt: { type: 'string', default: '', label: 'Prompt (optional)' },
    creativity: { type: 'float', default: 0, label: 'Creativity (-10..10)' },
    hdr: { type: 'float', default: 0, label: 'HDR (-10..10)' },
    resemblance: { type: 'float', default: 0, label: 'Resemblance (-10..10)' },
    fractality: { type: 'float', default: 0, label: 'Fractality (-10..10)' },
    background: { type: 'string', default: 'ffffff', label: 'Flatten transparency over (hex)' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder (default renders/still-cache)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image) return;
  const r = (await runStage('image_upres', {
    engine: 'magnific',
    enabled: P.enabled,
    approve: P.approve,
    width: P.width,
    height: P.height,
    scale: P.scale,
    magnific_engine: P.engine,
    optimized_for: P.optimizedFor,
    prompt: P.prompt,
    creativity: P.creativity,
    hdr: P.hdr,
    resemblance: P.resemblance,
    fractality: P.fractality,
    background: P.background,
    cache_dir: P.cacheDir,
    image: context.inputs.image,
  })) as any;
  context.outputs.image.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
  context.outputs.report.set(r.report ?? '');
}
