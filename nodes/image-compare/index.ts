// image-compare: Score a test image against a reference: dE, SSIM, per-region colour histograms (sky, fog, ridges, forest from mask pngs) and the grain spectrum. Blur applies to dE/SSIM/regions, the grain spectrum comes from the unblurred pair. Writes a heatmap png, a report json and the two compared images next to `out`.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

const nums = (s: string) => String(s).split(',').map((v) => v.trim()).filter(Boolean).map(Number);

export const definition = {
  apiVersion: 1,
  label: 'Image Compare (score + heatmap)',
  description: 'Scores a test image against a reference with colour difference, SSIM, per-region colour histograms and the grain spectrum, and writes a difference heatmap and a JSON report.',
  category: 'analysis',
  tags: ['delta-e', 'ssim', 'difference', 'metric', 'histogram', 'grain'],
  icon: 'Scale',
  runsOn: 'server',
  inputs: {
    reference: { kind: 'data', type: 'object', description: 'Reference image as a still-pipeline image (from a still-* node).' },
    test: { kind: 'data', type: 'object', description: 'Test image as a still-pipeline image (from a still-* node).' },
  },
  outputs: {
    report: { kind: 'data', type: 'object', description: 'Full report: score, structural similarity, region histograms and grain spectrum.' },
    score: { kind: 'data', type: 'float', description: 'Overall match score from the report.' },
    heatmap: { kind: 'data', type: 'image', description: 'Difference heatmap.' },
  },
  props: {
    cropRef: { type: 'string', default: '', label: 'Crop of the reference x0,y0,x1,y1 (px, empty = whole)', description: 'Crop box of the reference as x0,y0,x1,y1 in its pixels; empty uses the whole image.' },
    cropTest: { type: 'string', default: '', label: 'Crop of the test x0,y0,x1,y1 (px, empty = whole)', description: 'Crop box of the test as x0,y0,x1,y1 in its pixels; empty uses the whole image.' },
    size: { type: 'string', default: '', label: 'Common size w,h both are resampled to (empty = reference size)', description: 'Common size w,h in pixels both are resampled to; empty resamples the test to the reference size.' },
    blurSigma: { type: 'float', default: 2, label: 'Blur sigma before dE / SSIM / regions', description: 'Gaussian blur sigma in pixels applied before dE, SSIM and region histograms (not the grain spectrum).' },
    grain: { type: 'bool', default: true, label: 'Include the grain spectrum', description: 'Include the grain spectrum, measured on the unblurred pair.' },
    maskDir: { type: 'string', default: '', label: 'Folder with mask_sky/fog/mountain/horizon/forest png (source grid)', description: 'Folder with mask_sky, mask_fog, mask_mountain, mask_horizon and mask_forest PNGs on the source grid; empty skips regions.' },
    maskBox: { type: 'string', default: '', label: 'Compared area in source px x0,y0,x1,y1', description: 'Area being compared, as x0,y0,x1,y1 in source pixels, to cut the masks to.' },
    out: { type: 'string', default: '', label: 'Heatmap png (report json and the compared images are written beside it)', description: 'Heatmap PNG path; the report JSON and the two compared images are written beside it.' },
    base: { type: 'string', default: '', label: 'Folder that relative paths resolve against', description: 'Folder that relative paths resolve against.' },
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
