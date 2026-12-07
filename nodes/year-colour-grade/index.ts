// year-colour-grade — grade the moments' colour profiles as data, before anything is drawn: chroma amplified under a soft
// ceiling (the colour comes from the photos, amplified on purpose), lightness lifted into a range whose base is deep but
// never black (projection on paper), the year's mean hue pulled part-way to a cool-neutral anchor (the Winter Skies
// bookmark's grade). Moments without a photo take their neighbours' light, paled toward white.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Year Colour Grade (OKLab profiles)',
  description: 'Grades per-moment OKLab colour profiles: soft-capped chroma gain, lightness range with a deep non-black base, hue pull to an anchor; fills moments without a photo from their neighbours.',
  category: 'data',
  tags: ['grade', 'oklab', 'oklch', 'chroma', 'profile', 'observatory', 'launch film'],
  icon: 'Palette',
  runsOn: 'server',
  inputs: { json: { kind: 'data', type: 'string', description: 'Moments json from Observatory Year Colours.' } },
  outputs: { json: { kind: 'data', type: 'string', description: 'Path of the graded moments json (every moment has a profile).' } },
  props: {
    out: { type: 'string', default: 'renders/launch-scene2/moments-graded.json', label: 'Output json', description: 'Project-relative json path.' },
    sortByLight: { type: 'bool', default: true, label: 'Order bands by light', description: 'Re-order each moment\'s bands brightest first, so no horizon survives: a fall of light, true to its colours.' },
    gain: { type: 'float', default: 1.6, label: 'Chroma gain', description: 'Chroma amplification before the soft ceiling.' },
    chromaCeiling: { type: 'float', default: 0.11, label: 'Chroma ceiling (OKLCH)', description: 'Soft ceiling the amplified chroma approaches (tanh).' },
    lightLow: { type: 'float', default: 0.3, label: 'Lightness floor (OKLab L)', description: 'Where black lands: the deep base, never pure black.' },
    lightHigh: { type: 'float', default: 0.93, label: 'Lightness ceiling (OKLab L)', description: 'Where white lands.' },
    balance: { type: 'float', default: 0.3, label: 'Balance (pull to anchor)', description: 'Share 0..1 of the way the year mean hue moves to the anchor.' },
    anchorHue: { type: 'float', default: 250, label: 'Anchor hue (deg)', description: 'Cool-neutral anchor hue.' },
    anchorChroma: { type: 'float', default: 0.01, label: 'Anchor chroma', description: 'Anchor chroma.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const json = context.inputs.json as string | undefined;
  if (!json) return;
  const r = (await runStage('year_colour_grade', { json, out: P.out, sortByLight: P.sortByLight, gain: P.gain, chromaCeiling: P.chromaCeiling, lightLow: P.lightLow, lightHigh: P.lightHigh, balance: P.balance, anchorHue: P.anchorHue, anchorChroma: P.anchorChroma })) as { json: string };
  context.outputs.json.set(r.json);
}
