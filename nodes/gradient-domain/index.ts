// gradient-domain — method 06 (screened Poisson / DCT gradient domain, OKLab) on every frame of a clip.
// Parameters are fixed across frames; lightness medians, the low-frequency anchor and the gradient threshold are
// exponential moving averages so tone does not pump; an optional flow-guided blend keeps shapes from boiling.
// Writes frames_dir/gd_0001.png… (an image sequence) and an mp4. Never overwrites `out`.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Gradient Domain (method 06, per-frame)',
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
    framesDir: { type: 'string', default: '', label: 'Output folder for gd_0001.png…' },
    t0: { type: 'float', default: 0, label: 'Start (s)' },
    t1: { type: 'float', default: 0, label: 'End (s), 0 = whole clip' },
    width: { type: 'int', default: 0, label: 'Work width in px, 0 = native' },
    lgain: { type: 'float', default: 1.6, label: 'Lightness gradient gain' },
    abgain: { type: 'float', default: 3.4, label: 'Colour (a,b) gradient gain' },
    kc: { type: 'float', default: 0.8, label: 'Anchor chroma scale' },
    kcSky: { type: 'float', default: 1.9, label: 'Chroma gain, sky' },
    kcFog: { type: 'float', default: 3.5, label: 'Chroma gain, cloud and fog' },
    kcLand: { type: 'float', default: 2.6, label: 'Chroma gain, land' },
    sigAnchor: { type: 'float', default: 90, label: 'Anchor blur (px at 5712 wide)' },
    sigTex: { type: 'float', default: 5, label: 'Texture blur (px at 5712 wide)' },
    lamk: { type: 'float', default: 5, label: 'Screening (pulls toward the anchor)' },
    hz: { type: 'float', default: 0.57, label: 'Horizon (share of height)' },
    ema: { type: 'float', default: 0.12, label: 'Tone smoothing over time (EMA rate)' },
    flow: { type: 'float', default: 0.35, label: 'Flow-guided blend with previous frame (0 = off)' },
    crf: { type: 'int', default: 14, label: 'Quality (CRF)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const src = (context.inputs.video as string | undefined) || P.src;
  if (!src || !P.out || !P.framesDir) return;
  const r = (await runStage('gradient_domain_video', {
    src, out: P.out, frames_dir: P.framesDir, t0: P.t0, t1: P.t1, width: P.width,
    Lgain: P.lgain, abgain: P.abgain, kc: P.kc, KC: [P.kcSky, P.kcFog, P.kcFog, P.kcLand], sig_anchor: P.sigAnchor, sig_tex: P.sigTex, lamk: P.lamk,
    hz: P.hz, ema: P.ema, flow: P.flow, crf: P.crf,
  })) as { video: string };
  context.outputs.video.set(r.video);
}
