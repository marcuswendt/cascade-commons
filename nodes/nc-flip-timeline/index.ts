// nc-flip-timeline — the choreography of the New Conditions book flip, as one state per frame:
// which layers show (a Jann shot, the rendered book), the dither mix between them, every leaf's turn
// progress and the camera. 288 frames at 24 fps = 12 s, looping:
//   0.0–2.3  open shot (NC_MU88) pushing in, dithers into the closed book from 1.6 s
//   2.4–9.1  the cover opens, then riffles and slow turns that settle on the openers
//   9.5–10.2 the settled Cloud Observatory opener dithers into its photo (NC_MU71), which drifts in
//   11.3–12  the close shot dithers back into the open shot: the loop seam
// Turns: "start:duration" in seconds per leaf (leaf k turns spread k into spread k+1).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import type { Cam, FlipState, Layer, SpreadSet } from '../../lib/nc-flip';
import { lerp, smooth } from '../../lib/nc-flip';

export const definition = {
  apiVersion: 1,
  label: 'NC Flip: Timeline',
  description: 'Computes the state of one frame of the New Conditions book flip loop: which shots or book show, the dither mix, every leaf turn and the camera.',
  category: 'project',
  tags: ['nc', 'flip', 'timeline', 'animation'],
  icon: 'Clock',
  runsOn: 'server',
  inputs: { spreads: { kind: 'data', type: 'object', description: 'Spread set from NC Flip: Spreads (sets the leaf count and page width).' } },
  outputs: { state: { kind: 'data', type: 'object', description: 'Frame state: frame, time, layers a and b, dither mix, leaf turns, camera and whether the book is needed.' } },
  props: {
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F; 1 = loop start)', description: 'Frame number, usually $F; 1 is the loop start and it wraps every loopFrames.' },
    fps: { type: 'float', default: 24, label: 'Frames per second', description: 'Frame rate used to turn frames into seconds.' },
    loopFrames: { type: 'int', default: 288, label: 'Loop length (frames)', description: 'Loop length in frames (minimum 2; 288 = 12 s at 24 fps).' },
    openShot: { type: 'string', default: 'NC_MU88', label: 'Opening shot', description: 'Name of the photo shot that opens the loop.' },
    closeShot: { type: 'string', default: 'NC_MU71', label: 'Closing shot', description: 'Name of the photo shot that closes the loop.' },
    openPush: { type: 'string', default: '0.52,0.5,1.0,1.12', label: 'Open shot push (focus x, y, zoom from, to)', description: 'Open shot push-in as "focus x, focus y, zoom from, zoom to" (focus 0..1).' },
    closePush: { type: 'string', default: '0.42,0.4,1.0,1.08', label: 'Close shot push (focus x, y, zoom from, to)', description: 'Close shot push-in as "focus x, focus y, zoom from, zoom to" (focus 0..1).' },
    toBook: { type: 'string', default: '1.6,2.3', label: 'Dither open shot -> book (s)', description: 'Start and end in seconds of the dither from the open shot to the book.' },
    toClose: { type: 'string', default: '9.5,10.2', label: 'Dither book -> close shot (s)', description: 'Start and end in seconds of the dither from the book to the close shot.' },
    toLoop: { type: 'string', default: '11.3,12', label: 'Dither close shot -> open shot (s)', description: 'Start and end in seconds of the dither from the close shot back to the open shot.' },
    turns: {
      type: 'string',
      default: '2.4:0.95, 3.25:0.6, 4.4:0.4, 4.58:0.4, 4.76:0.8, 6.3:0.35, 6.45:0.35, 6.6:0.8, 8.0:0.4, 8.2:0.9',
      label: 'Leaf turns (start:duration s, one per leaf)',
      description: 'Comma-separated "start:duration" in seconds, one per leaf; missing leaves never turn.',
    },
    cams: {
      type: 'string',
      // t, target x, y, z, yaw, pitch, roll, dist, fov  (x in page widths: 0.5 = right page centre)
      default: '1.6,0.5,1,0,28,58,0,78,30; 3.4,0,0,0,30,57,0,108,30; 8.4,0,0,1,22,62,0,100,30; 9.6,-0.48,0,-0.5,-8,80,-16,58,30',
      label: 'Camera keys (t, x, y, z, yaw, pitch, roll, dist, fov; ";" between keys)',
      description: 'Eased camera keys separated by ";": time s, target x (page widths), y, z, yaw, pitch, roll (degrees), distance, fov.',
    },
  },
} as const satisfies NodeDefinition;

const nums = (s: string) => String(s).split(',').map((v) => parseFloat(v));
const ease = (t: number) => smooth(t);

function camAt(t: number, keys: number[][], pageW: number): Cam {
  let i = 0;
  while (i < keys.length - 1 && t > keys[i + 1][0]) i++;
  const a = keys[i], b = keys[Math.min(keys.length - 1, i + 1)];
  const k = b[0] > a[0] ? ease((t - a[0]) / (b[0] - a[0])) : 0;
  const m = (j: number) => lerp(a[j], b[j], t <= a[0] ? 0 : k);
  return { target: [m(1) * pageW, m(2), m(3)], yaw: m(4), pitch: m(5), roll: m(6), dist: m(7), fov: m(8) };
}

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const set = context.inputs.spreads as unknown as SpreadSet;
  const LF = Math.max(2, P.loopFrames);
  const fi = (((Math.round(P.frame) - 1) % LF) + LF) % LF;
  const t = fi / P.fps;
  const nLeaves = set.pages.length - 1;
  const turnSpec = String(P.turns).split(',').map((s) => s.trim().split(':').map(parseFloat));
  const turns: number[] = [];
  for (let k = 0; k < nLeaves; k++) {
    const [st, du] = turnSpec[k] ?? [1e9, 1];
    turns.push(ease((t - st) / du));
  }
  const keys = String(P.cams).split(';').map((s) => nums(s));
  const cam = camAt(t, keys, set.pageW);

  const [ofx, ofy, oz0, oz1] = nums(P.openPush), [cfx, cfy, cz0, cz1] = nums(P.closePush);
  const [b0, b1] = nums(P.toBook), [c0, c1] = nums(P.toClose), [l0, l1] = nums(P.toLoop);
  const open = (zt: number): Layer => ({ kind: 'photo', name: P.openShot, zoom: lerp(oz0, oz1, zt), fx: ofx, fy: ofy });
  const close = (zt: number): Layer => ({ kind: 'photo', name: P.closeShot, zoom: lerp(cz0, cz1, zt), fx: cfx, fy: cfy });
  const book: Layer = { kind: 'book' };
  let a: Layer, b: Layer | null = null, mix = 0;
  // shots push in between dithers and hold still while a dither runs
  if (t < b0) a = open(ease(t / b1));
  else if (t < b1) { a = open(ease(t / b1)); b = book; mix = (t - b0) / (b1 - b0); }
  else if (t < c0) a = book;
  else if (t < c1) { a = book; b = close(0); mix = (t - c0) / (c1 - c0); }
  else if (t < l0) a = close(ease((t - c1) / (l0 - c1)));
  else { a = close(1); b = open(0); mix = (t - l0) / (l1 - l0); }
  const needsBook = a.kind === 'book' || b?.kind === 'book';
  const state: FlipState = { frame: Math.round(P.frame), t, a, b, mix, turns, cam, needsBook };
  context.outputs.state.set(state);
}
