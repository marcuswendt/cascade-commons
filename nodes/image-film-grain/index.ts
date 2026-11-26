// image-film-grain: luminance grain drawn at the image's own resolution, so it can follow an upscale. `amount` is the grain's standard deviation in lightness 0..1 (0.03 is visible, 0.01 subtle), `size` its softness in px (0 = per pixel, 1.2 fine film, 2+ coarse), `chroma` how much of it is coloured (0 = grey), `midBias` how much it fades in pure shadows and highlights (0 = flat everywhere). Seeded and generated in bands, so a 140 MP plate needs no full-size noise array. For region-weighted grain from masks see Still Photograin.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Image Film Grain (at output size)',
  icon: 'Sparkles',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'any' },
  },
  outputs: {
    image: { kind: 'data', type: 'any' },
    preview: { kind: 'data', type: 'image' },
    report: { kind: 'data', type: 'string' },
  },
  props: {
    amount: { type: 'float', default: 0.03, label: 'Amount (std in lightness 0..1)' },
    size: { type: 'float', default: 1.2, label: 'Grain size (px, 0 = per pixel)' },
    chroma: { type: 'float', default: 0, label: 'Coloured share (0 = grey grain)' },
    midBias: { type: 'float', default: 0.5, label: 'Fade in shadows and highlights (0..1)' },
    seed: { type: 'int', default: 1, label: 'Seed' },
    background: { type: 'string', default: 'ffffff', label: 'Flatten transparency over (hex)' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder (default renders/still-cache)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image) return;
  const r = (await runStage('image_film_grain', {
    amount: P.amount,
    size: P.size,
    chroma: P.chroma,
    midBias: P.midBias,
    seed: P.seed,
    background: P.background,
    cache_dir: P.cacheDir,
    image: context.inputs.image,
  })) as any;
  context.outputs.image.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
  context.outputs.report.set(r.report ?? '');
}
