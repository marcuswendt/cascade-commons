// still-tone: Mask-driven warmth (mist, sky gaps, sunrise), chroma gain and a share of the way to a target lightness range (percentiles 1/99). Whites are held: both fade out where the whites mask is 1.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Still OKLab Tone and Warmth',
  icon: 'Palette',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'any' },
    masks: { kind: 'data', type: 'any' },
    field: { kind: 'data', type: 'any' },
  },
  outputs: {
    image: { kind: 'data', type: 'any' },
    preview: { kind: 'data', type: 'image' },
  },
  props: {
    warmth: { type: 'float', default: 0, label: 'Warmth amount' },
    wMist: { type: 'float', default: 1, label: 'Warmth weight, mist' },
    wGaps: { type: 'float', default: 1, label: 'Warmth weight, sky gaps' },
    wSunrise: { type: 'float', default: 0.5, label: 'Warmth weight, sunrise clouds' },
    chroma: { type: 'float', default: 1, label: 'Chroma gain' },
    hold: { type: 'float', default: 0.9, label: 'Whites held (0..1)' },
    lLo: { type: 'float', default: 0.382, label: 'Target L at 1st percentile' },
    lHi: { type: 'float', default: 0.89, label: 'Target L at 99th percentile' },
    share: { type: 'float', default: 0, label: 'Share of the way to the target range' },
    warmHue: { type: 'float', default: 55, label: 'Warm hue (degrees in a,b)' },
    strength: { type: 'float', default: 1, label: 'Strength (multiplies warmth)' },
    cacheDir: { type: 'string', default: '', label: 'Cache folder for intermediates (default renders/still-cache)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image || !context.inputs.masks) return;
  const r = (await runStage('still_tone', {
    warmth: P.warmth,
    w_mist: P.wMist,
    w_gaps: P.wGaps,
    w_sunrise: P.wSunrise,
    chroma: P.chroma,
    hold: P.hold,
    share: P.share,
    warm_hue: P.warmHue,
    strength: P.strength,
    cache_dir: P.cacheDir,
    l_range: [P.lLo, P.lHi],
    image: context.inputs.image,
    masks: context.inputs.masks,
    field: context.inputs.field,
  })) as any;
  context.outputs.image.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
}
