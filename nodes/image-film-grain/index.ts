// image-film-grain: luminance grain drawn at the image's own resolution, so it can follow an upscale. `amount` is the grain's standard deviation in lightness 0..1 (0.03 is visible, 0.01 subtle), `size` its softness in px (0 = per pixel, 1.2 fine film, 2+ coarse), `chroma` how much of it is coloured (0 = grey), `midBias` how much it fades in pure shadows and highlights (0 = flat everywhere). Seeded and generated in bands, so a 140 MP plate needs no full-size noise array. (The older Still Photograin and the sketch grain-render nodes fold into this one; see aliases in cascade.json.)
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Image Film Grain (at output size)',
  description: 'Adds seeded film grain drawn at the image\'s own resolution, so it can follow an upscale. Sized in pixels, with a coloured share and a fade in shadows and highlights.',
  category: 'adjust',
  tags: ['grain', 'film', 'noise', 'texture', 'print'],
  icon: 'Sparkles',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'any', description: 'Image to add grain to: a still-pipeline image handle or a native image reference.' },
  },
  outputs: {
    image: { kind: 'data', type: 'object', description: 'The grained image as a still-pipeline image handle, same size as the input.' },
    preview: { kind: 'data', type: 'image', description: 'Small preview of the result for the viewer.' },
    report: { kind: 'data', type: 'string', description: 'The grain settings applied and the image size.' },
  },
  props: {
    amount: { type: 'float', default: 0.03, label: 'Amount (std in lightness 0..1)', description: 'Grain strength as the standard deviation in lightness, 0 to 1; 0.01 is subtle, 0.03 clearly visible.' },
    size: { type: 'float', default: 1.2, label: 'Grain size (px, 0 = per pixel)', description: 'Grain softness in pixels; 0 is per-pixel noise, 1.2 fine film, 2 or more coarse.' },
    chroma: { type: 'float', default: 0, label: 'Coloured share (0 = grey grain)', description: 'How much of the grain is coloured, 0 (grey) to 1 (fully coloured).' },
    midBias: { type: 'float', default: 0.5, label: 'Fade in shadows and highlights (0..1)', description: 'How much the grain fades in pure shadows and highlights, 0 (even everywhere) to 1 (midtones only).' },
    seed: { type: 'int', default: 1, label: 'Seed', description: 'Random seed; the same seed gives the same grain.' },
    background: { type: 'string', default: 'ffffff', label: 'Flatten transparency over (hex)', description: 'Hex colour (without #) that transparent pixels are flattened over.' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder (default renders/still-cache)', description: 'Folder for the result file; empty uses renders/still-cache in the project.' },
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
