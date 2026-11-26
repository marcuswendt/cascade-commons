// video-scale — re-encode a clip at a given width (H.264, no audio): the 640 wide copies next to the 1280 masters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Video Scale',
  description: 'Re-encodes a clip at a given width as H.264 with no audio, keeping the aspect ratio, for example a smaller copy next to the master. Needs ffmpeg.',
  category: 'video',
  tags: ['resize', 'downscale', 'encode', 'h264', 'mp4', 'proxy'],
  icon: 'Film',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'object', description: 'Report: video (the output path), generated (false when an existing file was kept).' } },
  props: {
    src: { type: 'string', default: '', label: 'Source mp4', description: 'Source clip path. Empty does nothing.' },
    out: { type: 'string', default: '', label: 'Output mp4', description: 'Output mp4 path. Empty does nothing.' },
    width: { type: 'int', default: 640, label: 'Width (px)', description: 'Output width in pixels; height follows the aspect ratio (rounded to even).' },
    crf: { type: 'int', default: 18, label: 'Quality (CRF)', description: 'H.264 constant rate factor, 0..51; lower is higher quality and larger.' },
    overwrite: { type: 'bool', default: false, label: 'Overwrite an existing output', description: 'Re-encode even when Output exists; off keeps the existing file.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!P.src || !P.out) return;
  context.outputs.info.set((await runStage('video_scale', { src: P.src, out: P.out, width: P.width, crf: P.crf, overwrite: P.overwrite })) as Record<string, unknown>);
}
