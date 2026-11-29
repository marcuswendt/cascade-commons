// ntl-type — GPU kinetic type for the NTL pitch, Typography direction (Jack, 14 Nov 2026).
// The engine (engine.js) is WebGL2 and shared word for word with the live sketch pad artifact
// ntl-type-engine.html: a look found there is pasted back here as props and renders the same.
// The words are laid out on a CPU canvas (layout, engine.js); the distance field and the shading render on
// WebGPU through engine-gpu.js (WGSL), so the node cooks headless in `cascade run` (Dawn) as well as in Studio.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { renderTarget, writeTexture } from 'cascade/gpu';
import { canvas } from '../../lib/plotter-kit';
// @ts-ignore plain JS engines
import { layout, DEFAULTS } from './engine.js';
// @ts-ignore plain JS engine
import { createTypeGpuEngine } from './engine-gpu.js';

export const definition = {
  apiVersion: 1,
  label: 'NTL Type (GPU)',
  description: 'Renders one frame of animated kinetic type in one of five looks (inflated, extruded, energy, handmade, material). Needs a WebGPU device (runs headless too); free.',
  category: 'project',
  tags: ['ntl', 'typography', 'kinetic'],
  icon: 'Type',
  runsOn: 'portable',
  capabilities: ['gpu', 'assets'],
  inputs: {},
  outputs: { image: { kind: 'data', type: 'image', description: 'The rendered frame as a PNG.' } },
  props: {
    text: { type: 'string', default: 'LONDON|NEVER|STILL', label: 'Words, a bar starts a new line', description: 'Words to set; a | starts a new line.' },
    mode: { type: 'string', control: 'select', options: ['inflated', 'extruded', 'energy', 'handmade', 'material'], default: 'inflated', label: 'Look', description: 'Overall look of the type.' },
    surface: { type: 'string', control: 'select', options: ['tiles', 'poster', 'signwriter', 'chalk'], default: 'tiles', label: 'Handmade surface', description: 'Surface used by the handmade look.' },
    material: { type: 'string', control: 'select', options: ['chocolate', 'terry', 'clay', 'chrome', 'crunch'], default: 'chocolate', label: 'Material surface', description: 'Surface used by the material look.' },
    motion: { type: 'string', control: 'select', options: ['still', 'sprint', 'wave', 'stack', 'tumble'], default: 'sprint', label: 'Motion', description: 'How the type moves over the loop.' },
    font: { type: 'int', default: 0, label: 'Font (0 Grotesk, 1 Futura Cond, 2 Condensed, 3 Impact, 4 Rounded, 5 Didone, 6 Mono)', description: 'Font index 0..6 (Grotesk, Futura Cond, Condensed, Impact, Rounded, Didone, Mono).' },
    palette: { type: 'int', default: 0, label: 'Palette (0 Volt night, 1 London dusk, 2 Tube, 3 Chrome, 4 Pitch white, 5 Track orange)', description: 'Palette index 0..5 (Volt night, London dusk, Tube, Chrome, Pitch white, Track orange).' },
    width: { type: 'int', default: 540, label: 'Width (540 = 50% preview of a 9:16 window)', description: 'Output width in pixels (minimum 16).' },
    height: { type: 'int', default: 960, label: 'Height', description: 'Output height in pixels (minimum 16).' },
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F)', description: 'Frame number to render, 1-based; drive with $F.' },
    fps: { type: 'float', default: 25, label: 'Frames per second', description: 'Frame rate used to turn frame into time.' },
    size: { type: 'float', default: 0.86, label: 'Scale (1 = widest line fills the width)', description: 'Type scale; 1 makes the widest line fill the width.' },
    leading: { type: 'float', default: 0.86, label: 'Leading (x size)', description: 'Line spacing as a multiple of the type size.' },
    tracking: { type: 'float', default: 0, label: 'Tracking (x size, negative tightens)', description: 'Letter spacing as a multiple of size; negative tightens.' },
    rotate: { type: 'float', default: 0, label: 'Rotate (degrees)', description: 'Rotation of the type block in degrees.' },
    skew: { type: 'float', default: 0, label: 'Skew (degrees)', description: 'Horizontal skew in degrees.' },
    offX: { type: 'float', default: 0, label: 'Offset x (x width)', description: 'Horizontal offset as a share of the width.' },
    offY: { type: 'float', default: 0, label: 'Offset y (x height)', description: 'Vertical offset as a share of the height.' },
    depth: { type: 'float', default: 0.5, label: 'Depth, puff, extrusion or tile size (0..1)', description: 'Look-dependent depth 0..1: puff, extrusion length or tile size.' },
    burst: { type: 'float', default: 0.35, label: 'Blow apart (Extruded)', description: 'How far the extruded look blows apart.' },
    trail: { type: 'float', default: 0.5, label: 'Trail length (Energy)', description: 'Trail length in the energy look.' },
    curl: { type: 'float', default: 0.4, label: 'Trail curl (Energy)', description: 'How much energy trails curl.' },
    angle: { type: 'float', default: 325, label: 'Extrusion / trail angle (degrees)', description: 'Direction of the extrusion or trail in degrees.' },
    gloss: { type: 'float', default: 0.6, label: 'Gloss', description: 'Surface gloss 0..1.' },
    grain: { type: 'float', default: 0.35, label: 'Grain', description: 'Film grain amount 0..1.' },
    period: { type: 'float', default: 4, label: 'Loop (s)', description: 'Loop length in seconds.' },
    seed: { type: 'int', default: 1, label: 'Seed', description: 'Random seed for variation.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const W = Math.max(16, P.width), H = Math.max(16, P.height);
  // the GPU canvas comes from the host surface; a host without WebGL2 returns null from the engine
  const text = String(P.text).split('|').join('\n');
  const t = (P.frame - 1) / Math.max(1, P.fps);
  // the words are laid out on the CPU first, then the GPU does the distance field and the shading
  const { cv, g } = canvas(W, H);
  const params = { ...P, text, W, H };
  const lay = layout(g, { ...DEFAULTS, ...params }, W, H, t);
  const mask = new Uint8Array(g.getImageData(0, 0, W, H).data.buffer.slice(0));
  const gpu = context.capabilities.gpu;
  const engine = await gpu.cache<Promise<{ render(params: object, t: number, target: unknown, mask: Uint8Array, lay: unknown): void; destroy(): void }>>(
    'ntl-type/engine',
    () => createTypeGpuEngine(gpu.device),
    (pending: Promise<{ destroy(): void }>) => { pending.then((e) => e.destroy(), () => {}); },
  );
  const target = renderTarget(context, W, H);
  engine.render(params, t, target, mask, lay);
  context.outputs.image.set(await writeTexture(context, target));
}
