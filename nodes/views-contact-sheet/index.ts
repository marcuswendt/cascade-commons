// views-contact-sheet — one row per view: guide, painted still, video at 0 / 4 / 8 s, gradient-domain frame.
// `rows` is one "label|guide|painted|video|gd" per line (paths absolute or project-relative).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Views Contact Sheet',
  icon: 'Grid',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'any' } },
  props: {
    rows: { type: 'string', default: '', label: 'One "label|guide|painted|video|gd" per line' },
    thumbWidth: { type: 'int', default: 320, label: 'Thumbnail width (px)' },
    out: { type: 'string', default: '', label: 'Output png' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const rows = String(P.rows)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [label, guide, painted, video, gd] = l.split('|');
      return { label, guide, painted, video, gd };
    });
  if (!rows.length || !P.out) return;
  context.outputs.info.set(await runStage('views_contact_sheet', { rows, thumb_w: P.thumbWidth, out: P.out }));
}
