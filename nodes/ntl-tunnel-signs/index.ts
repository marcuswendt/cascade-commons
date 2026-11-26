// ntl-tunnel-signs — the event layer of the tunnel: every placed sign drawn in perspective from the
// rider's eye (no figure in frame), as light added onto black. A panel is cut into thin vertical
// strips, each scaled to its projected height, so a sign on a wall foreshortens properly; with
// additive blending abutting strips leave no seams. Only the light animates (ntl-tunnel signLight):
// strike-up, breathing, LED drop-outs, lightbox buzz, a failing letter. Motion blur comes from
// several sub-frames inside the shutter, each added at a fraction.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { readImage, surface, writeImage } from 'cascade/image';
import { failLight, fog, makeCam, project, signLight, type Cam, type PlacedSign, type Ride } from '../../lib/ntl-tunnel';

export const definition = {
  apiVersion: 1,
  label: 'NTL Tunnel Signs',
  icon: 'Lightbulb',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {
    signs: { kind: 'data', type: 'any' },
    ride: { kind: 'data', type: 'any' },
  },
  outputs: { image: { kind: 'data', type: 'image' } },
  props: {
    width: { type: 'int', default: 960, label: 'Width (960 = 50% preview of 1920)' },
    height: { type: 'int', default: 540, label: 'Height' },
    focal: { type: 'float', default: 0.52, label: 'Focal length (x width)' },
    horizon: { type: 'float', default: 0.58, label: 'Horizon (x height from the top)' },
    clear: { type: 'float', default: 9, label: 'Fog starts (m)' },
    depth: { type: 'float', default: 26, label: 'Fog depth (m)' },
    far: { type: 'float', default: 90, label: 'Draw distance (m)' },
    shutter: { type: 'float', default: 0.5, label: 'Shutter (x frame)' },
    subframes: { type: 'int', default: 3, label: 'Motion-blur sub-frames' },
    gain: { type: 'float', default: 1, label: 'Layer gain' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const textures = new Map<string, unknown>();
  const W = Math.max(16, P.width), H = Math.max(16, P.height);
  const signs = (context.inputs.signs ?? []) as PlacedSign[];
  const ride = context.inputs.ride as Ride;
  if (!ride) throw new Error('ntl-tunnel-signs: wire an NTL Ride Clock into ride');
  const out = surface(W, H);
  const g = out.context;
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  const n = Math.max(1, P.subframes);
  for (let k = 0; k < n; k++) {
    const dt = n === 1 ? 0 : ((k / (n - 1)) - 0.5) * P.shutter / ride.fps;
    const r: Ride = { ...ride, t: ride.t + dt, z: ride.z + dt * ride.speed };
    const cam = makeCam(W, H, P.focal, P.horizon, r.z);
    // far to near; additive, so order only matters for nothing but habit
    for (let i = signs.length - 1; i >= 0; i--) {
      const s = signs[i];
      const dist = s.z - r.z;
      if (dist < -s.w || dist > P.far || !s.graded) continue;
      const v = signLight(s, r) * fog(Math.max(0, dist), P.clear, P.depth) * P.gain / n;
      if (v <= 0.002) continue;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let tex = textures.get(s.graded) as any;
      if (!tex) { tex = await readImage(context, s.graded); textures.set(s.graded, tex); }
      drawPanel(g, cam, s, tex, v, failLight(s, r));
    }
  }
  g.globalCompositeOperation = 'source-over';
  context.outputs.image.set(await writeImage(context, out.canvas, `${context.nodeId}.png`));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function drawPanel(g: any, cam: Cam, s: PlacedSign, tex: any, v: number, failV: number) {
  const a = (s.yaw * Math.PI) / 180;
  const dx = Math.sin(a), dz = s.side === 'left' ? Math.cos(a) : -Math.cos(a);
  const h = s.w / s.aspect;
  const at = (u: number) => {
    const x = s.x + (u - 0.5) * s.w * dx, z = s.z + (u - 0.5) * s.w * dz;
    const top = project(cam, x, s.y + h / 2, z), bot = project(cam, x, s.y - h / 2, z);
    return top && bot ? { x: top[0], top: top[1], bot: bot[1] } : null;
  };
  // strip count from the panel's projected width
  const e0 = at(0), e1 = at(1);
  const span = e0 && e1 ? Math.abs(e1.x - e0.x) : cam.W;
  const count = Math.min(220, Math.max(6, Math.ceil(span / 2.5)));
  const us: number[] = [];
  for (let i = 0; i <= count; i++) us.push(i / count);
  if (s.fail) us.push(s.fail[0], s.fail[1]);
  us.sort((p, q) => p - q);
  const TW = tex.width, TH = tex.height;
  let prev = at(us[0]);
  for (let i = 1; i < us.length; i++) {
    const u0 = us[i - 1], u1 = us[i];
    const cur = at(u1);
    if (u1 - u0 < 1e-5) { prev = cur; continue; }
    if (prev && cur) {
      const x0 = Math.min(prev.x, cur.x), x1 = Math.max(prev.x, cur.x);
      if (x1 > 0 && x0 < cam.W) {
        const top = (prev.top + cur.top) / 2, bot = (prev.bot + cur.bot) / 2;
        const mid = (u0 + u1) / 2;
        let alpha = v * (s.fail && mid > s.fail[0] && mid < s.fail[1] ? failV : 1);
        // above 1 (the glare accent) the panel is laid down twice
        while (alpha > 0.002) {
          g.globalAlpha = Math.min(1, alpha);
          g.drawImage(tex, u0 * TW, 0, (u1 - u0) * TW, TH, x0, top, Math.max(0.05, x1 - x0), bot - top);
          alpha -= 1;
        }
      }
    }
    prev = cur;
  }
  g.globalAlpha = 1;
}
