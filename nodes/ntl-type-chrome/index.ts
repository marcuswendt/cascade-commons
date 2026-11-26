// ntl-type-chrome — Liquid chrome type for the NTL pitch (Typography fan-out, direction 2, 16 Nov 2026).
// Same pipeline as ntl-type (layout mask → jump flood → distance field), its own shading: melt, drips,
// an environment-mapped chrome or black-liquid surface, soft iridescence. Renders on WebGPU through
// engine-gpu.js (WGSL), so it cooks headless in `cascade run` (Dawn) as well as in Studio. engine.js, the
// WebGL2 original, stays for the preview harness and holds the shared layout, palettes and defaults.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { surface } from 'cascade/image';
import { renderTarget, writeTexture } from 'cascade/gpu';
import { headlessFonts } from './fonts';
// @ts-ignore plain JS engine
import { createChromeGpuEngine } from './engine-gpu.js';

export const definition = {
  apiVersion: 1,
  label: 'NTL Type, Liquid chrome (GPU)',
  icon: 'Type',
  runsOn: 'portable',
  capabilities: ['gpu', 'assets'],
  inputs: {},
  outputs: { image: { kind: 'data', type: 'image' } },
  props: {
    text: { type: 'string', default: 'never|still.', label: 'Words, a bar starts a new line' },
    variant: { type: 'string', control: 'select', options: ['pink', 'black', 'silver', 'blush'], default: 'pink', label: 'Variant (blush = pink on its pale ground, the failing control)' },
    motion: { type: 'string', control: 'select', options: ['still', 'melt', 'wave', 'sprint'], default: 'melt', label: 'Motion' },
    font: { type: 'int', default: 1, label: 'Font (0 Grotesk, 1 Rounded, 2 Script, 3 Didone, 4 Impact)' },
    width: { type: 'int', default: 432, label: 'Width (432 = 40% preview of a 9:16 window)' },
    height: { type: 'int', default: 768, label: 'Height' },
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F)' },
    fps: { type: 'float', default: 25, label: 'Frames per second' },
    size: { type: 'float', default: 0.86, label: 'Scale (1 = widest line fills the width)' },
    leading: { type: 'float', default: 0.84, label: 'Leading (x size)' },
    tracking: { type: 'float', default: -0.02, label: 'Tracking (x size)' },
    depth: { type: 'float', default: 0.55, label: 'Puff (0..1)' },
    drip: { type: 'float', default: 0.5, label: 'Drip length (0..1)' },
    melt: { type: 'float', default: 0.5, label: 'Melt and ripple (0..1)' },
    iri: { type: 'float', default: 0.35, label: 'Iridescence (0..1)' },
    gloss: { type: 'float', default: 0.7, label: 'Gloss' },
    grain: { type: 'float', default: 0.2, label: 'Grain' },
    period: { type: 'float', default: 4, label: 'Loop (s)' },
    seed: { type: 'int', default: 3, label: 'Seed' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const W = Math.max(16, P.width), H = Math.max(16, P.height);
  const gpu = context.capabilities.gpu;
  // one engine per node: its pipelines, and its textures sized to the last frame
  const engine = await gpu.cache(
    'ntl-type-chrome/engine',
    () => createChromeGpuEngine(gpu.device, { makeCanvas: (w: number, h: number) => surface(w, h).canvas }),
    (pending: Promise<{ destroy(): void }>) => { pending.then((e) => e.destroy(), () => {}); },
  );
  await headlessFonts();   // the Mac faces the browser would pick (fonts.ts)
  const text = String(P.text).split('|').join('\n');
  const target = renderTarget(context, W, H);
  engine.render({ ...P, text, W, H }, (P.frame - 1) / Math.max(1, P.fps), target);
  context.outputs.image.set(await writeTexture(context, target));
}
