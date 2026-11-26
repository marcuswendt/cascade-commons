// gradient-domain — method 06 (screened Poisson / DCT gradient domain, OKLab) on every frame of a clip.
// Parameters are fixed across frames; lightness medians, the low-frequency anchor and the gradient threshold are
// exponential moving averages so tone does not pump; an optional flow-guided blend keeps shapes from boiling.
// Writes frames_dir/gd_0001.png… (an image sequence) and an mp4. Never overwrites `out`.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Gradient Domain (method 06, per-frame)',
  description: 'Re-renders every frame of a clip in the gradient domain (screened Poisson in OKLab) with tone held steady over time, writing a PNG sequence and an mp4. Needs ffmpeg.',
  category: 'video',
  tags: ['poisson', 'oklab', 'chroma', 'tone', 'frames', 'mp4'],
  icon: 'Film',
  runsOn: 'server',
  inputs: {
    video: { kind: 'data', type: 'string', description: 'Source mp4 path; overrides src.' },
  },
  outputs: {
    video: { kind: 'data', type: 'string', description: 'Path of the written mp4.' },
  },
  props: {
    src: { type: 'string', default: '', label: 'Source mp4 (used when none is connected)', description: 'Source mp4 path, used when no video is connected.' },
    out: { type: 'string', default: '', label: 'Output mp4 (never overwritten)', description: 'Output mp4 path; required, never overwritten.' },
    framesDir: { type: 'string', default: '', label: 'Output folder for gd_0001.png…', description: 'Folder the gd_0001.png… frames are written to; required.' },
    t0: { type: 'float', default: 0, label: 'Start (s)', description: 'Start time in the source, in seconds.' },
    t1: { type: 'float', default: 0, label: 'End (s), 0 = whole clip', description: 'End time in the source, in seconds; 0 runs to the end.' },
    width: { type: 'int', default: 0, label: 'Work width in px, 0 = native', description: 'Working width in pixels; 0 keeps the native width.' },
    lgain: { type: 'float', default: 1.6, label: 'Lightness gradient gain', description: 'Gain on the lightness (L) gradients.' },
    abgain: { type: 'float', default: 3.4, label: 'Colour (a,b) gradient gain', description: 'Gain on the colour (a, b) gradients.' },
    kc: { type: 'float', default: 0.8, label: 'Anchor chroma scale', description: 'Chroma scale of the low-frequency anchor.' },
    kcSky: { type: 'float', default: 1.9, label: 'Chroma gain, sky', description: 'Chroma gain in the sky region.' },
    kcFog: { type: 'float', default: 3.5, label: 'Chroma gain, cloud and fog', description: 'Chroma gain in the cloud and fog regions.' },
    kcLand: { type: 'float', default: 2.6, label: 'Chroma gain, land', description: 'Chroma gain in the land region.' },
    sigAnchor: { type: 'float', default: 90, label: 'Anchor blur (px at 5712 wide)', description: 'Anchor blur sigma in pixels at 5712 wide; scales with the work width.' },
    sigTex: { type: 'float', default: 5, label: 'Texture blur (px at 5712 wide)', description: 'Texture blur sigma in pixels at 5712 wide; scales with the work width.' },
    lamk: { type: 'float', default: 5, label: 'Screening (pulls toward the anchor)', description: 'Screening weight: how strongly the solve is pulled toward the anchor.' },
    hz: { type: 'float', default: 0.57, label: 'Horizon (share of height)', description: 'Horizon height as a share of the frame height (0 top, 1 bottom).' },
    ema: { type: 'float', default: 0.12, label: 'Tone smoothing over time (EMA rate)', description: 'Rate (0-1) of the moving average that keeps tone from pumping; lower is steadier.' },
    flow: { type: 'float', default: 0.35, label: 'Flow-guided blend with previous frame (0 = off)', description: 'Flow-guided blend with the previous frame (0 = off) to stop shapes boiling.' },
    crf: { type: 'int', default: 14, label: 'Quality (CRF)', description: 'H.264 quality (CRF); lower is better and larger.' },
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
