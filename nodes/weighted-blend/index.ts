// weighted-blend — adds up to four greyscale signals, each with its own weight, into one field.
// Each input is read as brightness (Rec. 709 luma). The weighted sum is optionally stretched between two
// percentiles so the result uses the full 0..1 range whatever the weights add up to. Promoted from the
// cloud-plots density-blend (which summed float .npy signals in Python); this one works on any images.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { readImage, surface, writeImage } from 'cascade/image';

const PORTS = ['a', 'b', 'c', 'd'] as const;
const refPath = (r: unknown) => (r && typeof r === 'object' && 'path' in r ? String((r as { path: string }).path) : '');

export const definition = {
  apiVersion: 1,
  label: 'Weighted Blend',
  description: 'Adds up to four images as brightness signals, each with its own weight, into one greyscale field, optionally stretched between two percentiles to fill 0 to 1.',
  category: 'composite',
  tags: ['blend', 'sum', 'weights', 'signals', 'field', 'normalize', 'mask'],
  icon: 'Blend',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {
    a: { kind: 'data', type: 'image', description: 'First signal; sets the output size.' },
    b: { kind: 'data', type: 'image', description: 'Second signal, resampled to the size of the first.' },
    c: { kind: 'data', type: 'image', description: 'Third signal, resampled to the size of the first.' },
    d: { kind: 'data', type: 'image', description: 'Fourth signal, resampled to the size of the first.' },
  },
  outputs: { image: { kind: 'data', type: 'image', description: 'The weighted sum as a greyscale image.' } },
  props: {
    weight_a: { type: 'float', default: 1, min: -4, max: 4, step: 0.05, label: 'Weight A', description: 'Multiplier for signal a. Negative subtracts.' },
    weight_b: { type: 'float', default: 1, min: -4, max: 4, step: 0.05, label: 'Weight B', description: 'Multiplier for signal b. Negative subtracts.' },
    weight_c: { type: 'float', default: 1, min: -4, max: 4, step: 0.05, label: 'Weight C', description: 'Multiplier for signal c. Negative subtracts.' },
    weight_d: { type: 'float', default: 1, min: -4, max: 4, step: 0.05, label: 'Weight D', description: 'Multiplier for signal d. Negative subtracts.' },
    normalize: { type: 'bool', default: true, label: 'Normalize', description: 'Stretch the sum between the two percentiles below so it fills 0 to 1. Off clamps the raw sum.' },
    low_pct: { type: 'float', default: 2, min: 0, max: 50, step: 0.5, label: 'Low percentile', description: 'Percentile of the sum that becomes 0 when normalizing.' },
    high_pct: { type: 'float', default: 98, min: 50, max: 100, step: 0.5, label: 'High percentile', description: 'Percentile of the sum that becomes 1 when normalizing.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const weights: Record<string, number> = { a: P.weight_a, b: P.weight_b, c: P.weight_c, d: P.weight_d };
  let W = 0, H = 0;
  let sum: Float32Array | null = null;
  for (const port of PORTS) {
    const path = refPath(context.inputs[port]);
    if (!path) continue;
    const img = await readImage(context, path);
    if (!sum) { W = img.width; H = img.height; sum = new Float32Array(W * H); }
    const s = surface(W, H);
    const g = s.context as any;
    g.drawImage(img, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H).data as Uint8ClampedArray;
    const w = weights[port];
    for (let i = 0; i < W * H; i++) {
      const luma = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
      sum[i] += w * luma;
    }
  }
  if (!sum) return;
  let lo = 0, hi = 1;
  if (P.normalize) {
    const sorted = Float32Array.from(sum).sort();
    const at = (pct: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((pct / 100) * (sorted.length - 1))))];
    lo = at(P.low_pct); hi = at(Math.max(P.high_pct, P.low_pct));
    if (hi - lo < 1e-6) hi = lo + 1e-6;
  }
  const out = surface(W, H);
  const og = out.context as any;
  const od = og.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const v = Math.round(Math.min(1, Math.max(0, (sum[i] - lo) / (hi - lo))) * 255);
    od.data[i * 4] = v; od.data[i * 4 + 1] = v; od.data[i * 4 + 2] = v; od.data[i * 4 + 3] = 255;
  }
  og.putImageData(od, 0, 0);
  context.outputs.image.set(await writeImage(context, out.canvas, `${context.nodeId}.png`));
}
