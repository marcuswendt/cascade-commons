// still-photograin: r06 grain drawn at the image resolution, luminance only by default (chroma 0: no coloured speckle): a share p of pixels takes part (lumMix) of the lightness of a Laplace-thrown neighbour (dx of W, dy of H). Amount per region from the masks, cut on whites, mist, bright cloud and bright pixels, full on forest, ridges and shadow; reach grows with the dissolve field. The grain mask is an output.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Still Photograin (r06, region-weighted)',
  icon: 'Sparkles',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'any' },
    field: { kind: 'data', type: 'any' },
    masks: { kind: 'data', type: 'any' },
  },
  outputs: {
    image: { kind: 'data', type: 'any' },
    preview: { kind: 'data', type: 'image' },
    grainMask: { kind: 'data', type: 'image' },
  },
  props: {
    strength: { type: 'float', default: 1, label: 'Strength (scales the amount)' },
    p: { type: 'float', default: 0.6, label: 'Share of pixels that take a thrown colour' },
    dx: { type: 'float', default: 0.03, label: 'Sideways throw (share of width)' },
    dy: { type: 'float', default: 0.01, label: 'Vertical throw (share of height)' },
    lumMix: { type: 'float', default: 0.6, label: 'Share of thrown lightness' },
    reach: { type: 'float', default: 0.6, label: 'How far the throw grows with the field d' },
    maxLumMix: { type: 'float', default: 0.85, label: 'Cap on thrown lightness share' },
    whiteFloor: { type: 'float', default: 0.025, label: 'Most a sky white may darken (L)' },
    chroma: { type: 'float', default: 0, label: 'Share of thrown colour kept (0 = luminance-only)' },
    whiteCut: { type: 'float', default: 0.9, label: 'Cut of the grain where the whites mask holds' },
    amtMist: { type: 'float', default: 0.08, label: 'Amount, mist' },
    amtGaps: { type: 'float', default: 0.15, label: 'Amount, sky gaps' },
    amtSunrise: { type: 'float', default: 0.3, label: 'Amount, sunrise clouds' },
    amtForest: { type: 'float', default: 1.0, label: 'Amount, near forest' },
    amtRidges: { type: 'float', default: 1.0, label: 'Amount, ridges and islands' },
    amtClouds: { type: 'float', default: 0.08, label: 'Amount, white clouds' },
    amtLand: { type: 'float', default: 0.7, label: 'Amount, other land and shadow' },
    seed: { type: 'int', default: 5, label: 'Seed' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder for intermediates (default renders/still-cache)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image || !context.inputs.field || !context.inputs.masks) return;
  const r = (await runStage('still_grain', {
    strength: P.strength,
    p: P.p,
    dx: P.dx,
    dy: P.dy,
    lum_mix: P.lumMix,
    reach: P.reach,
    max_lum_mix: P.maxLumMix,
    white_floor: P.whiteFloor,
    seed: P.seed,
    cache_dir: P.cacheDir,
    amounts: { mist: P.amtMist, gaps: P.amtGaps, sunrise: P.amtSunrise, forest_fg: P.amtForest, ridges: P.amtRidges, clouds_white: P.amtClouds, land: P.amtLand }, chroma: P.chroma, white_cut: P.whiteCut,
    image: context.inputs.image,
    field: context.inputs.field,
    masks: context.inputs.masks,
  })) as any;
  context.outputs.image.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
  if (r.mask_preview) context.outputs.grainMask.set(r.mask_preview);
}
