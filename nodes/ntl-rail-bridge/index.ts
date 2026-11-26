// ntl-rail-bridge — the gate of the v2 tunnel (P371, 16 Nov 2026): the overground rail bridge over
// Mare Street at Hackney Central, abstracted. A flat steel span, not an arch: a deck slab as a solid
// block of colour, a plate-girder edge along its face (outline, stiffeners, rows of rivet dots in
// light), abutment walls at the kerbs, cross-beams and a row of lamps on the underside that strobe
// overhead as the camera passes under. On the ride's gate clock at the listed gates only, so arches
// (v1's gate) can take the others. No operator marks of any kind.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { surface, writeImage } from 'cascade/image';
import { oklch } from '../../lib/plotter-pure';
import { makeCam, sstep, type Cam } from '../../lib/ntl-tunnel';
import { fillPoly, parse3, parseNums, rgba, strokeLine, type Score, type V3 } from '../../lib/ntl-tunnel-v2';

export const definition = {
  apiVersion: 1,
  label: 'NTL Rail Bridge',
  icon: 'TrainTrack',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: { ride: { kind: 'data', type: 'any' } },
  outputs: { image: { kind: 'data', type: 'image' } },
  props: {
    at: { type: 'string', default: '1, 2, 4', label: 'Gates on the clock that are rail bridges (0 = first)' },
    focal: { type: 'float', default: 0.5, label: 'Focal length (x width)' },
    horizon: { type: 'float', default: 0.56, label: 'Horizon (x height)' },
    eye: { type: 'float', default: 1.4, label: 'Eye height above the road (m)' },
    under: { type: 'float', default: 2.6, label: 'Deck underside above eye (m)' },
    slab: { type: 'float', default: 0.7, label: 'Deck slab depth (m)' },
    girder: { type: 'float', default: 1.1, label: 'Girder edge height above the slab (m)' },
    length: { type: 'float', default: 7, label: 'Bridge depth along the street (m)' },
    half: { type: 'float', default: 12, label: 'Half width of the span drawn (m)' },
    kerb: { type: 'float', default: 3.6, label: 'Abutments at (m from centre)' },
    face: { type: 'string', default: '0.30, 0.15, 268', label: 'Slab face, solid (OKLCH)' },
    girderFill: { type: 'string', default: '0.46, 0.17, 258', label: 'Girder band, solid (OKLCH)' },
    line: { type: 'string', default: '0.86, 0.10, 205', label: 'Girder light lines (OKLCH)' },
    lamp: { type: 'string', default: '0.95, 0.04, 240', label: 'Underside lamps (OKLCH)' },
    lightUp: { type: 'float', default: 34, label: 'Lights up from (m ahead)' },
    full: { type: 'float', default: 9, label: 'Full at (m ahead)' },
    ghost: { type: 'float', default: 0.12, label: 'Far outline' },
    halo: { type: 'float', default: 1, label: 'Soft wide pass under the light lines (1 = v2, 0 = hard lines only)' },
  },
} as const satisfies NodeDefinition;

type Props = NodeExecutionContext<typeof definition>['props'];

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const ride = context.inputs.ride as Score;
  if (!ride?.W) throw new Error('ntl-rail-bridge: wire an NTL Ride Score into ride');
  const W = ride.W, H = ride.H;
  const out = surface(W, H);
  const g = out.context;
  g.clearRect(0, 0, W, H);
  g.lineCap = 'round';
  const cam = makeCam(W, H, P.focal, P.horizon, ride.z);
  const gates = parseNums(P.at).map((k) => ride.archZ0 + k * ride.archSpacing).sort((a, b) => b - a);
  for (const zb of gates) {
    const dist = zb - ride.z;
    if (dist < -P.length - 1 || dist > 120) continue;
    const lit = (P.ghost + (1 - P.ghost) * sstep(P.lightUp, P.full, dist)) * ride.streetGain;
    drawBridge(g, cam, zb, lit, P, ride);
  }
  context.outputs.image.set(await writeImage(context, out.canvas, `${context.nodeId}.png`));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function drawBridge(g: any, cam: Cam, z0: number, lit: number, P: Props, ride: Score) {
  const col = (s: string, k = 1) => oklch(...(parse3(s).map((v, i) => (i === 0 ? v * k : v)) as V3));
  const z1 = z0 + P.length;
  const yU = P.under, yS = P.under + P.slab, yG = yS + P.girder, floor = -P.eye, hw = P.half, kb = P.kerb;
  const quad = (a: V3, b: V3, c: V3, d: V3, s: string) => fillPoly(g, cam, [a, b, c, d], s);
  g.globalCompositeOperation = 'source-over';
  // abutments: solid walls at both kerbs, under the deck
  for (const sx of [-1, 1]) {
    quad([sx * kb, floor, z0], [sx * kb, yU, z0], [sx * kb, yU, z1], [sx * kb, floor, z1], rgba(col(P.face, 0.2), 0.9 * lit));
    quad([sx * kb, floor, z0], [sx * kb, yU, z0], [sx * hw, yU, z0], [sx * hw, floor, z0], rgba(col(P.face, 0.35), 0.95 * lit));
  }
  // underside (seen once the deck is overhead): a dark beat, lit only by its strobing lamps; then
  // the slab face and the girder band on top of it
  quad([-hw, yU, z0], [hw, yU, z0], [hw, yU, z1], [-hw, yU, z1], rgba(col(P.face, 0.16), 0.95 * lit));
  quad([-hw, yU, z0], [hw, yU, z0], [hw, yS, z0], [-hw, yS, z0], rgba(col(P.face), lit));
  quad([-hw, yS, z0], [hw, yS, z0], [hw, yG, z0], [-hw, yG, z0], rgba(col(P.girderFill), lit));
  // light: the girder edge, stiffeners, rivet rows, the deck lines; additive
  g.globalCompositeOperation = 'lighter';
  const L = col(P.line);
  const glow = (pts: V3[], w: number, a: number) => {
    if (P.halo > 0) strokeLine(g, cam, pts, rgba(L, a * lit * 0.25 * P.halo), w * 5, 2);
    strokeLine(g, cam, pts, rgba(L, a * lit), w, 0.8);
  };
  for (const y of [yU, yS, yG, yG + 0.08]) glow([[-hw, y, z0], [hw, y, z0]], 0.05, 1);
  glow([[-hw, yG, z1], [hw, yG, z1]], 0.04, 0.6);
  glow([[-hw, yU, z1], [hw, yU, z1]], 0.04, 0.5);
  for (let x = -hw + 0.3; x <= hw; x += 0.85) glow([[x, yS, z0], [x, yG, z0]], 0.03, 0.55);
  // rivets: rows of dots along the girder's top and bottom flange
  g.fillStyle = rgba(L, lit);
  for (const y of [yS + 0.12, yG - 0.12]) {
    for (let x = -hw + 0.1; x <= hw; x += 0.28) {
      const p = cam.f / (z0 - cam.camZ);
      if (z0 - cam.camZ < cam.near + 0.05) break;
      const sx = cam.cx + x * p, sy = cam.cy - y * p, r = Math.max(0.6, 0.035 * p);
      if (sx < -r || sx > cam.W + r) continue;
      g.fillRect(sx - r, sy - r, 2 * r, 2 * r);
    }
  }
  // the underside: cross-beams every 0.8 m and two rows of lamps that strobe overhead
  for (let z = z0; z <= z1; z += 0.8) glow([[-kb, yU - 0.02, z], [kb, yU - 0.02, z]], 0.04, 0.45);
  for (const sx of [-1, 1]) glow([[sx * kb, floor, z0], [sx * kb, yU, z0]], 0.05, 0.8);
  const lamp = col(P.lamp);
  for (let z = z0 + 0.6, i = 0; z < z1; z += 1.6, i++) {
    for (const sx of [-1.7, 1.7]) {
      const buzz = 0.75 + 0.25 * Math.sin(ride.t * 43 + i * 1.7 + sx);
      fillPoly(g, cam, [[sx - 0.35, yU - 0.03, z], [sx + 0.35, yU - 0.03, z], [sx + 0.35, yU - 0.03, z + 0.25], [sx - 0.35, yU - 0.03, z + 0.25]], rgba(lamp, lit * buzz));
    }
  }
  g.globalCompositeOperation = 'source-over';
}
