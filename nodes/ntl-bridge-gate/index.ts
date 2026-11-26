// ntl-bridge-gate — the clock layer of the tunnel: the Cambridge Heath rail bridge over Mare Street,
// rebuilt as light lines, coming round on the ride clock (every 4⅓ beats) and passing overhead as a
// gate. Each bridge is a segmental arch ring (front and back face), its piers and the deck line,
// coloured teal at the feet to lavender at the crown, blended in OKLCH. Far bridges are a faint
// outline of the tunnel ahead; the near one rises from the dark, flares and passes over the camera.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { surface, writeImage } from 'cascade/image';
import { oklch } from '../../lib/plotter-pure';
import { makeCam, project, sstep, type Cam, type Ride } from '../../lib/ntl-tunnel';

export const definition = {
  apiVersion: 1,
  label: 'NTL Bridge Gate',
  description: 'Draws the arched rail bridges on the ride clock as teal-to-lavender light lines that rise from the dark and pass overhead as a gate.',
  category: 'project',
  tags: ['ntl', 'bridge', 'arch', 'gate'],
  icon: 'Spline',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: { ride: { kind: 'data', type: 'object', description: 'The NTL Ride Clock or Ride Score for this frame: camera position and gate spacing.' } },
  outputs: { image: { kind: 'data', type: 'image', description: 'The bridge layer, light on black.' } },
  props: {
    width: { type: 'int', default: 960, label: 'Width (960 = 50% preview of 1920)', description: 'Output width in pixels (min 16), unless size is on.' },
    height: { type: 'int', default: 540, label: 'Height', description: 'Output height in pixels (min 16), unless size is on.' },
    focal: { type: 'float', default: 0.52, label: 'Focal length (x width)', description: 'Camera focal length as a multiple of the frame width.' },
    horizon: { type: 'float', default: 0.58, label: 'Horizon (x height from the top)', description: 'Horizon line as a fraction of the frame height from the top.' },
    eye: { type: 'float', default: 1.4, label: 'Eye height above the road (m)', description: 'Camera height above the road in metres; sets where the piers meet the ground.' },
    span: { type: 'float', default: 3.6, label: 'Half span between the piers (m)', description: 'Distance in metres from the centre line to each pier.' },
    spring: { type: 'float', default: 1.9, label: 'Arch springs at, above eye (m)', description: 'Height in metres above eye level where the arch starts to curve.' },
    rise: { type: 'float', default: 1.5, label: 'Arch rise (m)', description: 'Height in metres of the arch crown above its springing line.' },
    ring: { type: 'float', default: 0.45, label: 'Arch ring depth (m)', description: 'Radial depth in metres of the arch ring (inner to outer line).' },
    thickness: { type: 'float', default: 1.8, label: 'Bridge depth along the street (m)', description: 'Depth in metres between the bridge’s front and back faces.' },
    feet: { type: 'string', default: '0.80, 0.13, 195', label: 'Feet colour (OKLCH L, C, h): teal', description: 'Colour at the arch feet as OKLCH "L, C, h".' },
    crown: { type: 'string', default: '0.78, 0.12, 300', label: 'Crown colour (OKLCH L, C, h): lavender', description: 'Colour at the arch crown as OKLCH "L, C, h".' },
    lightUp: { type: 'float', default: 16, label: 'Lights up from (m ahead)', description: 'Distance in metres ahead at which a bridge starts to brighten.' },
    full: { type: 'float', default: 4, label: 'Full bright at (m ahead)', description: 'Distance in metres ahead at which a bridge is fully bright.' },
    ghost: { type: 'float', default: 0.07, label: 'Far bridges, outline brightness', description: 'Brightness (0 to 1) of bridges not yet lit up.' },
    flash: { type: 'float', default: 0.16, label: 'Wash as it passes overhead', description: 'Strength of the coloured wash down the frame as a bridge passes overhead (0 = off).' },
    count: { type: 'int', default: 4, label: 'Bridges drawn ahead', description: 'Number of upcoming bridges drawn.' },
    only: { type: 'string', default: '', label: 'Only these gates on the clock (0 = first; empty = every gate)', description: 'Comma-separated gate indices to draw; empty draws every gate.' },
    size: { type: 'bool', default: false, label: 'Take width and height from the ride (an NTL Ride Score)', description: 'When on, the output size comes from the ride score instead of width and height.' },
    halo: { type: 'float', default: 1, label: 'Soft wide pass under the lines (1 = as before, 0 = hard lines only)', description: 'Strength of the soft wide glow under the lines (0 = hard lines only).' },
  },
} as const satisfies NodeDefinition;

const parse3 = (s: string): [number, number, number] => {
  const v = String(s).split(',').map((x) => Number(x.trim()));
  return [v[0] || 0, v[1] || 0, v[2] || 0];
};

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const ride = context.inputs.ride as Ride & { W?: number; H?: number };
  if (!ride) throw new Error('ntl-bridge-gate: wire an NTL Ride Clock into ride');
  const W = Math.max(16, P.size && ride.W ? ride.W : P.width), H = Math.max(16, P.size && ride.H ? ride.H : P.height);
  const only = String(P.only).split(',').map((s) => s.trim()).filter(Boolean).map(Number);
  const out = surface(W, H);
  const g = out.context;
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  const cam = makeCam(W, H, P.focal, P.horizon, ride.z);
  const feet = parse3(P.feet), crown = parse3(P.crown);
  // first bridge not yet fully passed
  const k0 = Math.max(0, Math.ceil((ride.z - P.thickness - ride.archZ0) / ride.archSpacing));
  let wash = 0;
  for (let k = k0 + P.count - 1; k >= k0; k--) {
    if (only.length && !only.includes(k)) continue;
    const zb = ride.archZ0 + k * ride.archSpacing;
    const dist = zb - ride.z;
    const lit = P.ghost + (1 - P.ghost) * sstep(P.lightUp, P.full, dist);
    if (dist < 2.5 && dist > -P.thickness) wash = Math.max(wash, 1 - Math.abs(dist - 0.3) / 2.6);
    drawBridge(g, cam, zb, lit, P, feet, crown);
  }
  if (wash > 0 && P.flash > 0) {
    // the bridge overhead throws its light down the frame: a lavender-teal wash from the top
    const grad = g.createLinearGradient(0, 0, 0, H);
    const [r1, g1, b1] = oklch(crown[0] * 0.6, crown[1] * 0.8, crown[2]);
    const [r2, g2, b2] = oklch(feet[0] * 0.5, feet[1] * 0.8, feet[2]);
    const a = P.flash * wash;
    grad.addColorStop(0, `rgba(${(r1 * 255) | 0},${(g1 * 255) | 0},${(b1 * 255) | 0},${a})`);
    grad.addColorStop(0.55, `rgba(${(r2 * 255) | 0},${(g2 * 255) | 0},${(b2 * 255) | 0},${a * 0.35})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
  }
  g.globalCompositeOperation = 'source-over';
  context.outputs.image.set(await writeImage(context, out.canvas, `${context.nodeId}.png`));
}

type Props = NodeExecutionContext<typeof definition>['props'];
type V3 = [number, number, number];

/** colour along the arch: 0 at the feet, 1 at the crown, interpolated in OKLCH on the short hue arc */
function colourAt(t: number, feet: V3, crown: V3, lit: number) {
  let dh = crown[2] - feet[2];
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  const [r, g, b] = oklch(feet[0] + (crown[0] - feet[0]) * t, feet[1] + (crown[1] - feet[1]) * t, feet[2] + dh * t);
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${Math.min(1, lit)})`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function drawBridge(g: any, cam: Cam, zb: number, lit: number, P: Props, feet: V3, crown: V3) {
  const S = P.span, rise = P.rise, ys = P.spring;
  // segmental arch through (-S, ys), (0, ys + rise), (S, ys)
  const R = (S * S + rise * rise) / (2 * rise), yc = ys + rise - R, th0 = Math.asin(Math.min(1, S / R));
  const floor = -P.eye;
  // world polylines with a 0..1 colour parameter per point
  const lines: Array<{ pts: Array<[number, number, number, number]>; w: number }> = [];
  for (const dz of [0, P.thickness]) {
    for (const dr of [0, P.ring]) {
      const pts: Array<[number, number, number, number]> = [];
      for (let i = 0; i <= 48; i++) {
        const th = -th0 + (2 * th0 * i) / 48;
        pts.push([(R + dr) * Math.sin(th), yc + (R + dr) * Math.cos(th), zb + dz, 1 - Math.abs(th) / th0]);
      }
      lines.push({ pts, w: dr === 0 ? 0.07 : 0.045 });
    }
    // piers, and the deck line across the top
    const ySpringOuter = yc + (R + P.ring) * Math.cos(th0);
    for (const sx of [-1, 1]) {
      lines.push({ pts: [[sx * S, floor, zb + dz, 0], [sx * S, ys, zb + dz, 0]], w: 0.06 });
      lines.push({ pts: [[sx * (S + P.ring * Math.sin(th0)), floor, zb + dz, 0], [sx * (R + P.ring) * Math.sin(th0), ySpringOuter, zb + dz, 0]], w: 0.04 });
    }
    const deck = ys + rise + P.ring + 0.35;
    lines.push({ pts: [[-S - 0.6, deck, zb + dz, 0.6], [0, deck, zb + dz, 1], [S + 0.6, deck, zb + dz, 0.6]], w: 0.05 });
  }
  // the two faces joined at the feet and the crown
  for (const sx of [-1, 0, 1]) {
    const y = sx === 0 ? ys + rise : ys;
    lines.push({ pts: [[sx * S, y, zb, sx === 0 ? 1 : 0], [sx * S, y, zb + P.thickness, sx === 0 ? 1 : 0]], w: 0.04 });
  }
  // one path per line (additive joints would flare); colour runs feet -> crown as a screen gradient
  // sampled from the OKLCH blend, so the blend itself is OKLCH
  for (const pass of [0, 1]) {
    if (pass === 0 && P.halo <= 0) continue;
    for (const ln of lines) {
      const z = ln.pts[0][2];
      const pf = project(cam, 0, ys, z), pc = project(cam, 0, ys + rise, z);
      if (!pf || !pc) continue;
      const alpha = pass === 0 ? lit * 0.2 * P.halo : lit;
      const grad = g.createLinearGradient(0, pf[1], 0, pc[1]);
      for (let i = 0; i <= 6; i++) grad.addColorStop(i / 6, colourAt(i / 6, feet, crown, alpha));
      const px = (cam.f / (z - cam.camZ)) * ln.w; // line width in pixels from metres
      g.strokeStyle = grad;
      g.lineWidth = pass === 0 ? Math.max(3, px * 5) : Math.max(0.8, px);
      g.beginPath();
      let open = false;
      for (const p of ln.pts) {
        const q = project(cam, p[0], p[1], p[2]);
        if (!q) { open = false; continue; }
        if (open) g.lineTo(q[0], q[1]); else { g.moveTo(q[0], q[1]); open = true; }
      }
      g.stroke();
    }
  }
}
