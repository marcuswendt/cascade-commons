// ntl-twist — "Typography: Twist" for the NTL pitch (P371, 16 Nov 2026): an invented Mare Street sign made
// solid, cut into bands across its long axis that turn one after another, in a funky surface (glass,
// liquid chrome, jelly, holographic foil, flock). After Marcus's reference (a sliced logo twisting in a
// violet-cyan liquid glass). The engine (engine.js) is WebGL2 and shared word for word with the live
// sketch pad artifact ntl-twist.html: a look found there is pasted back here as props and renders the same.
// The sign's mask and distance field are built on the CPU (buildField, engine.js); the raymarch renders on WebGPU
// through engine-gpu.js (WGSL), so the node cooks headless in `cascade run` (Dawn) as well as in Studio.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { renderTarget, writeTexture } from 'cascade/gpu';
import { readFileSync } from 'node:fs';
import { C, abs, canvas } from '../../lib/plotter-kit';
// @ts-ignore plain JS engines
import { buildField } from './engine.js';
// @ts-ignore plain JS engine
import { createTwistGpuEngine } from './engine-gpu.js';

export const definition = {
  apiVersion: 1,
  label: 'NTL Twist (GPU)',
  description: 'Renders one frame of a sign made solid and cut into bands that twist one after another, in a glass, chrome, jelly, foil or flock surface. Needs a WebGPU device (runs headless too); free.',
  category: 'project',
  tags: ['ntl', 'twist', 'sign', '3d'],
  icon: 'Box',
  runsOn: 'portable',
  capabilities: ['gpu', 'assets'],
  inputs: {},
  outputs: { image: { kind: 'data', type: 'image', description: 'The rendered frame as a PNG.' } },
  props: {
    sign: { type: 'string', control: 'select', options: ['cinema', 'kove', 'kravo', 'kembles', 'empire', 'goldas', 'zolt', 'mesk', 'bumi', 'pibo', 'velomax', 'torvis', 'tolvana', 'cadence', 'hoai', 'furrow', 'peony', 'sukhawan', 'maltese-cross', 'tower-over-waves'], default: 'cinema', label: 'Sign (invented Mare Street names)', description: 'Which bundled sign to twist.' },
    material: { type: 'string', control: 'select', options: ['glass', 'chrome', 'jelly', 'foil', 'flock'], default: 'chrome', label: 'Surface (Marcus 16 Nov: Snap + Chrome)', description: 'Surface material of the solid.' },
    motion: { type: 'string', control: 'select', options: ['sine', 'wave', 'snap', 'wring', 'ripple', 'still'], default: 'snap', label: 'Motion (sine: a smooth twist wave travelling along one solid)', description: 'How the bands twist over the loop.' },
    freq: { type: 'float', default: 1, label: 'Twist waves along the length (sine)', description: 'Number of twist waves along the sign in sine motion.' },
    palette: { type: 'int', default: 0, label: 'Palette (0 Ultraviolet, 1 Acid, 2 Bubblegum, 3 Lava, 4 Volt, 5 Mint chrome)', description: 'Palette index 0..5 (Ultraviolet, Acid, Bubblegum, Lava, Volt, Mint chrome).' },
    slices: { type: 'int', default: 0, label: 'Bands (0 = one continuous solid, smooth twist)', description: 'Number of bands; 0 keeps one continuous solid.' },
    gap: { type: 'float', default: 0.012, label: 'Gap between bands', description: 'Gap between bands in sign units.' },
    stagger: { type: 'float', default: 0.55, label: 'Stagger, how far behind each band follows (0..0.95)', description: 'How far behind each band follows the previous one, 0..0.95.' },
    turns: { type: 'int', default: 1, label: 'Full turns per loop (wave)', description: 'Full turns per loop in wave motion.' },
    amp: { type: 'float', default: 1, label: 'Amount (wring, ripple)', description: 'Twist amount for wring and ripple motion.' },
    depth: { type: 'float', default: 0.16, label: 'Half thickness (sign units, long side = 2)', description: 'Half thickness of the solid in sign units (long side = 2).' },
    bevel: { type: 'float', default: 0.03, label: 'Bevel', description: 'Edge bevel radius in sign units.' },
    weight: { type: 'float', default: 0, label: 'Weight, grows or thins the ink', description: 'Grows (positive) or thins (negative) the letter ink.' },
    flow: { type: 'float', default: 1, label: 'Surface flow', description: 'Speed of the surface pattern flow.' },
    scale: { type: 'float', default: 1.6, label: 'Surface pattern scale', description: 'Scale of the surface pattern.' },
    gloss: { type: 'float', default: 0.8, label: 'Gloss', description: 'Surface gloss 0..1.' },
    sway: { type: 'float', default: 0.35, label: 'Whole-object sway', description: 'Sway of the whole object over the loop.' },
    tilt: { type: 'float', default: 0.12, label: 'Tilt toward camera', description: 'Tilt of the sign toward the camera.' },
    fill: { type: 'float', default: 0.8, label: 'Frame fill', description: 'How much of the frame the sign fills.' },
    portrait: { type: 'bool', default: false, label: 'Stand the sign up (portrait screens)', description: 'When on, stands the sign upright for portrait screens.' },
    bg: { type: 'string', control: 'select', options: ['black', 'studio'], default: 'black', label: 'Background', description: 'Background: plain black or a studio backdrop.' },
    samples: { type: 'int', default: 1, label: 'Samples (4 for finals)', description: 'Samples per pixel for antialiasing (4 for finals).' },
    grain: { type: 'float', default: 0.3, label: 'Grain', description: 'Film grain amount 0..1.' },
    threshold: { type: 'float', default: 0.12, label: 'Ink threshold (luminance)', description: 'Luminance cut-off that separates ink from background in the sign.' },
    period: { type: 'float', default: 4, label: 'Loop (s)', description: 'Loop length in seconds.' },
    width: { type: 'int', default: 640, label: 'Width (640 = 33% of 1920)', description: 'Output width in pixels (minimum 16).' },
    height: { type: 'int', default: 360, label: 'Height', description: 'Output height in pixels (minimum 16).' },
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F)', description: 'Frame number to render, 1-based; drive with $F.' },
    fps: { type: 'float', default: 25, label: 'Frames per second', description: 'Frame rate used to turn frame into time.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const W = Math.max(16, P.width), H = Math.max(16, P.height);
  // the sign's field first: the CPU work finishes before the GPU device is touched
  const svg = readFileSync(abs(`nodes/ntl-twist/signs/${P.sign}.svg`), 'utf8').replace(/ filter="url\(#glow\)"/g, '');   // the neon glow would fatten the mask: strip it, keep the drawn ink
  const img = await C.loadImage(Buffer.from(svg));
  const field = buildField(img, (w: number, h: number) => canvas(w, h).cv, { threshold: P.threshold });
  const gpu = context.capabilities.gpu;
  const engine = await gpu.cache<Promise<{ setField(field: unknown): void; render(params: object, t: number, target: unknown): void; destroy(): void }>>(
    'ntl-twist/engine',
    () => createTwistGpuEngine(gpu.device),
    (pending: Promise<{ destroy(): void }>) => { pending.then((e) => e.destroy(), () => {}); },
  );
  engine.setField(field);
  const target = renderTarget(context, W, H);
  engine.render({ ...P, W, H }, (P.frame - 1) / Math.max(1, P.fps), target);
  context.outputs.image.set(await writeTexture(context, target));
}
