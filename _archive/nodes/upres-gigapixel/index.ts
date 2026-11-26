// upres-gigapixel: Upres with the local Topaz Gigapixel app through its CLI (free, no credits; needs the app licensed on this Mac). The image goes in as a 16-bit TIFF, comes back at `scale` (auto: smallest of 2/4 that reaches the width, capped at 6), then an exact resize to width x height. Cached, so a re-cook is free. `extraArgs` is passed to the CLI as is (model options, face recovery, format). Same stage as the master node upres (runtime/print_stages.py image_upres).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Upres: Gigapixel (local)',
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
    width: { type: 'int', default: 9933, label: 'Final width (px)' },
    height: { type: 'int', default: 0, label: 'Final height (px), 0 = keep aspect' },
    scale: { type: 'string', default: '', label: 'Scale, e.g. 2x (empty = auto, max 6)' },
    model: { type: 'string', default: '', label: 'Gigapixel model (empty = app default)' },
    extraArgs: { type: 'string', default: '', label: 'Extra CLI arguments' },
    binary: { type: 'string', default: '', label: 'CLI path (empty = /Applications/Topaz Gigapixel AI.app/…/bin/gigapixel)' },
    background: { type: 'string', default: 'ffffff', label: 'Flatten transparency over (hex)' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder (default renders/still-cache)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image) return;
  const r = (await runStage('image_upres', {
    engine: 'gigapixel',
    width: P.width,
    height: P.height,
    scale: P.scale,
    model: P.model,
    gigapixel_args: P.extraArgs,
    gigapixel_bin: P.binary,
    background: P.background,
    cache_dir: P.cacheDir,
    image: context.inputs.image,
  })) as any;
  context.outputs.image.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
  context.outputs.report.set(r.report ?? '');
}
