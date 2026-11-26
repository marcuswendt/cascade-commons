// vikos-bake — the Vikos ground from the photograph's own pixels (lib/capsule-bake.ts, the capsule-vikos 07a477b port of globe_prep).
// Writes three plates: height.png (R,G = 16-bit height 0..1, B = ridge mask), albedo.png (natural), albedo-amp.png (amplified).
// The plates are what the view-guide node renders from. `photo` is a 16:9 crop of the 4:3 frame, so the half-FOV tangents come from hfov.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { bakeVikos } from '../../lib/capsule-bake';
import { blankRaster, readRaster, writeRaster } from '../../lib/capsule-pixels';

export const definition = {
  apiVersion: 1,
  label: 'Vikos Bake (heightfield + albedo plates)',
  icon: 'Mountain',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'any' } },
  props: {
    photo: { type: 'string', default: '', label: 'Photo (16:9 crop)' },
    amplified: { type: 'string', default: '', label: 'Amplified photo (empty = same as photo)' },
    outDir: { type: 'string', default: '', label: 'Output folder' },
    hfov: { type: 'float', default: 72, label: 'Horizontal FOV of the plate (deg, estimated)' },
    n: { type: 'int', default: 384, label: 'Height grid edge' },
    na: { type: 'int', default: 512, label: 'Albedo grid edge' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!P.photo || !P.outDir) return;
  const photo = await readRaster({ path: P.photo });
  const amp = P.amplified ? await readRaster({ path: P.amplified }) : photo;
  const tanH = Math.tan((P.hfov * Math.PI) / 360);
  const b = bakeVikos(photo, amp, P.n, P.na, { h: tanH, v: (tanH * photo.height) / photo.width });
  const hr = blankRaster(b.n, b.n);
  for (let i = 0; i < b.n * b.n; i++) {
    const v = Math.round(Math.min(1, Math.max(0, b.height[i])) * 65535);
    hr.data[i * 4] = v >> 8;
    hr.data[i * 4 + 1] = v & 255;
    hr.data[i * 4 + 2] = Math.round(Math.min(1, Math.max(0, b.land[i])) * 255);
  }
  const mk = (bytes: Uint8Array) => {
    const r = blankRaster(b.na, b.na);
    r.data.set(bytes);
    return r;
  };
  const dir = P.outDir.replace(/\/$/, '');
  await writeRaster(hr, `${dir}/height.png`);
  await writeRaster(mk(b.albedoA), `${dir}/albedo.png`);
  await writeRaster(mk(b.albedoB), `${dir}/albedo-amp.png`);
  context.outputs.info.set({ dir, n: b.n, na: b.na, tanH, note: 'height = (R*256+G)/65535, mask = B/255' });
}
