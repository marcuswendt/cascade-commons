// video-drift-correct — keep a generated clip's cloud development and light, replace its net drift by the motion spec's
// px/s vectors per layer (sky sheared near-to-bank, fog, terrain locked). Vectors are "vx,vy" at 1280x720.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Video Drift Correct',
  description: 'Keeps a generated landscape clip\'s cloud development and light but replaces its net drift with set per-layer motion vectors (sky bank, near cloud, fog; terrain locked), written as a new mp4. Needs OpenCV and ffmpeg.',
  category: 'video',
  tags: ['drift', 'motion', 'clouds', 'fog', 'stabilise', 'retime', 'optical flow', 'vikos'],
  icon: 'Wind',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'object', description: 'Report: frames, the clip\'s measured drift per layer (px/s) and the applied offsets at 0/8/16/24 s, plus geometry when a guide mask is set; empty when only the contact sheet ran.' } },
  props: {
    src: { type: 'string', default: '', label: 'Source clip', description: 'Clip to correct; with Source or Output empty only the contact sheet runs.' },
    out: { type: 'string', default: '', label: 'Output mp4', description: 'Corrected clip (.mp4).' },
    bank: { type: 'string', default: '6.8,-0.9', label: 'Mid bank vector px/s', description: 'Target motion "vx,vy" of the mid cloud bank in px/s at 1280x720.' },
    near: { type: 'string', default: '10,-1', label: 'Near cloud vector px/s', description: 'Target motion "vx,vy" of the near cloud in px/s at 1280x720; the sky is sheared from near to bank.' },
    fog: { type: 'string', default: '10,1.3', label: 'Fog vector px/s', description: 'Target motion "vx,vy" of the fog layer in px/s at 1280x720.' },
    report: { type: 'string', default: '', label: 'Report json', description: 'JSON file for the correction report; empty skips it.' },
    maskDump: { type: 'string', default: '', label: 'Fog mask png (frame index is appended)', description: 'Debug: PNG path for the fog mask per frame (frame index appended); empty skips it.' },
    mask: { type: 'string', default: '', label: 'Guide mask png (R sky, G fog, B terrain) for another camera; empty = as-shot geometry', description: 'Guide mask PNG for another camera view (R sky, G fog, B terrain); empty uses the as-shot geometry.' },
    staticTerrain: { type: 'bool', default: false, label: 'Terrain mask from frame 0 only', description: 'Take the terrain mask from frame 0 only instead of every frame.' },
    skyMargin: { type: 'int', default: 24, label: 'Sky margin above the ridge (px)', description: 'Sky margin above the ridge in pixels, used with a guide mask.' },
    contact: { type: 'string', default: '', label: 'Two "label=path" lines for the contact sheet', description: 'Exactly two "label=path" lines (row A, row B) for the contact sheet; anything else skips it.' },
    contactOut: { type: 'string', default: '', label: 'Contact sheet png (0, 8, 16, 24 s)', description: 'Contact sheet PNG with frames at 0, 8, 16 and 24 s; empty skips it.' },
  },
} as const satisfies NodeDefinition;

const vec = (s: string) => String(s).split(',').map(Number);

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const rows = String(P.contact).split('\n').map((l) => l.trim()).filter(Boolean).flatMap((l) => {
    const i = l.indexOf('=');
    return [l.slice(0, i), l.slice(i + 1)];
  });
  context.outputs.info.set(
    (await runStage('video_drift_correct', {
      src: P.src, out: P.out, bank: vec(P.bank), near: vec(P.near), fog: vec(P.fog), report: P.report,
      mask_dump: P.maskDump, mask: P.mask, static_terrain: P.staticTerrain, skyMargin: P.skyMargin, contact: rows.length === 4 ? rows : null, contact_out: P.contactOut,
    })) as Record<string, unknown>,
  );
}
