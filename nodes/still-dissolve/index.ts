// still-dissolve: film-sim horizon.run on a full frame. Per pixel, never blended: photo (40 %), amplified layer (60 %) or the volume, picked by the depth band and the horizon row window, then the foreground melt and the depth-varying r06 grain thrown on this grid (one grain cell per plate pixel in source terms). Outputs the image, the clean pick before the grain, and the band and near fields.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

const nums = (s: string) => String(s).split(',').map((v) => v.trim()).filter(Boolean).map(Number);

export const definition = {
  apiVersion: 1,
  label: 'Still Dissolve (horizon dissolve + r06 grain)',
  icon: 'Shuffle',
  runsOn: 'server',
  inputs: {
    photo: { kind: 'data', type: 'any' },
    amplified: { kind: 'data', type: 'any' },
    volume: { kind: 'data', type: 'any' },
  },
  outputs: {
    image: { kind: 'data', type: 'any' },
    clean: { kind: 'data', type: 'any' },
    band: { kind: 'data', type: 'any' },
    near: { kind: 'data', type: 'any' },
    preview: { kind: 'data', type: 'image' },
    bandPreview: { kind: 'data', type: 'image' },
    nearPreview: { kind: 'data', type: 'image' },
  },
  props: {
    depth: { type: 'string', default: '', label: 'Depth map (.npy, source grid)' },
    sky: { type: 'string', default: '', label: 'Sky mask (png, source grid)' },
    box: { type: 'string', default: '1198,726,4501,3621', label: 'Window box x0,y0,x1,y1 (source px)' },
    base: { type: 'string', default: '', label: 'Folder that relative paths resolve against' },
    grain: { type: 'bool', default: true, label: 'Throw the grain' },
    seed: { type: 'int', default: 5, label: 'Seed' },
    mid: { type: 'string', default: '0.1,0.6', label: 'Band depth ramp lo,hi' },
    fg: { type: 'string', default: '0.62,0.85', label: 'Foreground ramp lo,hi' },
    drift: { type: 'float', default: 0.1, label: 'Field drift (noise)' },
    skySigma: { type: 'float', default: 90, label: 'Upper-sky depth smoothing (source px)' },
    sharpen: { type: 'float', default: 0.6, label: 'Unsharp on photo and amplified' },
    detail: { type: 'float', default: 1.0, label: 'Detail (photo/amplified share of the band)' },
    photoShare: { type: 'float', default: 0.4, label: 'Photo share of the detail pick' },
    fgLm: { type: 'float', default: 0.2, label: 'Foreground lightness move' },
    hz: { type: 'string', default: '0.51,0.11,0.6', label: 'Horizon window centre, width, strength' },
    fgP: { type: 'float', default: 0.9, label: 'Foreground grain share' },
    fgDy: { type: 'float', default: 0.14, label: 'Foreground vertical throw' },
    up: { type: 'float', default: 2.5, label: 'Upward throw bias' },
    fgDx: { type: 'float', default: 0.06, label: 'Foreground horizontal throw' },
    keep: { type: 'float', default: 0.0, label: 'Near field detail kept: share of the photo/amplified layers pushed through where the melt would otherwise leave only the volume (0 = p47 melt)' },
    nearGrainFar: { type: 'bool', default: false, label: 'Reserved' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder for intermediates (default renders/still-cache)' },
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
