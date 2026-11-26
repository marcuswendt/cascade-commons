// ntl-details-layer — the street details of the v2 tunnel (P371, 16 Nov 2026), mounted close to the
// rider's line on brackets from the wall and on posts from the kerb, densely between the long fascia
// signs, so they whip past large. Added as light. The pharmacy cross flickers and pulses; traffic
// lights change state (the texture is cut into three bands, top/middle/bottom, lit in turn).
// No details in the folder: a black layer, and the finish adds nothing.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { readImage, surface, writeImage } from 'cascade/image';
import { fog, hashN, makeCam, project, rng, type Cam } from '../../lib/ntl-tunnel';
import { strokeLine, type Detail, type Score } from '../../lib/ntl-tunnel-v2';

export const definition = {
  apiVersion: 1,
  label: 'NTL Street Details Layer',
  description: 'Mounts the street details on brackets and posts close to the rider’s line and draws them as animated light in perspective, with fog and motion blur.',
  category: 'project',
  tags: ['ntl', 'details', 'tunnel', 'render'],
  icon: 'Sparkles',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {
    details: { kind: 'data', type: 'array', description: 'Keyed street details (from NTL Street Details); empty gives a black layer.' },
    ride: { kind: 'data', type: 'object', description: 'The NTL Ride Score for this frame: size, time, camera position, speed and sign gain.' },
  },
  outputs: { image: { kind: 'data', type: 'image', description: 'The details layer, light on black.' } },
  props: {
    focal: { type: 'float', default: 0.5, label: 'Focal length (x width)', description: 'Camera focal length as a multiple of the frame width.' },
    horizon: { type: 'float', default: 0.56, label: 'Horizon (x height)', description: 'Horizon line as a fraction of the frame height from the top.' },
    gap: { type: 'float', default: 2.1, label: 'Mean gap between details (m)', description: 'Average gap in metres between details along the street.' },
    length: { type: 'float', default: 330, label: 'Street length to fill (m)', description: 'Length of street in metres filled with details.' },
    wall: { type: 'float', default: 3.2, label: 'Wall (bracket root, m from centre)', description: 'Distance in metres from the centre to the wall brackets (the layout uses a fixed 3.2 m).' },
    inner: { type: 'string', default: '0.8, 2.0', label: 'Detail centre from the rider’s line (m, min, max)', description: 'Range "min, max" in metres for a detail’s distance from the rider’s line.' },
    size: { type: 'string', default: '0.5, 1.3', label: 'Detail size (m, min, max)', description: 'Range "min, max" in metres for a detail’s width.' },
    clear: { type: 'float', default: 14, label: 'Fog starts (m)', description: 'Distance in metres before fog starts to dim details.' },
    depth: { type: 'float', default: 30, label: 'Fog depth (m)', description: 'Distance in metres over which fog fades a detail out.' },
    subframes: { type: 'int', default: 3, label: 'Motion-blur sub-frames', description: 'Number of moments inside the shutter drawn and added (1 = no blur).' },
    shutter: { type: 'float', default: 0.6, label: 'Shutter (x frame)', description: 'Motion-blur shutter length as a fraction of one frame.' },
    gain: { type: 'float', default: 1.2, label: 'Layer gain', description: 'Overall brightness multiplier for the layer.' },
    seed: { type: 'int', default: 9, label: 'Seed', description: 'Random seed for the detail placement.' },
  },
} as const satisfies NodeDefinition;

type Mount = { d: Detail; side: number; x: number; y: number; z: number; w: number; post: boolean; seed: number };

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const ride = context.inputs.ride as Score;
  if (!ride?.W) throw new Error('ntl-details-layer: wire an NTL Ride Score into ride');
  const W = ride.W, H = ride.H;
  const details = (context.inputs.details ?? []) as Detail[];
  const out = surface(W, H);
  const g = out.context;
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  if (details.length) {
    const mounts = place(details, P);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tex = new Map<string, any>();
    for (const m of mounts) if (!tex.has(m.d.tex)) tex.set(m.d.tex, await readImage(context, m.d.tex));
    g.globalCompositeOperation = 'lighter';
    const n = Math.max(1, P.subframes);
    const master = P.gain * ride.signGain;
    for (let k = 0; k < n; k++) {
      const dt = n === 1 ? 0 : ((k / (n - 1)) - 0.5) * P.shutter / ride.fps;
      const t = ride.t + dt;
      const cam = makeCam(W, H, P.focal, P.horizon, ride.z + dt * ride.speed);
      for (let i = mounts.length - 1; i >= 0; i--) {
        const m = mounts[i];
        const dist = m.z - cam.camZ;
        if (dist < 0.4 || dist > 80) continue;
        const v = fog(dist, P.clear, P.depth) * master / n;
        if (v < 0.002) continue;
        drawMount(g, cam, m, tex.get(m.d.tex), v, t);
      }
    }
    g.globalCompositeOperation = 'source-over';
  }
  context.outputs.image.set(await writeImage(context, out.canvas, `${context.nodeId}.png`));
}

function place(details: Detail[], P: NodeExecutionContext<typeof definition>['props']) {
  const r = rng(P.seed * 4099 + 3);
  const [i0, i1] = String(P.inner).split(',').map(Number);
  const [s0, s1] = String(P.size).split(',').map(Number);
  const out: Mount[] = [];
  let deck: Detail[] = [];
  for (let z = 4, i = 0; z < P.length; z += P.gap * (0.5 + r()), i++) {
    if (!deck.length) { deck = details.slice(); for (let j = deck.length - 1; j > 0; j--) { const q = Math.floor(r() * (j + 1)); [deck[j], deck[q]] = [deck[q], deck[j]]; } }
    const d = deck.pop()!;
    const side = r() < 0.5 ? -1 : 1;
    const post = d.kind === 'traffic' || r() < 0.3;
    const w = (s0 + (s1 - s0) * r()) * (d.aspect > 2 ? 1.6 : 1);
    out.push({ d, side, x: side * (i0 + (i1 - i0) * r()), y: post ? 0.4 + 0.8 * r() : 1.0 + 1.6 * r(), z, w, post, seed: i * 13 + 7 });
  }
  return out;
}

/** What a detail's light does now: the cross flickers and pulses, the rest hum. Per band for traffic lights. */
function level(m: Mount, t: number, band: number) {
  const f = Math.floor(t * 24);
  if (m.d.kind === 'cross') {
    const episode = hashN(m.seed, Math.floor(t * 3), 3) < 0.35;
    return episode ? (hashN(m.seed, f, 5) < 0.5 ? 0.1 : 1) : 0.75 + 0.25 * Math.sin(t * 12 + m.seed);
  }
  if (m.d.kind === 'traffic') {
    const state = Math.floor(t / 0.8 + hashN(m.seed, 9) * 3) % 3; // red, amber, green in turn
    return band === state ? 1 : 0.08;
  }
  if (m.d.kind === 'lamp') return 0.85 + 0.15 * hashN(m.seed, f >> 1, 7);
  return hashN(m.seed, f, 11) < 0.03 ? 0.4 : 1;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function drawMount(g: any, cam: Cam, m: Mount, tex: any, v: number, t: number) {
  const h = m.w / m.d.aspect;
  const tl = project(cam, m.x - m.w / 2, m.y + h / 2, m.z), br = project(cam, m.x + m.w / 2, m.y - h / 2, m.z);
  if (!tl || !br) return;
  // the mount: a bracket from the wall, or a post from the kerb, as a thin cool line
  const root: [number, number, number] = m.post ? [m.x, -1.4, m.z] : [m.side * 3.2, m.y + h / 2 + 0.15, m.z];
  const tip: [number, number, number] = m.post ? [m.x, m.y - h / 2, m.z] : [m.x, m.y + h / 2 + 0.15, m.z];
  strokeLine(g, cam, [root, tip], `rgba(120,150,230,${Math.min(1, v * 0.9)})`, 0.04, 0.8);
  if (!m.post) strokeLine(g, cam, [[m.x, m.y + h / 2 + 0.15, m.z], [m.x, m.y + h / 2, m.z]], `rgba(120,150,230,${Math.min(1, v * 0.9)})`, 0.03, 0.7);
  const x0 = tl[0], y0 = tl[1], dw = br[0] - tl[0], dh = br[1] - tl[1];
  if (x0 > cam.W || x0 + dw < 0 || y0 > cam.H || y0 + dh < 0) return;
  const TW = tex.width, TH = tex.height;
  const bands = m.d.kind === 'traffic' ? 3 : 1;
  for (let b = 0; b < bands; b++) {
    let a = v * level(m, t, b);
    // traffic lights stand upright: bands top to bottom; a wide one runs left to right
    const vert = m.d.aspect <= 1;
    while (a > 0.002) {
      g.globalAlpha = Math.min(1, a);
      if (bands === 1) g.drawImage(tex, 0, 0, TW, TH, x0, y0, dw, dh);
      else if (vert) g.drawImage(tex, 0, (b * TH) / 3, TW, TH / 3, x0, y0 + (b * dh) / 3, dw, dh / 3);
      else g.drawImage(tex, (b * TW) / 3, 0, TW / 3, TH, x0 + (b * dw) / 3, y0, dw / 3, dh);
      a -= 1;
    }
  }
  g.globalAlpha = 1;
}
