// ntl-tunnel-layout-v2 — places the signs of the v2 tunnel in depth layers (P371, 16 Nov 2026):
// - wall: both walls dense and balanced (each wall draws from its own shuffled deck of every sign,
//   so the left wall is as full as the right and no sign comes back within a deck)
// - near: panels on brackets jutting toward the rider's line, so they rush past large
// - overhead: panels hung across the street, facing the camera, passing over
// - ghost: a few huge semi-transparent panels drifting ahead of the camera, over everything
// Repeats are disguised: mirrored, rescaled, a different glow colour inside the grade, or solid
// (flat-fill letters, a lightbox block). The red glare accent is rationed: placed only at accentAt.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { rng, type LightKind } from '../../lib/ntl-tunnel';
import { parseNums, type Layer, type LookSign, type PlacedV2, type Style } from '../../lib/ntl-tunnel-v2';

export const definition = {
  apiVersion: 1,
  label: 'NTL Tunnel Layout v2',
  description: 'Places the v2 tunnel signs in depth layers (walls, near brackets, overhead, ghosts), varying each repeat by mirror, look and light.',
  category: 'project',
  tags: ['ntl', 'tunnel', 'layout', 'signs'],
  icon: 'Columns3',
  runsOn: 'portable',
  inputs: { route: { kind: 'data', type: 'array', description: 'Route signs with their looks (from NTL Sign Looks).' } },
  outputs: { signs: { kind: 'data', type: 'array', description: 'Placed signs with layer, position, size, look and light settings.' } },
  props: {
    length: { type: 'float', default: 330, label: 'Street length to fill (m)', description: 'Length of street in metres filled with signs.' },
    start: { type: 'float', default: 3, label: 'First sign ahead (m)', description: 'Distance in metres from the camera start to the first wall sign.' },
    wall: { type: 'float', default: 3.2, label: 'Wall distance from the centre line (m)', description: 'Distance in metres from the street centre to each wall.' },
    wallGap: { type: 'float', default: 1.15, label: 'Mean gap between signs on one wall (m)', description: 'Average gap in metres between signs on the same wall.' },
    nearGap: { type: 'float', default: 3.6, label: 'Mean gap between near bracket signs (m)', description: 'Average gap in metres between near signs on brackets.' },
    nearEdge: { type: 'float', default: 0.75, label: 'Closest a near sign comes to the rider’s line (m)', description: 'Minimum distance in metres between a near sign and the rider’s line.' },
    overheadGap: { type: 'float', default: 9, label: 'Mean gap between overhead signs (m)', description: 'Average gap in metres between signs hung across the street.' },
    ghostsAt: { type: 'string', default: '0.6, 2.9, 5.2, 7.4, 9.8, 13.8', label: 'Ghost panels appear at (s)', description: 'Comma-separated ride times in seconds at which a huge ghost panel appears.' },
    speed: { type: 'float', default: 11, label: 'Ride speed the ghosts are timed to (m/s, match the score)', description: 'Ride speed in m/s used to time the ghosts; should match the ride score.' },
    ghostDrift: { type: 'float', default: 0.72, label: 'Ghost drift (x ride speed)', description: 'How fast ghosts drift forward, as a multiple of ride speed.' },
    ghostAlpha: { type: 'float', default: 0.42, label: 'Ghost opacity', description: 'Base opacity of ghost panels, 0 to 1 (varied per ghost).' },
    flipShare: { type: 'float', default: 0.3, label: 'Share mirrored', description: 'Fraction of signs (0 to 1) drawn mirrored to disguise repeats.' },
    fillShare: { type: 'float', default: 0.16, label: 'Share as solid flat-fill letters', description: 'Fraction of signs (0 to 1) drawn as solid flat-fill letters.' },
    blockShare: { type: 'float', default: 0.14, label: 'Share as lit lightbox blocks', description: 'Fraction of signs (0 to 1) drawn as lit lightbox blocks.' },
    accentAt: { type: 'string', default: '58, 104, 205', label: 'Red glare accent placed at (m), and nowhere else', description: 'Comma-separated street positions in metres for the red glare accent sign.' },
    failing: { type: 'float', default: 0.25, label: 'Share with a failing letter', description: 'Fraction of glow signs (0 to 1) with a flickering, failing letter.' },
    igniteNear: { type: 'float', default: 30, label: 'Latest strike-up (m ahead)', description: 'Nearest distance in metres ahead at which a sign lights up.' },
    igniteFar: { type: 'float', default: 75, label: 'Earliest strike-up (m ahead)', description: 'Farthest distance in metres ahead at which a sign lights up.' },
    accentGlare: { type: 'float', default: 1.7, label: 'Glare accent brightness', description: 'Brightness of the glare accent; above 1 the panel is drawn more than once.' },
    seed: { type: 'int', default: 4, label: 'Seed', description: 'Random seed for the whole layout.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const route = (context.inputs.route ?? []) as LookSign[];
  const pool = route.filter((s) => !s.accent);
  const accent = route.find((s) => s.accent);
  if (!pool.length) throw new Error('ntl-tunnel-layout-v2: no signs in the route');
  const r = rng(P.seed * 7919 + 11);
  const out: PlacedV2[] = [];
  const decks: Record<string, LookSign[]> = {};
  const draw = (key: string) => {
    if (!decks[key]?.length) {
      const d = pool.slice();
      for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
      decks[key] = d;
    }
    return decks[key].pop()!;
  };
  const add = (s: LookSign, layer: Layer, side: 'left' | 'right', x: number, y: number, z: number, w: number, yaw: number, extra: Partial<PlacedV2> = {}) => {
    const id = out.length;
    const k = r();
    const kind: LightKind = k < 0.5 ? 'neon' : k < 0.78 ? 'led' : 'lightbox';
    const q = r();
    let style: Style = s.accent ? 'glow' : q < P.fillShare ? 'fill' : q < P.fillShare + P.blockShare ? 'block' : 'glow';
    if (style === 'fill' && !s.looks.fill) style = 'glow';
    if (style === 'block' && !s.looks.block) style = 'glow';
    const glow = s.looks.glow[Math.floor(r() * s.looks.glow.length)];
    const tex = style === 'fill' ? s.looks.fill! : style === 'block' ? s.looks.block! : glow;
    const fail = !s.accent && style === 'glow' && r() < P.failing ? (() => { const u0 = 0.18 + 0.6 * r(); return [u0, u0 + 0.05 + 0.04 * r()] as [number, number]; })() : null;
    out.push({
      ...s, id, x, y, z, w, aspect: 3, yaw, kind, layer, style, tex, trail: glow,
      flip: !s.accent && r() < P.flipShare, drift: 0, alpha: 1,
      intensity: s.accent ? P.accentGlare : 0.6 + 0.5 * r(),
      breathPeriod: 2.4 + 3.2 * r(), breathPhase: r() * Math.PI * 2,
      ignite: P.igniteNear + (P.igniteFar - P.igniteNear) * r(),
      fail, seed: (P.seed * 1009 + id * 7 + 1) | 0,
      ...extra,
    });
  };
  const yawFor = (w: number, reach: number) => {
    let yaw = r() < 0.3 ? 0 : 55 * (0.35 + 0.65 * r());
    if (w * Math.sin((yaw * Math.PI) / 180) > reach) yaw = (Math.asin(Math.min(1, reach / w)) * 180) / Math.PI;
    return yaw;
  };
  // walls: two streams, staggered, two rows of height so panels overlap in depth
  for (const side of ['left', 'right'] as const) {
    let z = P.start + (side === 'right' ? P.wallGap / 2 : 0);
    while (z < P.length) {
      const w = 2.2 + 2.8 * r() * r() + (r() < 0.12 ? 2 : 0);
      const yaw = yawFor(w, 1.8);
      const inset = (w / 2) * Math.sin((yaw * Math.PI) / 180) + 0.05;
      const x = side === 'left' ? -P.wall + inset : P.wall - inset;
      const y = -0.6 + 4.2 * r();
      add(draw(side), 'wall', side, x, y, z, w, yaw);
      z += Math.max(0.35, P.wallGap * (0.5 + r()));
    }
  }
  // near: on brackets, turned hard toward the camera, inner edge close to the rider's line
  for (let z = P.start + 6; z < P.length; z += P.nearGap * (0.5 + r())) {
    const side = r() < 0.5 ? 'left' : 'right';
    const w = 1.6 + 1.8 * r();
    const yaw = 55 + 28 * r();
    const half = (w / 2) * Math.sin((yaw * Math.PI) / 180);
    const x = (side === 'left' ? -1 : 1) * (P.nearEdge + half + 0.4 * r());
    add(draw('near'), 'near', side, x, -0.5 + 2.3 * r(), z, w, yaw);
  }
  // overhead: across the street, flat to the camera, clear of the rider's head
  for (let z = P.start + 14; z < P.length; z += P.overheadGap * (0.6 + 0.8 * r())) {
    const w = 2.6 + 2.4 * r();
    add(draw('over'), 'overhead', r() < 0.5 ? 'left' : 'right', (r() * 2 - 1) * 1.6, w / 6 + 0.55 + 1.2 * r(), z, w, 90);
  }
  // ghosts: huge, semi-transparent, drifting just ahead of the camera
  const drift = P.speed * P.ghostDrift;
  for (const T of parseNums(P.ghostsAt)) {
    const w = 6 + 4 * r();
    const z0 = P.speed * T + 15 - drift * T;
    add(draw('ghost'), 'ghost', 'left', (r() * 2 - 1) * 1.4, -0.4 + 1.4 * r(), z0, w, 90, { drift, alpha: P.ghostAlpha * (0.7 + 0.6 * r()) });
    const g = out[out.length - 1];
    if (g.style === 'glow') g.alpha *= 1.6;
    g.ignite = 999;
  }
  // the glare accent, rationed: wall, then near, then overhead
  if (accent) {
    parseNums(P.accentAt).forEach((z, i) => {
      const side = i % 2 ? 'right' : 'left';
      if (i === 1) add(accent, 'near', side, (side === 'left' ? -1 : 1) * (P.nearEdge + 1.2), 0.6, z, 2.8, 62);
      else if (i === 2) add(accent, 'overhead', side, 0.4, 1.9, z, 3.6, 90);
      else add(accent, 'wall', side, side === 'left' ? -P.wall + 0.9 : P.wall - 0.9, 1.6, z, 3.8, 35);
    });
  }
  context.outputs.signs.set(out);
}
