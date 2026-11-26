// ntl-street-furniture — the street of the v2 tunnel between the gates (P371, 16 Nov 2026), all as
// light lines and solid shapes, never photos, no TfL or operator marks:
// - lamp posts on both kerbs, on their own clock (half a gate after each gate), each flickering on
//   its own: most steady, some buzzing, one dies and comes back
// - bus shelters: the glass box as a thin outline, a lit ad panel that is one solid colour block,
//   and a stop flag of our own shape (a diamond on a pole: no roundel, no bar-and-ring)
// - a zebra crossing: stripes on the road, amber beacon globes flashing on both kerbs
// - a run of railway-arch lockups along one wall: glowing arch doorways, some lit inside
// Positions are in gates along the ride clock (0 = the first gate), so it all keeps the rhythm.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { surface, writeImage } from 'cascade/image';
import { oklch } from '../../lib/plotter-pure';
import { hashN, makeCam, sstep, type Cam } from '../../lib/ntl-tunnel';
import { fillPoly, parse3, parseList, parseNums, rgba, strokeLine, type Score, type V3 } from '../../lib/ntl-tunnel-v2';

export const definition = {
  apiVersion: 1,
  label: 'NTL Street Furniture',
  description: 'Draws the street between the gates as light lines and solid shapes: flickering lamp posts, bus shelters, a zebra crossing with beacons and arch lockups.',
  category: 'project',
  tags: ['ntl', 'street', 'furniture', 'lamps'],
  icon: 'Lamp',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: { ride: { kind: 'data', type: 'object', description: 'The NTL Ride Score for this frame: size, time, camera position, gate spacing and street gain.' } },
  outputs: { image: { kind: 'data', type: 'image', description: 'The street furniture layer on transparent.' } },
  props: {
    focal: { type: 'float', default: 0.5, label: 'Focal length (x width)', description: 'Camera focal length as a multiple of the frame width.' },
    horizon: { type: 'float', default: 0.56, label: 'Horizon (x height)', description: 'Horizon line as a fraction of the frame height from the top.' },
    eye: { type: 'float', default: 1.4, label: 'Eye height above the road (m)', description: 'Camera height above the road in metres; sets the road level.' },
    kerb: { type: 'float', default: 2.5, label: 'Kerb line (m from centre)', description: 'Distance in metres from the centre to each kerb.' },
    lampOffset: { type: 'float', default: 0.5, label: 'Lamp posts: gates after each gate (0.5 = between)', description: 'Lamp post position after each gate, in gates (0.5 = halfway between).' },
    lampCount: { type: 'int', default: 9, label: 'Lamp post pairs', description: 'Number of lamp post pairs along the street.' },
    lampDies: { type: 'int', default: 2, label: 'The lamp that dies and comes back (pair index)', description: 'Pair index whose left lamp dies and stutters back on.' },
    lampColour: { type: 'string', default: '0.96, 0.05, 280', label: 'Lamp head (OKLCH)', description: 'Lamp head colour as OKLCH "L, C, h".' },
    poleColour: { type: 'string', default: '0.70, 0.08, 230', label: 'Pole line (OKLCH)', description: 'Lamp pole line colour as OKLCH "L, C, h".' },
    busStops: { type: 'string', default: '1.7 left, 3.35 right', label: 'Bus shelters (gate position and kerb)', description: 'Comma-separated shelters, each "<gate position> <left|right>".' },
    panels: { type: 'string', default: '#ff2fd0, #2b4dff', label: 'Ad panel solid colours, in order', description: 'Comma-separated hex colours for the shelter ad panels, used in turn.' },
    zebra: { type: 'float', default: 2.55, label: 'Zebra crossing at (gates; negative = none)', description: 'Zebra crossing position in gates; negative leaves it out.' },
    beacon: { type: 'string', default: '0.80, 0.17, 70', label: 'Beacon globe (OKLCH, amber)', description: 'Beacon globe colour as OKLCH "L, C, h".' },
    lockups: { type: 'string', default: '0.2, 0.95', label: 'Arch lockups along the right wall from, to (gates; empty = none)', description: 'Start and end of the arch lockup run in gates, "from, to"; empty leaves it out.' },
    far: { type: 'float', default: 90, label: 'Draw distance (m)', description: 'Items farther than this many metres ahead are not drawn; they fade in before it.' },
    halo: { type: 'float', default: 1, label: 'Soft wide pass under the light lines (1 = v2, 0 = hard lines only)', description: 'Strength of the soft wide glow under the light lines (0 = hard lines only).' },
  },
} as const satisfies NodeDefinition;

type Props = NodeExecutionContext<typeof definition>['props'];
type Ctx = { g: any; cam: Cam; P: Props; ride: Score; floor: number }; // eslint-disable-line @typescript-eslint/no-explicit-any

const col = (s: string, k = 1) => oklch(...(parse3(s).map((v, i) => (i === 0 ? v * k : v)) as V3));
const fade = (c: Ctx, z: number) => sstep(c.P.far, c.P.far * 0.4, z - c.ride.z) * c.ride.streetGain;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const ride = context.inputs.ride as Score;
  if (!ride?.W) throw new Error('ntl-street-furniture: wire an NTL Ride Score into ride');
  const out = surface(ride.W, ride.H);
  const g = out.context;
  g.clearRect(0, 0, ride.W, ride.H);
  g.lineCap = 'round';
  const c: Ctx = { g, cam: makeCam(ride.W, ride.H, P.focal, P.horizon, ride.z), P, ride, floor: -P.eye };
  const at = (u: number) => ride.archZ0 + u * ride.archSpacing;
  const visible = (z: number, back = 4) => z - ride.z > -back && z - ride.z < P.far;
  const lu = parseNums(P.lockups);
  if (lu.length === 2) lockups(c, at(lu[0]), at(lu[1]));
  if (P.zebra >= 0 && visible(at(P.zebra), 6)) zebra(c, at(P.zebra));
  const colours = parseList(P.panels);
  parseList(P.busStops).forEach((b, i) => {
    const [u, side] = b.split(/\s+/);
    const z = at(Number(u));
    if (visible(z, 6)) shelter(c, z, side === 'left' ? -1 : 1, colours[i % colours.length] ?? '#2b4dff');
  });
  for (let k = P.lampCount - 1; k >= 0; k--) {
    for (const sx of [-1, 1]) {
      const z = at(k + P.lampOffset) + (sx > 0 ? 0.9 : 0);
      if (visible(z)) lampPost(c, z, sx, k * 2 + (sx > 0 ? 1 : 0), k === P.lampDies && sx < 0);
    }
  }
  context.outputs.image.set(await writeImage(context, out.canvas, `${context.nodeId}.png`));
}

/** Additive light line with a soft wide pass under it. */
function glow(c: Ctx, pts: V3[], colour: [number, number, number], a: number, w: number) {
  c.g.globalCompositeOperation = 'lighter';
  if (c.P.halo > 0) strokeLine(c.g, c.cam, pts, rgba(colour, a * 0.22 * c.P.halo), w * 5, 2);
  strokeLine(c.g, c.cam, pts, rgba(colour, a), w, 0.7);
}

function lampLevel(c: Ctx, id: number, dies: boolean) {
  const t = c.ride.t, f = Math.floor(t * 24);
  const kind = hashN(id, 3, 51);
  if (dies) {
    // dies a moment after it comes into view, stutters back on
    const t0 = 5.6;
    if (t > t0 && t < t0 + 0.9) return hashN(id, f, 53) < 0.12 ? 0.6 : 0.02;
    if (t >= t0 + 0.9 && t < t0 + 1.4) return hashN(id, f, 55) < 0.55 ? 1 : 0.05;
  }
  if (kind < 0.35) return hashN(id, f, 57) < 0.3 ? 0.35 + 0.3 * hashN(id, f, 59) : 1; // buzzing
  return 0.92 + 0.08 * Math.sin(t * 9 + id);
}

function lampPost(c: Ctx, z: number, sx: number, id: number, dies: boolean) {
  const { P, floor } = c;
  const a = fade(c, z);
  if (a <= 0.01) return;
  const lv = lampLevel(c, id, dies);
  const x = sx * (P.kerb + 0.35), top = 3.6, armX = x - sx * 1.1;
  const pole = col(P.poleColour), head = col(P.lampColour);
  glow(c, [[x, floor, z], [x, top, z], [armX, top + 0.25, z]], pole, a * 0.75, 0.05);
  // head: a solid bar of light, and its cone on the road
  c.g.globalCompositeOperation = 'lighter';
  fillPoly(c.g, c.cam, [[armX - 0.3, top + 0.22, z - 0.12], [armX + 0.3, top + 0.22, z - 0.12], [armX + 0.3, top + 0.12, z + 0.12], [armX - 0.3, top + 0.12, z + 0.12]], rgba(head, a * lv));
  glow(c, [[armX - 0.3, top + 0.17, z], [armX + 0.3, top + 0.17, z]], head, a * lv, 0.14);
  fillPoly(c.g, c.cam, [[armX - 0.2, top + 0.1, z], [armX + 0.2, top + 0.1, z], [armX + 1.3, floor, z + 0.6], [armX - 1.3, floor, z + 0.6]], rgba(head, a * lv * 0.03));
  fillPoly(c.g, c.cam, [[armX - 1.4, floor, z - 1.2], [armX + 1.4, floor, z - 1.2], [armX + 1.4, floor, z + 1.4], [armX - 1.4, floor, z + 1.4]], rgba(head, a * lv * 0.06));
}

function shelter(c: Ctx, z: number, sx: number, panel: string) {
  const { P, floor } = c;
  const a = fade(c, z);
  const xi = sx * (P.kerb - 0.1), xo = sx * (P.kerb + 1.2), len = 3.8, top = 1.15;
  const frame = col('0.85, 0.08, 220');
  const E = (p: V3, q: V3) => glow(c, [p, q], frame, a * 0.85, 0.025);
  for (const zz of [z, z + len]) { E([xi, floor, zz], [xi, top, zz]); E([xo, floor, zz], [xo, top, zz]); E([xi, top, zz], [xo, top, zz]); }
  E([xi, top, z], [xi, top, z + len]); E([xo, top, z], [xo, top, z + len]); E([xi, floor + 0.3, z], [xi, floor + 0.3, z + len]);
  E([xo, floor + 0.3, z], [xo, floor + 0.3, z + len]);
  // glass: a faint cool sheen on the street side
  c.g.globalCompositeOperation = 'lighter';
  fillPoly(c.g, c.cam, [[xi, floor + 0.3, z], [xi, top, z], [xi, top, z + len], [xi, floor + 0.3, z + len]], rgba(frame, a * 0.05));
  // the ad panel at the near end, facing the camera: one solid colour block, lit, buzzing a little
  const v = parseInt(panel.replace('#', ''), 16);
  const pc: [number, number, number] = [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
  const buzz = hashN(Math.round(z), Math.floor(c.ride.t * 24), 61) < 0.06 ? 0.55 : 1;
  c.g.globalCompositeOperation = 'source-over';
  const x0 = xi + sx * 0.08, x1 = xo - sx * 0.08;
  fillPoly(c.g, c.cam, [[x0, floor + 0.35, z], [x0, top - 0.1, z], [x1, top - 0.1, z], [x1, floor + 0.35, z]], rgba(pc, a * buzz));
  glow(c, [[x0, floor + 0.35, z], [x0, top - 0.1, z], [x1, top - 0.1, z], [x1, floor + 0.35, z], [x0, floor + 0.35, z]], [1, 1, 1], a * 0.5, 0.02);
  // the stop flag: our own diamond on a pole at the kerb, ahead of the shelter
  const fz = z - 1.4, fx = sx * (P.kerb - 0.2), fy = 1.25, r = 0.38;
  glow(c, [[fx, floor, fz], [fx, fy - r, fz]], frame, a * 0.7, 0.03);
  c.g.globalCompositeOperation = 'source-over';
  fillPoly(c.g, c.cam, [[fx, fy + r, fz], [fx + r, fy, fz], [fx, fy - r, fz], [fx - r, fy, fz]], rgba([0.93, 0.95, 1], a));
  fillPoly(c.g, c.cam, [[fx, fy + r * 0.5, fz], [fx + r * 0.5, fy, fz], [fx, fy - r * 0.5, fz], [fx - r * 0.5, fy, fz]], rgba(pc, a));
}

function zebra(c: Ctx, z: number) {
  const { P, floor } = c;
  const a = fade(c, z);
  c.g.globalCompositeOperation = 'lighter';
  const w = col('0.9, 0.02, 250');
  for (let x = -P.kerb + 0.25; x < P.kerb - 0.2; x += 1.0) {
    fillPoly(c.g, c.cam, [[x, floor, z], [x + 0.5, floor, z], [x + 0.5, floor, z + 2.6], [x, floor, z + 2.6]], rgba(w, a * 0.32));
  }
  // beacons: black-and-white poles, amber globes flashing, the two kerbs alternating
  const amber = col(P.beacon);
  for (const [sx, zz] of [[-1, z - 0.4], [1, z - 0.4], [-1, z + 3], [1, z + 3]] as Array<[number, number]>) {
    const x = sx * (P.kerb + 0.15);
    for (let y = floor, i = 0; y < 1.0; y += 0.3, i++) glow(c, [[x, y, zz], [x, y + 0.3, zz]], i % 2 ? [0.25, 0.27, 0.35] : [0.9, 0.92, 1], a * 0.6, 0.06);
    const on = Math.floor(c.ride.t * 3 + (sx > 0 ? 1 : 0)) % 2 === 0 ? 1 : 0.12;
    const p = c.cam.f / Math.max(c.cam.near + 0.05, zz - c.cam.camZ);
    if (zz - c.cam.camZ < c.cam.near + 0.05) continue;
    const cx = c.cam.cx + x * p, cy = c.cam.cy - 1.2 * p, rr = 0.2 * p;
    const grad = c.g.createRadialGradient(cx, cy, 0, cx, cy, rr * 4);
    grad.addColorStop(0, rgba(amber, a * on));
    grad.addColorStop(0.25, rgba(amber, a * on * 0.85));
    grad.addColorStop(0.3, rgba(amber, a * on * 0.3));
    grad.addColorStop(1, rgba(amber, 0));
    c.g.fillStyle = grad;
    c.g.fillRect(cx - rr * 4, cy - rr * 4, rr * 8, rr * 8);
  }
}

function lockups(c: Ctx, za: number, zb: number) {
  const { P, floor } = c;
  const x = P.kerb + 1.4, line = col('0.78, 0.13, 290'), inside = col('0.55, 0.16, 255');
  for (let z = za, i = 0; z < zb; z += 3.1, i++) {
    if (z - c.ride.z < -3 || z - c.ride.z > P.far) continue;
    const a = fade(c, z), half = 1.15, spring = 0.5, rise = half;
    const arc: V3[] = [[x, floor, z - half]];
    for (let k = 0; k <= 16; k++) {
      const th = Math.PI - (Math.PI * k) / 16;
      arc.push([x, spring + Math.sin(th) * rise, z + Math.cos(th) * half]);
    }
    arc.push([x, floor, z + half]);
    if (hashN(i, 7, 71) < 0.45) {
      c.g.globalCompositeOperation = 'source-over';
      fillPoly(c.g, c.cam, arc, rgba(inside, a * 0.85));
    }
    glow(c, arc, line, a * 0.8, 0.05);
  }
}
