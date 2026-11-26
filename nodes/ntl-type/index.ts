// ntl-type — GPU kinetic type for the NTL pitch, Typography direction (Jack, 14 Nov 2026).
// The engine (engine.js) is WebGL2 and shared word for word with the live sketch pad artifact
// ntl-type-engine.html: a look found there is pasted back here as props and renders the same.
// Runs where a GPU canvas exists (Studio, the exported editor). Headless `cascade run` has no WebGL2
// yet; the node then fails with a clear message rather than drawing something different on the CPU.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { surface, writeImage } from 'cascade/image';
// @ts-ignore plain JS engine shared with the artifact
import { createTypeEngine } from './engine.js';

export const definition = {
  apiVersion: 1,
  label: 'NTL Type (GPU)',
  icon: 'Type',
  runsOn: 'portable',
  inputs: {},
  outputs: { image: { kind: 'data', type: 'image' } },
  props: {
    text: { type: 'string', default: 'LONDON|NEVER|STILL', label: 'Words, a bar starts a new line' },
    mode: { type: 'string', control: 'select', options: ['inflated', 'extruded', 'energy', 'handmade', 'material'], default: 'inflated', label: 'Look' },
    surface: { type: 'string', control: 'select', options: ['tiles', 'poster', 'signwriter', 'chalk'], default: 'tiles', label: 'Handmade surface' },
    material: { type: 'string', control: 'select', options: ['chocolate', 'terry', 'clay', 'chrome', 'crunch'], default: 'chocolate', label: 'Material surface' },
    motion: { type: 'string', control: 'select', options: ['still', 'sprint', 'wave', 'stack', 'tumble'], default: 'sprint', label: 'Motion' },
    font: { type: 'int', default: 0, label: 'Font (0 Grotesk, 1 Futura Cond, 2 Condensed, 3 Impact, 4 Rounded, 5 Didone, 6 Mono)' },
    palette: { type: 'int', default: 0, label: 'Palette (0 Volt night, 1 London dusk, 2 Tube, 3 Chrome, 4 Pitch white, 5 Track orange)' },
    width: { type: 'int', default: 540, label: 'Width (540 = 50% preview of a 9:16 window)' },
    height: { type: 'int', default: 960, label: 'Height' },
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F)' },
    fps: { type: 'float', default: 25, label: 'Frames per second' },
    size: { type: 'float', default: 0.86, label: 'Scale (1 = widest line fills the width)' },
    leading: { type: 'float', default: 0.86, label: 'Leading (x size)' },
    tracking: { type: 'float', default: 0, label: 'Tracking (x size, negative tightens)' },
    rotate: { type: 'float', default: 0, label: 'Rotate (degrees)' },
    skew: { type: 'float', default: 0, label: 'Skew (degrees)' },
    offX: { type: 'float', default: 0, label: 'Offset x (x width)' },
    offY: { type: 'float', default: 0, label: 'Offset y (x height)' },
    depth: { type: 'float', default: 0.5, label: 'Depth, puff, extrusion or tile size (0..1)' },
    burst: { type: 'float', default: 0.35, label: 'Blow apart (Extruded)' },
    trail: { type: 'float', default: 0.5, label: 'Trail length (Energy)' },
    curl: { type: 'float', default: 0.4, label: 'Trail curl (Energy)' },
    angle: { type: 'float', default: 325, label: 'Extrusion / trail angle (degrees)' },
    gloss: { type: 'float', default: 0.6, label: 'Gloss' },
    grain: { type: 'float', default: 0.35, label: 'Grain' },
    period: { type: 'float', default: 4, label: 'Loop (s)' },
    seed: { type: 'int', default: 1, label: 'Seed' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const W = Math.max(16, P.width), H = Math.max(16, P.height);
  // the GPU canvas comes from the host surface; a host without WebGL2 returns null from the engine
  const gpu = surface(W, H).canvas;
  const engine = createTypeEngine(gpu, { makeCanvas: (w: number, h: number) => surface(w, h).canvas });
  if (!engine) throw new Error('ntl-type renders on the GPU (WebGL2): open it in Studio or the exported editor; headless cascade run has no WebGL2 yet');
  const text = String(P.text).split('|').join('\n');
  engine.render({ ...P, text, W, H }, (P.frame - 1) / Math.max(1, P.fps));
  const out = surface(W, H);
  out.context.drawImage(gpu, 0, 0);
  context.outputs.image.set(await writeImage(context, out.canvas, `${context.nodeId}.png`));
}
