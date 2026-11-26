// video-grain — re-apply the r06 colour-sampling grain (photograin: p, throw dx/dy, OKLab, lum_mix) to every frame
// of a clip, so a video model never has to paint grain. The seed changes per frame, so the grain moves.
// Never overwrites `out`.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Video Grain (per-frame photograin)',
  description: 'Applies the r06 colour-sampling film grain to every frame of a clip, with a new seed per frame so the grain moves, and writes a new mp4. Needs ffmpeg; never overwrites the output.',
  category: 'video',
  tags: ['grain', 'film grain', 'photograin', 'texture', 'noise', 'mp4'],
  icon: 'Film',
  runsOn: 'server',
  inputs: {
    video: { kind: 'data', type: 'string', description: 'Path of the source clip; overrides Source when connected.' },
  },
  outputs: {
    video: { kind: 'data', type: 'string', description: 'Path of the grained mp4 (the existing file when Output was already there).' },
  },
  props: {
    src: { type: 'string', default: '', label: 'Source mp4 (used when none is connected)', description: 'Source clip path, used when the video input is not connected.' },
    out: { type: 'string', default: '', label: 'Output mp4 (never overwritten)', description: 'Output mp4 path; if it exists it is returned untouched. Empty does nothing.' },
    p: { type: 'float', default: 0.6, label: 'Share of pixels that take a thrown colour', description: 'Share 0..1 of pixels that take a colour from a thrown position.' },
    dx: { type: 'float', default: 0.03, label: 'Sideways throw (share of width)', description: 'Sideways throw distance as a share of the frame width.' },
    dy: { type: 'float', default: 0.01, label: 'Vertical throw (share of height)', description: 'Vertical throw distance as a share of the frame height.' },
    lumMix: { type: 'float', default: 0.6, label: 'Share of thrown lightness', description: 'Share 0..1 of the way lightness moves toward the thrown pixel.' },
    seed: { type: 'string', default: '', label: 'Seed', description: 'Seed text; the frame index is appended per frame.' },
    crf: { type: 'int', default: 14, label: 'Quality (CRF)', description: 'H.264 constant rate factor, 0..51; lower is higher quality and larger.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const src = (context.inputs.video as string | undefined) || P.src;
  if (!src || !P.out) return;
  const r = (await runStage('video_grain', {
    src, out: P.out, p: P.p, dx: P.dx, dy: P.dy, lum_mix: P.lumMix, seed: P.seed, crf: P.crf,
  })) as { video: string };
  context.outputs.video.set(r.video);
}
