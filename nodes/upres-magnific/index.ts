// upres-magnific: Upres with the Magnific engine and its creative controls (hosted, COSTS MONEY, key MAGNIFIC_KEY). Only calls when `enabled` is on AND `approve` equals the code in the report for this image and settings; until then a plain resize passes through. Scale is the smallest of 2x/4x/8x/16x that reaches the width (empty `scale`); Magnific caps output at 10000 px a side, so larger finals are finished by resize. Cached, so a re-cook is free. Same stage as the master node upres (runtime/print_stages.py image_upres).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Upres: Magnific (costs money)',
  description: 'Upres preset for the hosted Magnific engine with its creative controls (creativity, HDR, resemblance, fractality). Costs money per call and only runs when enabled and approved.',
  category: 'upscale',
  tags: ['upscale', 'magnific', 'paid', 'superres', 'enlarge', 'creative upscale'],
  icon: 'Maximize2',
  runsOn: 'server',
  ioBound: true,
  inputs: {
    image: { kind: 'data', type: 'any', description: 'Image to enlarge: a still-pipeline image handle or a native image reference.' },
  },
  outputs: {
    image: { kind: 'data', type: 'object', description: 'The enlarged image as a still-pipeline image handle, exactly width x height pixels.' },
    preview: { kind: 'data', type: 'image', description: 'Small preview of the result for the viewer.' },
    report: { kind: 'data', type: 'string', description: 'What ran, the sizes, the cache line and the approval code the paid call needs.' },
    cache: { kind: 'data', type: 'object', description: 'Cache status: cached yes/no, state (hit, computed, unapproved), key, path, bytes, created, cost, mode.' },
  },
  props: {
    enabled: { type: 'bool', default: false, label: 'Enabled (paid call)', description: 'Allows the paid Magnific call; off passes a plain resize through.' },
    approve: { type: 'string', default: '', label: 'Approve (code from the report)', description: 'Approval code printed in the report for this image and settings; the call only happens when it matches.' },
    width: { type: 'int', default: 9933, label: 'Final width (px)', description: 'Final width in pixels; the Magnific output is resized to exactly this.' },
    height: { type: 'int', default: 0, label: 'Final height (px), 0 = keep aspect', description: 'Final height in pixels; 0 keeps the aspect ratio of the input.' },
    scale: {
      type: 'string', default: '', label: 'Scale', control: 'select',
      description: 'Scale factor asked of Magnific; Auto picks the smallest of 2x, 4x, 8x, 16x that reaches the final width.',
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
      description: 'Magnific model flavour: Automatic lets the service choose; Illusio is smooth, Sharpy crisp, Sparkle adds fine detail.',
      options: [
        { value: '', label: 'Automatic' },
        { value: 'magnific_illusio', label: 'Illusio' },
        { value: 'magnific_sharpy', label: 'Sharpy' },
        { value: 'magnific_sparkle', label: 'Sparkle' },
      ],
    },
    optimizedFor: { type: 'string', default: '', label: 'Optimized for (empty = standard)', description: 'Magnific optimisation preset name (for example a subject type); empty uses the standard model.' },
    prompt: { type: 'string', default: '', label: 'Prompt (optional)', description: 'Optional text describing the image to steer Magnific; empty adds nothing.' },
    creativity: { type: 'float', default: 0, label: 'Creativity (-10..10)', description: 'How much new detail Magnific may invent, from -10 (none) to 10 (a lot).' },
    hdr: { type: 'float', default: 0, label: 'HDR (-10..10)', description: 'Tonal and detail punch from -10 (flat) to 10 (strong HDR look).' },
    resemblance: { type: 'float', default: 0, label: 'Resemblance (-10..10)', description: 'How closely the result follows the original, from -10 (loose) to 10 (strict).' },
    fractality: { type: 'float', default: 0, label: 'Fractality (-10..10)', description: 'Amount of fine repeating texture, from -10 (smooth) to 10 (intricate).' },
    background: { type: 'string', default: 'ffffff', label: 'Flatten transparency over (hex)', description: 'Hex colour (without #) that transparent pixels are flattened over before upscaling.' },
    masterWidth: { type: 'int', default: 0, label: 'Master width (px, the highest tier)', description: 'Width of the one paid master, e.g. A0 at 300 dpi. Every smaller width is an area downsample of the cached master, so changing dpi costs no new call. 0 sizes the master for the final width alone.' },
    cacheMode: {
      type: 'string', default: 'auto', label: 'Cache mode', control: 'select',
      description: 'auto reads the cached master or makes it; read-only never computes and errors when it is missing; rebuild makes it again (the old paid result is kept beside the new one).',
      options: [{ value: 'auto', label: 'Auto' }, { value: 'read-only', label: 'Read only (never compute)' }, { value: 'rebuild', label: 'Rebuild (force)' }],
    },
    cacheDir: { type: 'string', default: '', label: 'Scratch folder for plain resizes (default renders/still-cache)', description: 'Where unapproved results go. The paid master is kept beside the graph in <graph>.cache/<node>/, never here.' },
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
    master_width: P.masterWidth,
    cache_mode: P.cacheMode,
    node_id: context.nodeId,
    graph_file: (context as { graphFile?: string }).graphFile ?? '',
    image: context.inputs.image,
  })) as any;
  context.outputs.image.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
  context.outputs.report.set(r.report ?? '');
  context.outputs.cache.set(r.cache ?? {});
}
