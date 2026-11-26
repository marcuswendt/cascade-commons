// still-volume: The block of light (round 7 F_E-tuned recipe) over the whole frame. Lv, the block-of-light colour, is solved by inverting the recipe against a target window volume and carried past the window box with no seam (extend_lv), or taken from an `lv` image. Sizes are in source pixels. Outputs the volume at width x height.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

const nums = (s: string) => String(s).split(',').map((v) => v.trim()).filter(Boolean).map(Number);

export const definition = {
  apiVersion: 1,
  label: 'Still Block of Light (volume with Lv extension)',
  description: 'Builds the block-of-light volume over a whole photo from the photo, its amplified layer and a depth map, with the light colour solved from a target window volume or taken from an Lv image.',
  category: 'generate',
  tags: ['volume', 'block of light', 'atmosphere', 'depth', 'haze', 'lv', 'still pipeline', 'vikos'],
  icon: 'Cloud',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'object', description: 'Still-pipeline image handle: the photo at source resolution (from Still Load).' },
    amplified: { kind: 'data', type: 'object', description: 'Still-pipeline image handle: the amplified (gradient-domain) layer at source resolution.' },
    lv: { kind: 'data', type: 'object', description: 'Optional still-pipeline image handle: a full-frame block-of-light colour, used when Target is empty.' },
  },
  outputs: {
    image: { kind: 'data', type: 'object', description: 'Still-pipeline image handle of the volume (float sRGB) at width x height.' },
    preview: { kind: 'data', type: 'image', description: 'PNG preview of the volume.' },
  },
  props: {
    depth: { type: 'string', default: '', label: 'Depth map (.npy, source grid)', description: 'Depth map as a .npy array on the source grid.' },
    target: { type: 'string', default: '', label: 'Window volume to invert Lv from (png); empty = use the lv input', description: 'PNG of the window volume; Lv is solved from it inside the box and carried over the frame. Empty uses the lv input.' },
    box: { type: 'string', default: '1198,726,4501,3621', label: 'Window box x0,y0,x1,y1 (source px)', description: 'Window box as "x0,y0,x1,y1" in source pixels.' },
    base: { type: 'string', default: '', label: 'Folder that relative paths resolve against', description: 'Folder that relative depth and target paths resolve against; empty = the project.' },
    width: { type: 'int', default: 0, label: 'Output width (0 = source)', description: 'Output width in pixels; 0 keeps the source width.' },
    height: { type: 'int', default: 0, label: 'Output height (0 = source)', description: 'Output height in pixels; 0 keeps the source height.' },
    ground: { type: 'string', default: '0.6,0.95,0.04', label: 'Near ground: chroma, L scale, L offset ("" = none)', description: 'Near-ground colour as "chroma,L scale,L offset"; empty turns it off.' },
    windowExact: { type: 'bool', default: true, label: 'Window volume exact inside the box (ramped into the frame)', description: 'Keep the target volume exact inside the box and ramp it into the solved frame (Target mode only).' },
    ramp: { type: 'string', default: '600,150', label: 'Ramp x,y at the box edge (source px)', description: 'Ramp widths "x,y" at the box edge in source pixels (Target mode only).' },
    gs: { type: 'float', default: 0.7115, label: 'Recipe grid px per source px', description: 'Recipe grid pixels per source pixel; scales the recipe blur sizes.' },
    soft: { type: 'float', default: 110, label: 'Soft blur (source px)', description: 'Soft blur of the volume in source pixels.' },
    smearX: { type: 'float', default: 420, label: 'Smear x (source px)', description: 'Horizontal smear in source pixels.' },
    smearY: { type: 'float', default: 40, label: 'Smear y (source px)', description: 'Vertical smear in source pixels.' },
    nearLo: { type: 'float', default: 0.45, label: 'Near ramp start', description: 'Depth (0..1) where the near ramp starts.' },
    nearW: { type: 'float', default: 0.35, label: 'Near ramp width', description: 'Width of the near ramp in depth (0..1).' },
    nearBlur: { type: 'float', default: 60, label: 'Near depth blur (source px)', description: 'Blur of the depth used for the near ramp, in source pixels.' },
    push: { type: 'float', default: 1.25, label: 'Chroma push', description: 'Chroma multiplier on the volume (1 = unchanged).' },
    lPhoto: { type: 'float', default: 0.55, label: 'Lightness share from the photo', description: 'Share 0..1 of the volume lightness taken from the photo.' },
    mix: { type: 'float', default: 0.8, label: 'Lv colour mix', description: 'Share 0..1 of the Lv colour mixed into the volume.' },
    lvChroma: { type: 'float', default: 1.15, label: 'Lv chroma gain', description: 'Chroma multiplier on the Lv colour (1 = unchanged).' },
    lvL: { type: 'float', default: 0.3, label: 'Lv lightness weight', description: 'Weight 0..1 of Lv lightness in the volume lightness.' },
    lvLift: { type: 'float', default: 0.05, label: 'Lightness lift', description: 'Lightness added to the volume (OKLab L, 0..1).' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder for intermediates (default renders/still-cache)', description: 'Folder for cached intermediates; empty = renders/still-cache.' },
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
