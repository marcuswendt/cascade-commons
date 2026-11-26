// video-grain — re-apply the r06 colour-sampling grain (photograin: p, throw dx/dy, OKLab, lum_mix) to every frame
// of a clip, so a video model never has to paint grain. The seed changes per frame, so the grain moves.
// Never overwrites `out`.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Video Grain (per-frame photograin)',
  icon: 'Film',
  runsOn: 'server',
  inputs: {
    video: { kind: 'data', type: 'any' },
  },
  outputs: {
    video: { kind: 'data', type: 'any' },
  },
  props: {
    src: { type: 'string', default: '', label: 'Source mp4 (used when none is connected)' },
    out: { type: 'string', default: '', label: 'Output mp4 (never overwritten)' },
    p: { type: 'float', default: 0.6, label: 'Share of pixels that take a thrown colour' },
    dx: { type: 'float', default: 0.03, label: 'Sideways throw (share of width)' },
    dy: { type: 'float', default: 0.01, label: 'Vertical throw (share of height)' },
    lumMix: { type: 'float', default: 0.6, label: 'Share of thrown lightness' },
    seed: { type: 'string', default: '', label: 'Seed' },
    crf: { type: 'int', default: 14, label: 'Quality (CRF)' },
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
