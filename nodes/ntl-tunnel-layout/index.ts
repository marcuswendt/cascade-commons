// ntl-tunnel-layout — places the route's signs on the two walls of the tunnel. Route order runs down
// the street; each sign keeps its own wall. Heights, widths and the turn toward the camera vary per
// sign (a jungle, not a shelf), and each gets its own light: neon, LED or lightbox, a breathing rate,
// the distance at which it strikes up, and for some a failing letter. The route repeats `loops` times
// (a fresh draw each pass) so the street never runs out within the preview.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { rng, type LightKind, type PlacedSign, type RouteSign } from '../../lib/ntl-tunnel';

export const definition = {
  apiVersion: 1,
  label: 'NTL Tunnel Layout',
  description: 'Places the route signs along the two tunnel walls in 3D, giving each its own size, turn, light type, breathing and strike-up distance.',
  category: 'project',
  tags: ['ntl', 'tunnel', 'layout', 'signs'],
  icon: 'Columns3',
  runsOn: 'portable',
  inputs: { route: { kind: 'data', type: 'array', description: 'Graded route signs in street order (from NTL Sign Grade).' } },
  outputs: { signs: { kind: 'data', type: 'array', description: 'Placed signs with position, size, yaw and light settings.' } },
  props: {
    start: { type: 'float', default: 7, label: 'First sign ahead of the camera (m)', description: 'Distance in metres from the camera start to the first sign.' },
    spacing: { type: 'float', default: 2.3, label: 'Mean gap along the street between route signs (m)', description: 'Average gap in metres between consecutive signs along the street.' },
    jitter: { type: 'float', default: 0.8, label: 'Gap jitter (m)', description: 'Random variation in metres added to each gap, plus or minus.' },
    loops: { type: 'int', default: 2, label: 'Passes through the route', description: 'How many times the route repeats down the street, each with a fresh draw (min 1).' },
    wall: { type: 'float', default: 3.1, label: 'Wall distance from the centre line (m)', description: 'Distance in metres from the street centre to each wall.' },
    low: { type: 'float', default: 0.2, label: 'Lowest sign centre above eye (m)', description: 'Lowest sign centre height in metres above eye level.' },
    high: { type: 'float', default: 3.0, label: 'Highest sign centre above eye (m)', description: 'Highest sign centre height in metres above eye level.' },
    minWidth: { type: 'float', default: 2.4, label: 'Narrowest sign (m)', description: 'Smallest sign width in metres.' },
    maxWidth: { type: 'float', default: 4.0, label: 'Widest sign (m)', description: 'Largest sign width in metres.' },
    yawMax: { type: 'float', default: 55, label: 'Most a sign turns toward the camera (degrees)', description: 'Maximum turn of a sign toward the camera, in degrees.' },
    reach: { type: 'float', default: 1.8, label: 'Furthest a turned sign reaches into the street (m)', description: 'Caps the turn so a sign reaches no more than this many metres into the street.' },
    flat: { type: 'float', default: 0.3, label: 'Share of signs flat on the wall', description: 'Fraction of signs (0 to 1) left flat against the wall, unturned.' },
    failing: { type: 'float', default: 0.3, label: 'Share of signs with a failing letter', description: 'Fraction of non-accent signs (0 to 1) with a flickering, failing letter.' },
    igniteNear: { type: 'float', default: 24, label: 'Latest a sign strikes up (m ahead)', description: 'Nearest distance in metres ahead at which a sign lights up.' },
    igniteFar: { type: 'float', default: 60, label: 'Earliest a sign strikes up (m ahead)', description: 'Farthest distance in metres ahead at which a sign lights up.' },
    accentGlare: { type: 'float', default: 1.55, label: 'Glare accent brightness', description: 'Brightness of glare accent signs; above 1 the panel is drawn more than once.' },
    seed: { type: 'int', default: 3, label: 'Seed', description: 'Random seed for the whole layout.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const route = (context.inputs.route ?? []) as RouteSign[];
  const r = rng(P.seed * 7919 + 1);
  const out: PlacedSign[] = [];
  let z = P.start;
  for (let pass = 0; pass < Math.max(1, P.loops); pass++) {
    for (const s of route) {
      const id = out.length;
      const w = P.minWidth + (P.maxWidth - P.minWidth) * r();
      const aspect = 3;
      let yaw = r() < P.flat ? 0 : P.yawMax * (0.35 + 0.65 * r());
      // a turned panel reaches into the street; keep it clear of the rider's line
      if (w * Math.sin((yaw * Math.PI) / 180) > P.reach) yaw = (Math.asin(P.reach / w) * 180) / Math.PI;
      // panel centre sits off the wall by half its turned width, so its near edge touches the wall
      const turn = (yaw * Math.PI) / 180;
      const inset = (w / 2) * Math.sin(turn) + 0.05;
      const x = s.side === 'left' ? -P.wall + inset : P.wall - inset;
      // height: a few tries for one that clears the recent panels on the same wall, so lettering
      // never stacks on lettering (additive overlaps read as smear)
      const h = w / aspect;
      const near = out.filter((o) => o.side === s.side && Math.abs(o.z - z) < (o.w + w) / 2 + 0.4);
      let y = P.low + (P.high - P.low) * r();
      for (let tries = 0; tries < 12; tries++) {
        if (near.every((o) => Math.abs(o.y - y) > (o.w / o.aspect + h) / 2 + 0.1)) break;
        y = P.low + (P.high - P.low) * r();
      }
      // still crowded: move it on down the street until it clears
      for (const o of near) {
        if (Math.abs(o.y - y) <= (o.w / o.aspect + h) / 2 + 0.1) z = Math.max(z, o.z + (o.w + w) / 2 + 0.4);
      }
      const k = r();
      const kind: LightKind = k < 0.5 ? 'neon' : k < 0.78 ? 'led' : 'lightbox';
      const fail = !s.accent && r() < P.failing ? (() => { const u0 = 0.18 + 0.6 * r(); return [u0, u0 + 0.05 + 0.04 * r()] as [number, number]; })() : null;
      out.push({
        ...s, id, x, y, z, w, aspect, yaw, kind,
        intensity: s.accent ? P.accentGlare : 0.5 + 0.5 * r(),
        breathPeriod: 2.4 + 3.2 * r(), breathPhase: r() * Math.PI * 2,
        ignite: P.igniteNear + (P.igniteFar - P.igniteNear) * r(),
        fail, seed: (P.seed * 1009 + id * 7 + 1) | 0,
      });
      z += Math.max(0.4, P.spacing + (r() * 2 - 1) * P.jitter);
    }
  }
  context.outputs.signs.set(out);
}
