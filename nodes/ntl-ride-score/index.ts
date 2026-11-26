// ntl-ride-score — the clock and the shape of the v2 tunnel ride (P371, 16 Nov 2026), after the Mare
// Street reference: a gate every 4⅓ beats (2.17 s) through the ride, then a build where the camera
// speeds up and events come every 0.3–0.5 s, then the climax: the gates stop and full-frame colour
// floods strobe (lavender, pink, magenta, red, peach, white), then back to the dark road.
// Outputs one Ride (v1's fields, so the v1 arch gate reads it) plus the score, and the frame size
// every drawing node takes, so the preview/final switch is one place.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { hashN, sstep } from '../../lib/ntl-tunnel';
import { parseNums, type Hit, type Score } from '../../lib/ntl-tunnel-v2';

export const definition = {
  apiVersion: 1,
  label: 'NTL Ride Score',
  description: 'Turns a frame number into the v2 tunnel ride score: the gate clock, the build, the colour-flood climax and the outro, plus the frame size every layer draws at.',
  category: 'project',
  tags: ['ntl', 'clock', 'score', 'tunnel'],
  icon: 'Timer',
  runsOn: 'portable',
  inputs: {},
  outputs: { ride: { kind: 'data', type: 'object', description: 'Ride score: the v1 ride clock fields plus frame size, phase, build, flood strobe, sign and street gains and huge-letter hits.' } },
  props: {
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F)', description: 'Current frame, 1-based; frame 1 is time 0.' },
    fps: { type: 'float', default: 24, label: 'Frames per second', description: 'Frame rate that converts frames to seconds (at least 1).' },
    width: { type: 'int', default: 960, label: 'Frame width for every layer (960 = 50% preview, 1920 final)', description: 'Frame width in pixels passed to every layer (min 16); 960 previews, 1920 is final.' },
    height: { type: 'int', default: 540, label: 'Frame height', description: 'Frame height in pixels passed to every layer (min 16).' },
    speed: { type: 'float', default: 11, label: 'Ride speed (m/s)', description: 'Base camera speed in metres per second before the build and flood multipliers.' },
    bpm: { type: 'float', default: 120, label: 'Tempo (BPM)', description: 'Music tempo in beats per minute; sets the beat count and gate period.' },
    beatsPerArch: { type: 'float', default: 4.3333, label: 'Beats between gates (4⅓ = 2.17 s)', description: 'Beats between gates; 4.33 at 120 BPM is a gate every 2.17 s.' },
    firstArch: { type: 'float', default: 1.1, label: 'First gate overhead at (s)', description: 'Time in seconds when the first gate passes overhead.' },
    buildStart: { type: 'float', default: 9.6, label: 'Build starts (s)', description: 'Time in seconds the build phase starts speeding up.' },
    floodStart: { type: 'float', default: 11.9, label: 'Flood starts (s)', description: 'Time in seconds the colour-flood climax starts.' },
    floodEnd: { type: 'float', default: 13.5, label: 'Flood ends, back to dark (s)', description: 'Time in seconds the flood ends and the outro returns to the dark road.' },
    buildSpeed: { type: 'float', default: 1.8, label: 'Speed at the top of the build (x)', description: 'Speed multiplier reached at the end of the build.' },
    floodSpeed: { type: 'float', default: 2.3, label: 'Speed in the flood (x)', description: 'Speed multiplier during the flood.' },
    outroSpeed: { type: 'float', default: 0.55, label: 'Speed after the flood (x)', description: 'Speed multiplier the outro eases down to after the flood.' },
    fadeIn: { type: 'float', default: 0.5, label: 'Fade in from black (s)', description: 'Seconds the signs and street take to fade in from black at the start.' },
    floodRate: { type: 'float', default: 8, label: 'Flood strobe steps per second', description: 'Colour changes per second during the flood strobe.' },
    hitsAt: { type: 'string', default: '2.25, 4.45, 6.75, 8.6', label: 'Huge-letter moments in the ride (s), off the gate clock', description: 'Comma-separated times in seconds for huge-letter hits before the build.' },
    hitFrames: { type: 'int', default: 5, label: 'Huge-letter hold (frames)', description: 'How many frames each listed huge-letter hit holds.' },
    seed: { type: 'int', default: 5, label: 'Seed', description: 'Random seed for strobe steps, build flashes and hit timing.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const fps = Math.max(1, P.fps);
  const t = (P.frame - 1) / fps;
  const mult = (u: number) => {
    if (u < P.buildStart) return 1;
    if (u < P.floodStart) return 1 + (P.buildSpeed - 1) * sstep(P.buildStart, P.floodStart, u);
    if (u < P.floodEnd) return P.buildSpeed + (P.floodSpeed - P.buildSpeed) * sstep(P.floodStart, P.floodStart + 0.4, u);
    return P.floodSpeed + (P.outroSpeed - P.floodSpeed) * sstep(P.floodEnd, P.floodEnd + 0.7, u);
  };
  // distance = integral of speed; small steps, cheap
  let z = 0;
  const dt = 1 / 480;
  for (let u = 0; u < t; u += dt) z += P.speed * mult(Math.min(t, u + dt / 2)) * Math.min(dt, t - u);
  const archPeriod = (60 / Math.max(1, P.bpm)) * P.beatsPerArch;
  const build = sstep(P.buildStart, P.floodStart, t);
  const phase: Score['phase'] = t < P.buildStart ? 'ride' : t < P.floodStart ? 'build' : t < P.floodEnd ? 'flood' : 'outro';
  // flood: strobe steps; a few steps go black, some draw the street inverted on the colour
  let flood = 0, floodStep = 0, floodInvert = false;
  if (phase === 'flood') {
    floodStep = Math.floor((t - P.floodStart) * P.floodRate);
    const r = hashN(P.seed, floodStep, 23);
    flood = r < 0.18 ? 0 : 1;
    floodInvert = hashN(P.seed, floodStep, 29) < 0.22;
  } else if (phase === 'build') {
    // the build flashes: single frames of colour, more often as it climbs
    const f = Math.floor(t * fps);
    if (hashN(P.seed, f, 31) < 0.04 + 0.16 * build * build) { flood = 0.35 + 0.5 * build; floodStep = f; }
  }
  // huge-letter hits: the listed ride moments, then every 0.3–0.5 s through the build
  const hits: Hit[] = parseNums(P.hitsAt).map((t0, i) => ({ t0, dur: P.hitFrames / fps, seed: P.seed * 97 + i }));
  for (let u = P.buildStart + 0.2, i = 0; u < P.floodStart; i++) {
    hits.push({ t0: u, dur: (3 + Math.floor(hashN(P.seed, i, 37) * 3)) / fps, seed: P.seed * 131 + i });
    u += 0.5 - 0.22 * sstep(P.buildStart, P.floodStart, u) + 0.06 * hashN(P.seed, i, 41);
  }
  const signGain = sstep(0, P.fadeIn, t) * (phase === 'outro' ? 1 - 0.8 * sstep(P.floodEnd, P.floodEnd + 0.6, t) : 1);
  const streetGain = sstep(0, P.fadeIn, t);
  const score: Score = {
    frame: P.frame, fps, t, z, speed: P.speed * mult(t),
    bpm: P.bpm, beat: (t * P.bpm) / 60,
    archPeriod, archSpacing: P.speed * archPeriod, archZ0: P.speed * P.firstArch,
    W: Math.max(16, P.width), H: Math.max(16, P.height),
    build, flood, floodStep, floodInvert, signGain, streetGain, hits, phase,
  };
  context.outputs.ride.set(score);
}
