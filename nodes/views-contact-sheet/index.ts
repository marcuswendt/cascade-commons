// views-contact-sheet — one row per view: guide, painted still, video at 0 / 4 / 8 s, gradient-domain frame.
// `rows` is one "label|guide|painted|video|gd" per line (paths absolute or project-relative).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Views Contact Sheet',
  description: 'Writes one PNG with a row per camera view: guide, painted still, the video at 0, 4 and 8 s, and the gradient-domain frame, to review views side by side. Needs OpenCV. Kept because the Vikos views row (guide, still, video frames, gradient-domain frame) has no core equivalent; the video frames part is cascade.video.Frames feeding cascade.image.ContactSheet.',
  category: 'layout',
  tags: ['contact sheet', 'views', 'review', 'compare', 'thumbnails', 'overview', 'vikos'],
  icon: 'Grid',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'object', description: 'Report: image (the written path) and size [w, h].' } },
  props: {
    rows: { type: 'string', default: '', label: 'One "label|guide|painted|video|gd" per line', description: 'One "label|guide|painted|video|gd" per line, paths absolute or project-relative; a missing file leaves its cell blank. Empty does nothing.' },
    thumbWidth: { type: 'int', default: 320, label: 'Thumbnail width (px)', description: 'Width of each thumbnail in pixels; height is 9/16 of it.' },
    out: { type: 'string', default: '', label: 'Output png', description: 'Sheet file (.png). Empty does nothing.' },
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
  context.outputs.info.set((await runStage('views_contact_sheet', { rows, thumb_w: P.thumbWidth, out: P.out })) as Record<string, unknown>);
}
