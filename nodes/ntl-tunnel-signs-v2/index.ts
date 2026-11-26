// ntl-tunnel-signs-v2 — the event layer of the v2 tunnel (P371, 16 Nov 2026). Every placed sign in
// perspective from the rider's eye, far to near, each by its look: glow signs add as light (overlaps
// build up), solid fills and lightbox blocks sit over what is behind them, ghosts screen over
// everything at part opacity. Near signs leave a light trail (copies at earlier moments, fading).
// Motion blur: the whole layer is drawn at several moments inside the shutter and averaged.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { readImage, surface, writeImage } from 'cascade/image';
import { failLight, fog, makeCam, signLight } from '../../lib/ntl-tunnel';
import { drawPanelV2, signZ, sstep, type PlacedV2, type Score } from '../../lib/ntl-tunnel-v2';

export const definition = {
  apiVersion: 1,
  label: 'NTL Tunnel Signs v2',
  icon: 'Lightbulb',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {
    signs: { kind: 'data', type: 'any' },
    ride: { kind: 'data', type: 'any' },
  },
  outputs: { image: { kind: 'data', type: 'image' } },
  props: {
    focal: { type: 'float', default: 0.5, label: 'Focal length (x width)' },
    horizon: { type: 'float', default: 0.56, label: 'Horizon (x height from the top)' },
    clear: { type: 'float', default: 16, label: 'Fog starts (m)' },
    depth: { type: 'float', default: 34, label: 'Fog depth (m)' },
    far: { type: 'float', default: 95, label: 'Draw distance (m)' },
    shutter: { type: 'float', default: 0.5, label: 'Shutter (x frame)' },
    subframes: { type: 'int', default: 3, label: 'Motion-blur sub-frames' },
    trail: { type: 'int', default: 4, label: 'Light-trail copies on near signs' },
    trailTime: { type: 'float', default: 0.035, label: 'Time between trail copies (s)' },
    trailNear: { type: 'float', default: 9, label: 'Trails within (m)' },
    gain: { type: 'float', default: 1.25, label: 'Layer gain' },
    buildGain: { type: 'float', default: 0.6, label: 'Extra gain at the top of the build' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const ride = context.inputs.ride as Score;
  if (!ride?.W) throw new Error('ntl-tunnel-signs-v2: wire an NTL Ride Score into ride');
  const W = ride.W, H = ride.H;
  const signs = (context.inputs.signs ?? []) as PlacedV2[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const textures = new Map<string, any>();
  const tex = async (p: string) => { let t = textures.get(p); if (!t) { t = await readImage(context, p); textures.set(p, t); } return t; };
  const out = surface(W, H);
  const og = out.context;
  og.fillStyle = '#000';
  og.fillRect(0, 0, W, H);
  const master = P.gain * (1 + P.buildGain * ride.build) * ride.signGain;
  const n = Math.max(1, P.subframes);
  for (let k = 0; k < n; k++) {
    const dt = n === 1 ? 0 : ((k / (n - 1)) - 0.5) * P.shutter / ride.fps;
    const r: Score = { ...ride, t: ride.t + dt, z: ride.z + dt * ride.speed };
    const cam = makeCam(W, H, P.focal, P.horizon, r.z);
    const sub = surface(W, H);
    const g = sub.context;
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    const live = signs
      .map((s) => ({ s, z: signZ(s, r.t) }))
      .filter(({ s, z }) => z - r.z > -s.w && z - r.z < P.far)
      .sort((a, b) => b.z - a.z);
    for (const { s, z } of live) {
      const dist = z - r.z;
      const placed = { ...s, z };
      let v = signLight(placed, r) * fog(Math.max(0, dist), P.clear, P.depth) * master * s.alpha;
      // ghosts fade out as the camera reaches them, rather than popping through
      if (s.layer === 'ghost') v *= sstep(0.5, 4, dist) * sstep(19, 12, dist);
      if (v <= 0.003) continue;
      const failV = failLight(s, r);
      // light trail first, under the panel: earlier moments of the same sign, fading
      if (P.trail > 0 && dist < P.trailNear && dist > -s.w && s.layer !== 'ghost') {
        const tt = await tex(s.trail);
        g.globalCompositeOperation = 'lighter';
        for (let j = 1; j <= P.trail; j++) {
          const back = j * P.trailTime * Math.max(1, ride.speed / 11);
          const tcam = makeCam(W, H, P.focal, P.horizon, r.z - back * r.speed);
          drawPanelV2(g, tcam, s, z, tt, v * 0.4 * (1 - j / (P.trail + 1)) * sstep(-s.w, P.trailNear, P.trailNear - dist), failV);
        }
      }
      const t = await tex(s.tex);
      if (s.layer === 'ghost') g.globalCompositeOperation = s.style === 'glow' ? 'screen' : 'source-over';
      else g.globalCompositeOperation = s.style === 'glow' ? 'lighter' : 'source-over';
      // solids keep their flat colour: light changes their opacity, not their tone
      drawPanelV2(g, cam, s, z, t, s.style === 'glow' ? v : Math.min(s.layer === 'ghost' ? s.alpha : 1, v), failV);
    }
    g.globalCompositeOperation = 'source-over';
    // average the sub-frames: the k-th lands at 1/(k+1)
    og.globalAlpha = 1 / (k + 1);
    og.drawImage(sub.canvas, 0, 0);
    og.globalAlpha = 1;
  }
  context.outputs.image.set(await writeImage(context, out.canvas, `${context.nodeId}.png`));
}
