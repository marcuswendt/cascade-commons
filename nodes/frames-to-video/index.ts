// frames-to-video — encode a rendered frame sequence (cascade render output) into an H.264 mp4 with
// ffmpeg. Off by default so it does nothing during a render; cook this node on its own afterwards
// with `enabled` on, then switch it back off. The encode is @field/cascade-kit/video's framesToMp4
// (the same ffmpeg arguments this node used; the old copy is in _archive/nodes/frames-to-video).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { framesToMp4 } from '@field/cascade-kit/video';
import { ROOT } from '../../lib/plotter-kit';

export const definition = {
  apiVersion: 1,
  label: 'Frames to Video',
  description: 'Encodes a rendered frame sequence into an H.264 mp4. Needs ffmpeg; off by default so it only runs when cooked on its own with enabled on.',
  category: 'video',
  tags: ['ffmpeg', 'mp4', 'h264', 'encode', 'sequence'],
  icon: 'Film',
  runsOn: 'server',
  inputs: {},
  outputs: {},
  props: {
    enabled: { type: 'bool', default: false, label: 'Encode when cooked', description: 'Encode when the node cooks; leave off during a render.' },
    frames: { type: 'string', default: 'renders/plotter-social/anim/foil.%04d.png', label: 'Frame pattern (ffmpeg %04d)', description: 'Project-relative frame path pattern with an ffmpeg counter such as %04d.' },
    startNumber: { type: 'int', default: 1, label: 'First frame number', description: 'Number of the first frame in the sequence.' },
    fps: { type: 'float', default: 30, label: 'Frames per second', description: 'Frame rate of the mp4.' },
    crf: { type: 'int', default: 16, label: 'Quality (CRF, lower = better)', description: 'H.264 quality (CRF); lower is better and larger.' },
    out: { type: 'string', default: 'renders/plotter-social/plotter-social.mp4', label: 'Output mp4', description: 'Project-relative output mp4 path.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!P.enabled) return;
  framesToMp4({ frames: P.frames, out: P.out, root: ROOT, fps: P.fps, startNumber: P.startNumber, crf: P.crf });
}
