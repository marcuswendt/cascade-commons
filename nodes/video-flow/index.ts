// video-flow — Farneback optical flow per sky region (px/s at 1280x720) for each clip, plus an A/B contact sheet.
// `clips` is one path per line; `contact` is two "label=path" lines (row A, row B).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Video Flow Check',
  description: 'Measures the motion in each clip per sky region with optical flow (px/s at 1280x720) and can write an A/B contact sheet of two clips. Needs OpenCV.',
  category: 'analysis',
  tags: ['optical flow', 'motion', 'drift', 'speed', 'farneback', 'clouds', 'measure', 'vikos'],
  icon: 'Activity',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'object', description: 'Report: flow, the overall px/s vector per clip in input order.' } },
  props: {
    clips: { type: 'string', default: '', label: 'Clip paths, one per line', description: 'Clips to measure, one path per line.' },
    outJson: { type: 'string', default: '', label: 'Output json', description: 'JSON file for the full per-region results; empty skips it.' },
    contact: { type: 'string', default: '', label: 'Two "label=path" lines for the contact sheet', description: 'Exactly two "label=path" lines (row A, row B) for the contact sheet; anything else skips it.' },
    contactOut: { type: 'string', default: '', label: 'Contact sheet png', description: 'Contact sheet PNG; empty skips it.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const clips = String(P.clips).split('\n').map((l) => l.trim()).filter(Boolean);
  const rows = String(P.contact).split('\n').map((l) => l.trim()).filter(Boolean).flatMap((l) => {
    const i = l.indexOf('=');
    return [l.slice(0, i), l.slice(i + 1)];
  });
  context.outputs.info.set((await runStage('video_flow', { clips, out_json: P.outJson, contact: rows.length === 4 ? rows : null, contact_out: P.contactOut })) as Record<string, unknown>);
}
