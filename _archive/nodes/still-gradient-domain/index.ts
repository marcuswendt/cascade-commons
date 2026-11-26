// still-gradient-domain: Screened Poisson gradient-domain amplification in OKLab for one still (method 06), with per-region chroma gain from the masks (sky, mist, land). Pixel sizes are at 5712 wide and scale with the image.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Still Gradient Domain (method 06)',
  icon: 'Waves',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'any' },
    masks: { kind: 'data', type: 'any' },
  },
  outputs: {
    image: { kind: 'data', type: 'any' },
    preview: { kind: 'data', type: 'image' },
  },
  props: {
    lgain: { type: 'float', default: 1.6, label: 'Lightness gradient gain' },
    abgain: { type: 'float', default: 3.4, label: 'Colour (a,b) gradient gain' },
    kc: { type: 'float', default: 0.8, label: 'Anchor chroma scale' },
    kcSky: { type: 'float', default: 1.9, label: 'Chroma gain, sky' },
    kcMist: { type: 'float', default: 3.5, label: 'Chroma gain, mist' },
    kcLand: { type: 'float', default: 2.6, label: 'Chroma gain, land' },
    sigAnchor: { type: 'float', default: 90, label: 'Anchor blur (px at 5712 wide)' },
    sigTex: { type: 'float', default: 5, label: 'Texture blur (px at 5712 wide)' },
    lamk: { type: 'float', default: 5, label: 'Screening (pulls toward the anchor)' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder for intermediates (default renders/still-cache)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image || !context.inputs.masks) return;
  const r = (await runStage('still_gradient_domain', {
    lgain: P.lgain,
    abgain: P.abgain,
    kc: P.kc,
    kc_sky: P.kcSky,
    kc_mist: P.kcMist,
    kc_land: P.kcLand,
    sig_anchor: P.sigAnchor,
    sig_tex: P.sigTex,
    lamk: P.lamk,
    cache_dir: P.cacheDir,
    image: context.inputs.image,
    masks: context.inputs.masks,
  })) as any;
  context.outputs.image.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
}
