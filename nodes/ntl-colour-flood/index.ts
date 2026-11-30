// ntl-colour-flood — GPU colour-flooding sketches for the NTL pitch, after Jack's "Colour Flooding" post
// (14 Nov 2026, references from marioecg and teknosis added 16 Nov). The engine (engine.js) is WebGL2 and
// shared word for word with the live sketch pad artifact ntl-colour-flooding.html: a look found there is
// pasted back here as props and renders the same.
// Renders on WebGPU through engine-gpu.js (WGSL), so it cooks headless in `cascade run` (Dawn) as well as in
// Studio. engine.js, the WebGL2 original, stays for the live sketch artifact and holds the palettes, states
// and defaults.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { renderTarget, writeTexture } from 'cascade/gpu';
// @ts-ignore plain JS engines
import { STATES } from './engine.js';
// @ts-ignore plain JS engine
import { createColourFloodGpuEngine } from './engine-gpu.js';

export const definition = {
  apiVersion: 1,
  label: 'NTL Colour Flood (GPU)',
  description: 'Renders one frame of an animated colour-flooding field, as glowing morphing contours or drifting capsule gradients. Needs a WebGPU device (runs headless too); free.',
  category: 'project',
  tags: ['ntl', 'colour', 'gradient', 'flood'],
  icon: 'Palette',
  runsOn: 'portable',
  capabilities: ['gpu', 'assets'],
  inputs: {},
  outputs: { image: { kind: 'data', type: 'image', description: 'The rendered frame as a PNG.' } },
  props: {
    look: { type: 'string', control: 'select', options: ['contour', 'capsule'], default: 'contour', label: 'Look (contour after marioecg, capsule after teknosis)', description: 'Visual style: contour (morphing prism rims) or capsule (soft gradient lobes).' },
    state: { type: 'string', control: 'select', options: ['custom', 'serenity', 'anticipation', 'moment'], default: 'custom', label: 'Room state (overrides the dials below unless custom)', description: 'Preset mood that overrides the dials below; custom uses them as set.' },
    speed: { type: 'float', default: 1, label: 'Speed (beats or laps per loop)', description: 'Beats or laps per loop.' },
    morph: { type: 'float', default: 0.7, label: 'Morph range (contour: circle only at 0, astroid to squircle at 1)', description: 'Contour shape range: circle only at 0, astroid to squircle at 1.' },
    dispersion: { type: 'float', default: 1, label: 'Dispersion, the prism split on the rim (contour)', description: 'Prism colour split on the contour rim.' },
    rim: { type: 'float', default: 1, label: 'Rim width (contour)', description: 'Width of the contour rim.' },
    bloom: { type: 'float', default: 0.7, label: 'Core bloom in small shapes (contour)', description: 'Glow in the core of small contour shapes.' },
    flow: { type: 'float', default: 0.8, label: 'Flow, how far the dark lobe travels (capsule)', description: 'How far the dark lobe travels in the capsule look.' },
    palette: { type: 'int', default: 0, label: 'Palette (capsule: 0 Amber tide, 1 Ember, 2 Magenta, 3 Periwinkle, 4 Teal lavender, 5 Mint olive, 6 Orange mint, 7 Peach plum)', description: 'Capsule palette index 0..7.' },
    cycle: { type: 'bool', default: true, label: 'Cycle all palettes once per loop (capsule)', description: 'When on, the capsule look steps through all palettes once per loop.' },
    period: { type: 'float', default: 8, label: 'Loop (s)', description: 'Loop length in seconds.' },
    seed: { type: 'int', default: 3, label: 'Seed (contour: the beat sequence)', description: 'Seed for the contour beat sequence.' },
    width: { type: 'int', default: 360, label: 'Width (360 = 50% preview of 720)', description: 'Output width in pixels (minimum 16).' },
    height: { type: 'int', default: 360, label: 'Height', description: 'Output height in pixels (minimum 16).' },
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F)', description: 'Frame number to render, 1-based; drive with $F.' },
    fps: { type: 'float', default: 30, label: 'Frames per second', description: 'Frame rate used to turn frame into time.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const W = Math.max(16, P.width), H = Math.max(16, P.height);
  const gpu = context.capabilities.gpu;
  const engine = await gpu.cache<Promise<{ render(params: object, t: number, target: unknown): void; destroy(): void }>>(
    'ntl-colour-flood/engine',
    () => createColourFloodGpuEngine(gpu.device),
    (pending: Promise<{ destroy(): void }>) => { pending.then((e) => e.destroy(), () => {}); },
  );
  const state = P.state !== 'custom' ? (STATES as Record<string, object>)[P.state] : {};
  const target = renderTarget(context, W, H);
  engine.render({ ...P, ...state, W, H }, (P.frame - 1) / Math.max(1, P.fps), target);
  context.outputs.image.set(await writeTexture(context, target));
}
