// still-dissolve: film-sim horizon.run on a full frame. Per pixel, never blended: photo (40 %), amplified layer (60 %) or the volume, picked by the depth band and the horizon row window, then the foreground melt and the depth-varying r06 grain thrown on this grid (one grain cell per plate pixel in source terms). Outputs the image, the clean pick before the grain, and the band and near fields.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

const nums = (s: string) => String(s).split(',').map((v) => v.trim()).filter(Boolean).map(Number);

export const definition = {
  apiVersion: 1,
  label: 'Still Dissolve (horizon dissolve + r06 grain)',
  description: 'Dissolves a photo, its amplified layer and the block-of-light volume into one frame by picking, never blending, per pixel from depth and a horizon window, then throws the depth-varying film grain over the foreground.',
  category: 'composite',
  tags: ['dissolve', 'horizon', 'depth', 'grain', 'melt', 'film sim', 'still pipeline', 'vikos'],
  icon: 'Shuffle',
  runsOn: 'server',
  inputs: {
    photo: { kind: 'data', type: 'object', description: 'Still-pipeline image handle: the photo on the output grid (for example from Still Load or Image Superres).' },
    amplified: { kind: 'data', type: 'object', description: 'Still-pipeline image handle: the amplified (gradient-domain) layer on the output grid.' },
    volume: { kind: 'data', type: 'object', description: 'Still-pipeline image handle: the block-of-light volume on the output grid (from Still Block of Light).' },
  },
  outputs: {
    image: { kind: 'data', type: 'object', description: 'Still-pipeline image handle of the dissolved frame (float sRGB), with grain when Grain is on.' },
    clean: { kind: 'data', type: 'object', description: 'Still-pipeline image handle of the pick before the grain.' },
    band: { kind: 'data', type: 'object', description: 'Still-pipeline handle of the depth band field (greyscale 0..1).' },
    near: { kind: 'data', type: 'object', description: 'Still-pipeline handle of the near (foreground melt) field (greyscale 0..1).' },
    preview: { kind: 'data', type: 'image', description: 'PNG preview of the dissolved frame.' },
    bandPreview: { kind: 'data', type: 'image', description: 'PNG preview of the band field.' },
    nearPreview: { kind: 'data', type: 'image', description: 'PNG preview of the near field.' },
  },
  props: {
    depth: { type: 'string', default: '', label: 'Depth map (.npy, source grid)', description: 'Depth map as a .npy array on the source grid.' },
    sky: { type: 'string', default: '', label: 'Sky mask (png, source grid)', description: 'Sky mask PNG on the source grid (white = sky).' },
    box: { type: 'string', default: '1198,726,4501,3621', label: 'Window box x0,y0,x1,y1 (source px)', description: 'Window box as "x0,y0,x1,y1" in source pixels.' },
    base: { type: 'string', default: '', label: 'Folder that relative paths resolve against', description: 'Folder that relative depth and sky paths resolve against; empty = the project.' },
    grain: { type: 'bool', default: true, label: 'Throw the grain', description: 'Throw the r06 grain; off returns the clean pick as the image.' },
    seed: { type: 'int', default: 5, label: 'Seed', description: 'Random seed for the grain throw and field noise.' },
    mid: { type: 'string', default: '0.1,0.6', label: 'Band depth ramp lo,hi', description: 'Depth-rank ramp "lo,hi" (0..1) that defines the middle band.' },
    fg: { type: 'string', default: '0.62,0.85', label: 'Foreground ramp lo,hi', description: 'Depth-rank ramp "lo,hi" (0..1) where the foreground melt starts and is full.' },
    drift: { type: 'float', default: 0.1, label: 'Field drift (noise)', description: 'Weight of the drift noise on the band and near fields, 0 = clean ramps.' },
    skySigma: { type: 'float', default: 90, label: 'Upper-sky depth smoothing (source px)', description: 'Blur of the depth in the upper sky, in source pixels.' },
    sharpen: { type: 'float', default: 0.6, label: 'Unsharp on photo and amplified', description: 'Unsharp-mask amount on the photo and amplified layers, 0 = none.' },
    detail: { type: 'float', default: 1.0, label: 'Detail (photo/amplified share of the band)', description: 'Share 0..1 of the band picked from photo or amplified rather than the volume.' },
    photoShare: { type: 'float', default: 0.4, label: 'Photo share of the detail pick', description: 'Share 0..1 of detail pixels taken from the photo; the rest from amplified.' },
    fgLm: { type: 'float', default: 0.2, label: 'Foreground lightness move', description: 'Share 0..1 of the way a foreground pixel\'s OKLab lightness moves toward the thrown colour (0.4 in the far field).' },
    hz: { type: 'string', default: '0.51,0.11,0.6', label: 'Horizon window centre, width, strength', description: 'Horizon row window as "centre,width,strength": a Gaussian band of rows (centre and width in 0..1 of the height) that adds strength to the detail pick.' },
    fgP: { type: 'float', default: 0.9, label: 'Foreground grain share', description: 'Share 0..1 of foreground pixels that take a thrown colour.' },
    fgDy: { type: 'float', default: 0.14, label: 'Foreground vertical throw', description: 'Vertical grain throw in the foreground, as a share of the frame height.' },
    up: { type: 'float', default: 2.5, label: 'Upward throw bias', description: 'Upward bias of the vertical throw in the near field (0 = none).' },
    fgDx: { type: 'float', default: 0.06, label: 'Foreground horizontal throw', description: 'Horizontal grain throw in the foreground, as a share of the frame width.' },
    keep: { type: 'float', default: 0.0, label: 'Near field detail kept: share of the photo/amplified layers pushed through where the melt would otherwise leave only the volume (0 = p47 melt)', description: 'Share 0..1 of photo and amplified detail kept where the melt would leave only the volume; 0 = the p47 melt.' },
    nearGrainFar: { type: 'bool', default: false, label: 'Reserved', description: 'Reserved; has no effect.' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder for intermediates (default renders/still-cache)', description: 'Folder for cached intermediates; empty = renders/still-cache.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.photo || !context.inputs.amplified || !context.inputs.volume) return;
  const r = (await runStage('still_dissolve', {
    depth: P.depth, sky: P.sky, box: nums(P.box), base: P.base, grain: P.grain, seed: P.seed, mid: nums(P.mid), fg: nums(P.fg), drift: P.drift,
    sky_sigma: P.skySigma, sharpen: P.sharpen, detail: P.detail, photo_share: P.photoShare, fg_lm: P.fgLm, hz: nums(P.hz), fg_p: P.fgP, fg_dy: P.fgDy, up: P.up, fg_dx: P.fgDx, keep: P.keep,
    cache_dir: P.cacheDir,
    photo: context.inputs.photo,
    amplified: context.inputs.amplified,
    volume: context.inputs.volume,
  })) as any;
  context.outputs.image.set(r);
  context.outputs.clean.set(r.clean);
  context.outputs.band.set(r.band);
  context.outputs.near.set(r.near);
  if (r.preview) context.outputs.preview.set(r.preview);
  if (r.band?.preview) context.outputs.bandPreview.set(r.band.preview);
  if (r.near?.preview) context.outputs.nearPreview.set(r.near.preview);
}
