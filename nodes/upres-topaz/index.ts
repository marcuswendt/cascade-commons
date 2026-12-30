// upres-topaz: Upres with the Topaz Image API (COSTS CREDITS: 1 up to 24 MP output, more above; key TOPAZ_API_KEY). Only calls when `enabled` is on AND `approve` equals the code in the report; until then a plain resize passes through. The sync API caps output at 96 MP, so a larger final is asked at 96 MP and finished by resize. Cached, so a re-cook is free. For the local Topaz app use the Upres node with engine gigapixel. Same stage as the master node upres (runtime/print_stages.py image_upres).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Upres: Topaz API (costs credits)',
  description: 'Upres preset for the hosted Topaz Image API. Costs credits per call and only runs when enabled and approved; otherwise a plain resize passes through.',
  category: 'upscale',
  tags: ['upscale', 'topaz', 'paid', 'superres', 'enlarge'],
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
    enabled: { type: 'bool', default: false, label: 'Enabled (paid call)', description: 'Allows the paid Topaz API call; off passes a plain resize through.' },
    approve: { type: 'string', default: '', label: 'Approve (code from the report)', description: 'Approval code printed in the report for this image and settings; the call only happens when it matches.' },
    width: { type: 'int', default: 9933, label: 'Final width (px)', description: 'Final width in pixels; the Topaz output is resized to exactly this.' },
    height: { type: 'int', default: 0, label: 'Final height (px), 0 = keep aspect', description: 'Final height in pixels; 0 keeps the aspect ratio of the input.' },
    model: { type: 'string', default: '', label: 'Topaz model (empty = Autopilot)', description: 'Topaz model name; empty lets Topaz Autopilot choose.' },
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
    engine: 'topaz',
    enabled: P.enabled,
    approve: P.approve,
    width: P.width,
    height: P.height,
    model: P.model,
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
