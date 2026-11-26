// still-masks: Region maps for a landscape still: depth rank, sky, white clouds, sunrise clouds, sky gaps, mist, ridges and islands, near forest, held whites, land. Built from the image, a depth map (.npy, bigger = nearer) and coarse segmentation masks (mask_sky/cloud/fog/horizon.png). Each mask has its own feather (px at 5712 wide). Writes one float16 .npy per mask plus previews and an overview sheet.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Still Region Masks',
  icon: 'Layers',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'any' },
  },
  outputs: {
    masks: { kind: 'data', type: 'any' },
    depth: { kind: 'data', type: 'image' },
    sky: { kind: 'data', type: 'image' },
    clouds_white: { kind: 'data', type: 'image' },
    sunrise: { kind: 'data', type: 'image' },
    gaps: { kind: 'data', type: 'image' },
    mist: { kind: 'data', type: 'image' },
    ridges: { kind: 'data', type: 'image' },
    forest_fg: { kind: 'data', type: 'image' },
    whites: { kind: 'data', type: 'image' },
    land: { kind: 'data', type: 'image' },
    preview: { kind: 'data', type: 'image' },
  },
  props: {
    depth: { type: 'string', default: '', label: 'Depth map .npy' },
    segDir: { type: 'string', default: '', label: 'Folder with mask_sky/cloud/fog/horizon.png' },
    featherSky: { type: 'float', default: 30, label: 'Feather, sky' },
    featherClouds: { type: 'float', default: 6, label: 'Feather, white clouds' },
    featherSunrise: { type: 'float', default: 12, label: 'Feather, sunrise clouds' },
    featherGaps: { type: 'float', default: 20, label: 'Feather, sky gaps' },
    featherMist: { type: 'float', default: 14, label: 'Feather, mist' },
    featherRidges: { type: 'float', default: 5, label: 'Feather, ridges and islands' },
    featherForest: { type: 'float', default: 10, label: 'Feather, near forest' },
    featherWhites: { type: 'float', default: 3, label: 'Feather, held whites' },
    horizonSoft: { type: 'float', default: 6, label: 'Horizon softness (px)' },
    whitesLo: { type: 'float', default: 0.8, label: 'Whites from L' },
    whitesHi: { type: 'float', default: 0.9, label: 'Whites to L' },
    nearLo: { type: 'float', default: 0.3, label: 'Near from depth rank (among land pixels)' },
    nearHi: { type: 'float', default: 0.55, label: 'Near to depth rank' },
    base: { type: 'string', default: '', label: 'Folder that relative paths resolve against' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder for intermediates (default renders/still-cache)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image) return;
  const r = (await runStage('still_masks', {
    depth: P.depth,
    seg_dir: P.segDir,
    horizon_soft: P.horizonSoft,
    base: P.base,
    cache_dir: P.cacheDir,
    feather: { sky: P.featherSky, clouds_white: P.featherClouds, sunrise: P.featherSunrise, gaps: P.featherGaps, mist: P.featherMist, ridges: P.featherRidges, forest_fg: P.featherForest, whites: P.featherWhites },
    whites: [P.whitesLo, P.whitesHi],
    near: [P.nearLo, P.nearHi],
    image: context.inputs.image,
  })) as any;
  context.outputs.masks.set(r);
  if (r.images) context.outputs.depth.set(r.images.depth);
  if (r.images) context.outputs.sky.set(r.images.sky);
  if (r.images) context.outputs.clouds_white.set(r.images.clouds_white);
  if (r.images) context.outputs.sunrise.set(r.images.sunrise);
  if (r.images) context.outputs.gaps.set(r.images.gaps);
  if (r.images) context.outputs.mist.set(r.images.mist);
  if (r.images) context.outputs.ridges.set(r.images.ridges);
  if (r.images) context.outputs.forest_fg.set(r.images.forest_fg);
  if (r.images) context.outputs.whites.set(r.images.whites);
  if (r.images) context.outputs.land.set(r.images.land);
  if (r.preview) context.outputs.preview.set(r.preview);
}
