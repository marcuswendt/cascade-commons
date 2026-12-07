// year-colour-grade — grade the moments' colour profiles as data, before anything is drawn, into the deep space of the
// Winter Skies bookmark (3 Dec 2026): each moment keeps its own hues; chroma is lifted with a floor so no band stays grey;
// its bands are stretched from a deep coloured base (plum, never black) up to luminous colour, the lows leaning to the
// base hue. Captures outside the year are dropped; moments without a photo are a dim, low-chroma presence. Also writes a
// per-moment slant (its light's contrast, leaning with its warmth) and weight (how long it was looked at).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Year Colour Grade (OKLab profiles)',
  description: 'Grades per-moment OKLab colour profiles along the Winter Skies bookmark fall: luminous top in the moment\'s own hues, chroma lifted, turning along the shorter hue arc to a deep plum, magenta or ember base (never black). Drops captures outside the year, dims photo-less moments, writes per-moment slant, weight and lift.',
  category: 'data',
  tags: ['grade', 'oklab', 'oklch', 'chroma', 'profile', 'observatory', 'launch film'],
  icon: 'Palette',
  runsOn: 'server',
  inputs: { json: { kind: 'data', type: 'string', description: 'Moments json from Observatory Year Colours.' } },
  outputs: { json: { kind: 'data', type: 'string', description: 'Path of the graded moments json (every moment has a profile).' } },
  props: {
    out: { type: 'string', default: 'renders/launch-scene2/moments-graded.json', label: 'Output json', description: 'Project-relative json path.' },
    since: { type: 'string', default: '2025-12-01', label: 'From (ISO)', description: 'Moments before this are dropped.' },
    until: { type: 'string', default: '2026-12-01', label: 'Until (ISO)', description: 'Moments from this on are dropped.' },
    sortByLight: { type: 'bool', default: true, label: 'Order bands by light', description: 'Re-order each moment\'s bands brightest first, so no horizon survives.' },
    gain: { type: 'float', default: 2.0, label: 'Chroma gain', description: 'Chroma multiplier on the photo colour at the top of the fall.' },
    chromaFloor: { type: 'float', default: 0.03, label: 'Chroma floor', description: 'Chroma added to every band so none stays grey.' },
    chromaCeiling: { type: 'float', default: 0.15, label: 'Chroma ceiling', description: 'Upper limit of the lifted photo chroma (the frame gamut-maps the rest).' },
    lightLow: { type: 'float', default: 0.2, label: 'Base lightness (OKLab L)', description: 'Where a moment\'s darkest band lands: deep, never black.' },
    lightHigh: { type: 'float', default: 0.9, label: 'Top lightness (OKLab L)', description: 'Where the brightest moments\' top lands; darker moments keep a lower top.' },
    curve: { type: 'float', default: 1.4, label: 'Fall curve', description: 'Gamma of the fall from light to base (the bookmark\'s `fall`); above 1 keeps more light.' },
    baseHue: { type: 'float', default: 335, label: 'Cool base hue (deg)', description: 'Base hue for cool moments (335 = plum); between cool and warm the base turns through magenta.' },
    warmBaseHue: { type: 'float', default: 38, label: 'Warm base hue (deg)', description: 'Base hue for warm moments (38 = ember).' },
    baseChroma: { type: 'float', default: 0.075, label: 'Base chroma', description: 'Chroma of the deep base.' },
    swell: { type: 'float', default: 0.035, label: 'Mid chroma swell', description: 'Chroma added through the middle of the fall, so colour rises out of the base.' },
    leanFrom: { type: 'float', default: 0.12, label: 'Hue turn start', description: 'Fall position (0 top, 1 base) where the hue starts turning to the base hue.' },
    leanTo: { type: 'float', default: 0.68, label: 'Hue turn end', description: 'Fall position where the hue has reached the base hue.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const json = context.inputs.json as string | undefined;
  if (!json) return;
  const r = (await runStage('year_colour_grade', { ...P, json })) as { json: string };
  context.outputs.json.set(r.json);
}
