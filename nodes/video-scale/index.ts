// video-scale — re-encode a clip at a given width (H.264, no audio): the 640 wide copies next to the 1280 masters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Video Scale',
  icon: 'Film',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'any' } },
  props: {
    src: { type: 'string', default: '', label: 'Source mp4' },
    out: { type: 'string', default: '', label: 'Output mp4' },
    width: { type: 'int', default: 640, label: 'Width (px)' },
    crf: { type: 'int', default: 18, label: 'Quality (CRF)' },
    overwrite: { type: 'bool', default: false, label: 'Overwrite an existing output' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!P.src || !P.out) return;
  context.outputs.info.set(await runStage('video_scale', { src: P.src, out: P.out, width: P.width, crf: P.crf, overwrite: P.overwrite }));
}
