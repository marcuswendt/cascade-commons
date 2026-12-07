// obs-year-colours — every Observatory moment's own colour: lists the moments, fetches small previews of their photos
// (Personal-labelled ones stay withheld by the CLI) and keeps only each moment's vertical colour profile, the mean OKLab
// colour of each row band. No picture survives, only how the light fell from top to bottom. Launch film scene 2.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Observatory Year Colours',
  description: 'Lists all Observatory moments, downloads small photo previews and reduces each moment to its vertical OKLab colour profile (mean colour per row band). Writes a json; reuses it unless Refresh is on.',
  category: 'load',
  tags: ['observatory', 'moments', 'colour', 'profile', 'oklab', 'year', 'launch film'],
  icon: 'Cloud',
  runsOn: 'server',
  inputs: {},
  outputs: {
    json: { kind: 'data', type: 'string', description: 'Path of the moments json: id, instant, month (Dec = 0 … Nov = 11), profile (rows × OKLab) or null.' },
    count: { kind: 'data', type: 'float', description: 'Number of moments.' },
  },
  props: {
    out: { type: 'string', default: 'renders/launch-scene2/moments.json', label: 'Output json', description: 'Project-relative json path.' },
    thumbs: { type: 'string', default: 'renders/launch-scene2/thumbs', label: 'Preview folder', description: 'Where the small previews are kept, one folder per moment.' },
    rows: { type: 'int', default: 24, label: 'Row bands per profile', description: 'How many horizontal bands each photo is reduced to.' },
    width: { type: 'int', default: 320, label: 'Preview width (px)', description: 'Width of the stored derivative asked for.' },
    refresh: { type: 'bool', default: false, label: 'Refresh', description: 'Re-list and re-measure even when the json exists.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const r = (await runStage('obs_year_colours', { out: P.out, thumbs: P.thumbs, rows: P.rows, width: P.width, refresh: P.refresh })) as { json: string; count: number };
  context.outputs.json.set(r.json);
  context.outputs.count.set(r.count);
}
