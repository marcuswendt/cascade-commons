// ntl-ride — the clock of the tunnel ride. The camera rolls down the street at a steady speed; the
// bridge arch comes round every `beatsPerArch` beats (4⅓ at 120 BPM = 2.17 s, the Mare Street
// reference's 52-frame cycle), so it drifts against the beat and realigns every 3 arches. Signs are
// not on this clock: they strike up by distance.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import type { Ride } from '../../lib/ntl-tunnel';

export const definition = {
  apiVersion: 1,
  label: 'NTL Ride Clock',
  icon: 'Timer',
  runsOn: 'portable',
  inputs: {},
  outputs: { ride: { kind: 'data', type: 'any' } },
  props: {
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F)' },
    fps: { type: 'float', default: 24, label: 'Frames per second' },
    speed: { type: 'float', default: 8.5, label: 'Ride speed (m/s)' },
    bpm: { type: 'float', default: 120, label: 'Tempo (BPM)' },
    beatsPerArch: { type: 'float', default: 4.3333, label: 'Beats between arches (4⅓ drifts; 4 locks to the bar)' },
    firstArch: { type: 'float', default: 1.1, label: 'First arch overhead at (s)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const fps = Math.max(1, P.fps);
  const t = (P.frame - 1) / fps;
  const archPeriod = (60 / Math.max(1, P.bpm)) * P.beatsPerArch;
  const ride: Ride = {
    frame: P.frame, fps, t,
    z: P.speed * t, speed: P.speed,
    bpm: P.bpm, beat: (t * P.bpm) / 60,
    archPeriod, archSpacing: P.speed * archPeriod, archZ0: P.speed * P.firstArch,
  };
  context.outputs.ride.set(ride);
}
