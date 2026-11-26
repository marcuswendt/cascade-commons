// frames-to-video — encode a rendered frame sequence (cascade render output) into an H.264 mp4 with
// ffmpeg. Off by default so it does nothing during a render; cook this node on its own afterwards
// with `enabled` on, then switch it back off.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { abs } from '../../lib/plotter-kit';

export const definition = {
  apiVersion: 1,
  label: 'Frames to Video',
  icon: 'Film',
  runsOn: 'server',
  inputs: {},
  outputs: {},
  props: {
    enabled: { type: 'bool', default: false, label: 'Encode when cooked' },
    frames: { type: 'string', default: 'renders/plotter-social/anim/foil.%04d.png', label: 'Frame pattern (ffmpeg %04d)' },
    startNumber: { type: 'int', default: 1, label: 'First frame number' },
    fps: { type: 'float', default: 30, label: 'Frames per second' },
    crf: { type: 'int', default: 16, label: 'Quality (CRF, lower = better)' },
    out: { type: 'string', default: 'renders/plotter-social/plotter-social.mp4', label: 'Output mp4' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!P.enabled) return;
  const out = abs(P.out);
  mkdirSync(dirname(out), { recursive: true });
  const args = ['-y', '-v', 'error', '-framerate', String(P.fps), '-start_number', String(P.startNumber), '-i', abs(P.frames),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', String(P.crf), '-preset', 'slow', '-movflags', '+faststart', out];
  let last: unknown = null;
  for (const bin of ['ffmpeg', '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']) {
    try { execFileSync(bin, args); return; } catch (e) { last = e; }
  }
  throw new Error(`ffmpeg failed: ${String(last).slice(0, 400)}`);
}
