// video-flow — Farneback optical flow per sky region (px/s at 1280x720) for each clip, plus an A/B contact sheet.
// `clips` is one path per line; `contact` is two "label=path" lines (row A, row B).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Video Flow Check',
  icon: 'Activity',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'any' } },
  props: {
    clips: { type: 'string', default: '', label: 'Clip paths, one per line' },
    outJson: { type: 'string', default: '', label: 'Output json' },
    contact: { type: 'string', default: '', label: 'Two "label=path" lines for the contact sheet' },
    contactOut: { type: 'string', default: '', label: 'Contact sheet png' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const clips = String(P.clips).split('\n').map((l) => l.trim()).filter(Boolean);
  const rows = String(P.contact).split('\n').map((l) => l.trim()).filter(Boolean).flatMap((l) => {
    const i = l.indexOf('=');
    return [l.slice(0, i), l.slice(i + 1)];
  });
  context.outputs.info.set(await runStage('video_flow', { clips, out_json: P.outJson, contact: rows.length === 4 ? rows : null, contact_out: P.contactOut }));
}
