// still-volume: The block of light (round 7 F_E-tuned recipe) over the whole frame. Lv, the block-of-light colour, is solved by inverting the recipe against a target window volume and carried past the window box with no seam (extend_lv), or taken from an `lv` image. Sizes are in source pixels. Outputs the volume at width x height.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

const nums = (s: string) => String(s).split(',').map((v) => v.trim()).filter(Boolean).map(Number);

export const definition = {
  apiVersion: 1,
  label: 'Still Block of Light (volume with Lv extension)',
  icon: 'Cloud',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'any' },
    amplified: { kind: 'data', type: 'any' },
    lv: { kind: 'data', type: 'any' },
  },
  outputs: {
    image: { kind: 'data', type: 'any' },
    preview: { kind: 'data', type: 'image' },
  },
  props: {
    depth: { type: 'string', default: '', label: 'Depth map (.npy, source grid)' },
    target: { type: 'string', default: '', label: 'Window volume to invert Lv from (png); empty = use the lv input' },
    box: { type: 'string', default: '1198,726,4501,3621', label: 'Window box x0,y0,x1,y1 (source px)' },
    base: { type: 'string', default: '', label: 'Folder that relative paths resolve against' },
    width: { type: 'int', default: 0, label: 'Output width (0 = source)' },
    height: { type: 'int', default: 0, label: 'Output height (0 = source)' },
    ground: { type: 'string', default: '0.6,0.95,0.04', label: 'Near ground: chroma, L scale, L offset ("" = none)' },
    windowExact: { type: 'bool', default: true, label: 'Window volume exact inside the box (ramped into the frame)' },
    ramp: { type: 'string', default: '600,150', label: 'Ramp x,y at the box edge (source px)' },
    gs: { type: 'float', default: 0.7115, label: 'Recipe grid px per source px' },
    soft: { type: 'float', default: 110, label: 'Soft blur (source px)' },
    smearX: { type: 'float', default: 420, label: 'Smear x (source px)' },
    smearY: { type: 'float', default: 40, label: 'Smear y (source px)' },
    nearLo: { type: 'float', default: 0.45, label: 'Near ramp start' },
    nearW: { type: 'float', default: 0.35, label: 'Near ramp width' },
    nearBlur: { type: 'float', default: 60, label: 'Near depth blur (source px)' },
    push: { type: 'float', default: 1.25, label: 'Chroma push' },
    lPhoto: { type: 'float', default: 0.55, label: 'Lightness share from the photo' },
    mix: { type: 'float', default: 0.8, label: 'Lv colour mix' },
    lvChroma: { type: 'float', default: 1.15, label: 'Lv chroma gain' },
    lvL: { type: 'float', default: 0.3, label: 'Lv lightness weight' },
    lvLift: { type: 'float', default: 0.05, label: 'Lightness lift' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder for intermediates (default renders/still-cache)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image || !context.inputs.amplified) return;
  const r = (await runStage('still_volume', {
    depth: P.depth, target: P.target, box: nums(P.box), base: P.base, width: P.width, height: P.height,
    ground: nums(P.ground), window_exact: P.windowExact, ramp: nums(P.ramp), gs: P.gs, soft: P.soft, smear_x: P.smearX, smear_y: P.smearY,
    near_lo: P.nearLo, near_w: P.nearW, near_blur: P.nearBlur, push: P.push, l_photo: P.lPhoto, mix: P.mix, lv_chroma: P.lvChroma, lv_l: P.lvL, lv_lift: P.lvLift,
    cache_dir: P.cacheDir,
    image: context.inputs.image,
    amplified: context.inputs.amplified,
    lv: context.inputs.lv ?? null,
  })) as any;
  context.outputs.image.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
}
