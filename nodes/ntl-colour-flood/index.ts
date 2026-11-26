// ntl-colour-flood — GPU colour-flooding sketches for the NTL pitch, after Jack's "Colour Flooding" post
// (14 Nov 2026, references from marioecg and teknosis added 16 Nov). The engine (engine.js) is WebGL2 and
// shared word for word with the live sketch pad artifact ntl-colour-flooding.html: a look found there is
// pasted back here as props and renders the same.
// Runs where a GPU canvas exists (Studio, the exported editor). Headless `cascade run` has no WebGL2 yet;
// the node then fails with a clear message rather than drawing something different on the CPU.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { surface, writeImage } from 'cascade/image';
// @ts-ignore plain JS engine shared with the artifact
import { createColourFloodEngine, STATES } from './engine.js';

export const definition = {
  apiVersion: 1,
  label: 'NTL Colour Flood (GPU)',
  icon: 'Palette',
  runsOn: 'portable',
  inputs: {},
  outputs: { image: { kind: 'data', type: 'image' } },
  props: {
    look: { type: 'string', control: 'select', options: ['contour', 'capsule'], default: 'contour', label: 'Look (contour after marioecg, capsule after teknosis)' },
    state: { type: 'string', control: 'select', options: ['custom', 'serenity', 'anticipation', 'moment'], default: 'custom', label: 'Room state (overrides the dials below unless custom)' },
    speed: { type: 'float', default: 1, label: 'Speed (beats or laps per loop)' },
    morph: { type: 'float', default: 0.7, label: 'Morph range (contour: circle only at 0, astroid to squircle at 1)' },
    dispersion: { type: 'float', default: 1, label: 'Dispersion, the prism split on the rim (contour)' },
    rim: { type: 'float', default: 1, label: 'Rim width (contour)' },
    bloom: { type: 'float', default: 0.7, label: 'Core bloom in small shapes (contour)' },
    flow: { type: 'float', default: 0.8, label: 'Flow, how far the dark lobe travels (capsule)' },
    palette: { type: 'int', default: 0, label: 'Palette (capsule: 0 Amber tide, 1 Ember, 2 Magenta, 3 Periwinkle, 4 Teal lavender, 5 Mint olive, 6 Orange mint, 7 Peach plum)' },
    cycle: { type: 'bool', default: true, label: 'Cycle all palettes once per loop (capsule)' },
    period: { type: 'float', default: 8, label: 'Loop (s)' },
    seed: { type: 'int', default: 3, label: 'Seed (contour: the beat sequence)' },
    width: { type: 'int', default: 360, label: 'Width (360 = 50% preview of 720)' },
    height: { type: 'int', default: 360, label: 'Height' },
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F)' },
    fps: { type: 'float', default: 30, label: 'Frames per second' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const W = Math.max(16, P.width), H = Math.max(16, P.height);
  const gpu = surface(W, H).canvas;
  const engine = createColourFloodEngine(gpu);
  if (!engine) throw new Error('ntl-colour-flood renders on the GPU (WebGL2): open it in Studio or the exported editor; headless cascade run has no WebGL2 yet');
  const state = P.state !== 'custom' ? (STATES as Record<string, object>)[P.state] : {};
  engine.render({ ...P, ...state, W, H }, (P.frame - 1) / Math.max(1, P.fps));
  const out = surface(W, H);
  out.context.drawImage(gpu, 0, 0);
  context.outputs.image.set(await writeImage(context, out.canvas, `${context.nodeId}.png`));
}
