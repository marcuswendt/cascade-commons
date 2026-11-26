// video-contact-sheet — one labelled row per clip, N evenly spaced frames each, as one PNG.
// `clips` is one "label=path" per line.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Video Contact Sheet',
  icon: 'Grid',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'any' } },
  props: {
    clips: { type: 'string', default: '', label: 'Clips, one "label=path" per line' },
    frames: { type: 'int', default: 4, label: 'Frames per row' },
    thumbWidth: { type: 'int', default: 480, label: 'Thumbnail width (px)' },
    out: { type: 'string', default: '', label: 'Output png' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const clips = String(P.clips)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const i = l.indexOf('=');
      return { label: l.slice(0, i), path: l.slice(i + 1) };
    });
  if (!clips.length || !P.out) return;
  context.outputs.info.set(await runStage('video_contact_sheet', { clips, frames: P.frames, thumb_w: P.thumbWidth, out: P.out }));
}
