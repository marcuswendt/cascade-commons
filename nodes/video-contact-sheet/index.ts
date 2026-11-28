// video-contact-sheet — one labelled row per clip, N evenly spaced frames each, as one PNG.
// `clips` is one "label=path" per line.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Video Contact Sheet',
  description: 'Writes one PNG with a labelled row per clip, each showing evenly spaced frames, to compare clips side by side. Needs ffmpeg and ffprobe. Kept for the one-call multi-clip comparison; for a single clip wire cascade.video.Frames into cascade.image.ContactSheet.',
  category: 'layout',
  tags: ['contact sheet', 'clips', 'frames', 'thumbnails', 'compare', 'overview'],
  icon: 'Grid',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'object', description: 'Report: image (the written path) and size [w, h].' } },
  props: {
    clips: { type: 'string', default: '', label: 'Clips, one "label=path" per line', description: 'One "label=path" per line; each clip becomes a row. Empty does nothing.' },
    frames: { type: 'int', default: 4, label: 'Frames per row', description: 'Frames per row, spaced evenly through the clip.' },
    thumbWidth: { type: 'int', default: 480, label: 'Thumbnail width (px)', description: 'Width of each frame thumbnail in pixels.' },
    out: { type: 'string', default: '', label: 'Output png', description: 'Sheet file (.png). Empty does nothing.' },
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
  context.outputs.info.set((await runStage('video_contact_sheet', { clips, frames: P.frames, thumb_w: P.thumbWidth, out: P.out })) as Record<string, unknown>);
}
