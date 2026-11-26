// image-compare: Score a test image against a reference: dE, SSIM, per-region colour histograms (sky, fog, ridges, forest from mask pngs) and the grain spectrum. Blur applies to dE/SSIM/regions, the grain spectrum comes from the unblurred pair. Writes a heatmap png, a report json and the two compared images next to `out`.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

const nums = (s: string) => String(s).split(',').map((v) => v.trim()).filter(Boolean).map(Number);

export const definition = {
  apiVersion: 1,
  label: 'Image Compare (score + heatmap)',
  icon: 'Scale',
  runsOn: 'server',
  inputs: {
    reference: { kind: 'data', type: 'any' },
    test: { kind: 'data', type: 'any' },
  },
  outputs: {
    report: { kind: 'data', type: 'any' },
    score: { kind: 'data', type: 'any' },
    heatmap: { kind: 'data', type: 'image' },
  },
  props: {
    cropRef: { type: 'string', default: '', label: 'Crop of the reference x0,y0,x1,y1 (px, empty = whole)' },
    cropTest: { type: 'string', default: '', label: 'Crop of the test x0,y0,x1,y1 (px, empty = whole)' },
    size: { type: 'string', default: '', label: 'Common size w,h both are resampled to (empty = reference size)' },
    blurSigma: { type: 'float', default: 2, label: 'Blur sigma before dE / SSIM / regions' },
    grain: { type: 'bool', default: true, label: 'Include the grain spectrum' },
    maskDir: { type: 'string', default: '', label: 'Folder with mask_sky/fog/mountain/horizon/forest png (source grid)' },
    maskBox: { type: 'string', default: '', label: 'Compared area in source px x0,y0,x1,y1' },
    out: { type: 'string', default: '', label: 'Heatmap png (report json and the compared images are written beside it)' },
    base: { type: 'string', default: '', label: 'Folder that relative paths resolve against' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.reference || !context.inputs.test) return;
  const r = (await runStage('still_compare', {
    crop_ref: nums(P.cropRef).length ? nums(P.cropRef) : null,
    crop_test: nums(P.cropTest).length ? nums(P.cropTest) : null,
    size: nums(P.size).length ? nums(P.size) : null,
    blur_sigma: P.blurSigma, grain: P.grain, mask_dir: P.maskDir, mask_box: nums(P.maskBox).length ? nums(P.maskBox) : null, out: P.out, base: P.base,
    reference: context.inputs.reference,
    test: context.inputs.test,
  })) as any;
  context.outputs.report.set(r.report);
  context.outputs.score.set(r.score);
  if (r.heatmap) context.outputs.heatmap.set(r.heatmap);
}
