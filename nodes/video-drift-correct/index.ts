// video-drift-correct — keep a generated clip's cloud development and light, replace its net drift by the motion spec's
// px/s vectors per layer (sky sheared near-to-bank, fog, terrain locked). Vectors are "vx,vy" at 1280x720.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Video Drift Correct',
  icon: 'Wind',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'any' } },
  props: {
    src: { type: 'string', default: '', label: 'Source clip' },
    out: { type: 'string', default: '', label: 'Output mp4' },
    bank: { type: 'string', default: '6.8,-0.9', label: 'Mid bank vector px/s' },
    near: { type: 'string', default: '10,-1', label: 'Near cloud vector px/s' },
    fog: { type: 'string', default: '10,1.3', label: 'Fog vector px/s' },
    report: { type: 'string', default: '', label: 'Report json' },
    maskDump: { type: 'string', default: '', label: 'Fog mask png (frame index is appended)' },
    mask: { type: 'string', default: '', label: 'Guide mask png (R sky, G fog, B terrain) for another camera; empty = as-shot geometry' },
    staticTerrain: { type: 'bool', default: false, label: 'Terrain mask from frame 0 only' },
    skyMargin: { type: 'int', default: 24, label: 'Sky margin above the ridge (px)' },
    contact: { type: 'string', default: '', label: 'Two "label=path" lines for the contact sheet' },
    contactOut: { type: 'string', default: '', label: 'Contact sheet png (0, 8, 16, 24 s)' },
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
    await runStage('video_drift_correct', {
      src: P.src, out: P.out, bank: vec(P.bank), near: vec(P.near), fog: vec(P.fog), report: P.report,
      mask_dump: P.maskDump, mask: P.mask, static_terrain: P.staticTerrain, skyMargin: P.skyMargin, contact: rows.length === 4 ? rows : null, contact_out: P.contactOut,
    }),
  );
}
