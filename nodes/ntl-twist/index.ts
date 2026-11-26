// ntl-twist — "Typography: Twist" for the NTL pitch (P371, 16 Nov 2026): an invented Mare Street sign made
// solid, cut into bands across its long axis that turn one after another, in a funky surface (glass,
// liquid chrome, jelly, holographic foil, flock). After Marcus's reference (a sliced logo twisting in a
// violet-cyan liquid glass). The engine (engine.js) is WebGL2 and shared word for word with the live
// sketch pad artifact ntl-twist.html: a look found there is pasted back here as props and renders the same.
// The sign's mask and distance field are built on the CPU (works anywhere); the raymarch needs a GPU
// canvas (Studio, the exported editor). Headless `cascade run` has no WebGL2 yet and fails with a clear message.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { surface, writeImage } from 'cascade/image';
import { readFileSync } from 'node:fs';
import { C, abs, canvas } from '../../lib/plotter-kit';
// @ts-ignore plain JS engine shared with the artifact
import { buildField, createTwistEngine } from './engine.js';

export const definition = {
  apiVersion: 1,
  label: 'NTL Twist (GPU)',
  icon: 'Box',
  runsOn: 'portable',
  inputs: {},
  outputs: { image: { kind: 'data', type: 'image' } },
  props: {
    sign: { type: 'string', control: 'select', options: ['cinema', 'kove', 'kravo', 'kembles', 'empire', 'goldas', 'zolt', 'mesk', 'bumi', 'pibo', 'velomax', 'torvis', 'tolvana', 'cadence', 'hoai', 'furrow', 'peony', 'sukhawan', 'maltese-cross', 'tower-over-waves'], default: 'cinema', label: 'Sign (invented Mare Street names)' },
    material: { type: 'string', control: 'select', options: ['glass', 'chrome', 'jelly', 'foil', 'flock'], default: 'chrome', label: 'Surface (Marcus 16 Nov: Snap + Chrome)' },
    motion: { type: 'string', control: 'select', options: ['sine', 'wave', 'snap', 'wring', 'ripple', 'still'], default: 'snap', label: 'Motion (sine: a smooth twist wave travelling along one solid)' },
    freq: { type: 'float', default: 1, label: 'Twist waves along the length (sine)' },
    palette: { type: 'int', default: 0, label: 'Palette (0 Ultraviolet, 1 Acid, 2 Bubblegum, 3 Lava, 4 Volt, 5 Mint chrome)' },
    slices: { type: 'int', default: 0, label: 'Bands (0 = one continuous solid, smooth twist)' },
    gap: { type: 'float', default: 0.012, label: 'Gap between bands' },
    stagger: { type: 'float', default: 0.55, label: 'Stagger, how far behind each band follows (0..0.95)' },
    turns: { type: 'int', default: 1, label: 'Full turns per loop (wave)' },
    amp: { type: 'float', default: 1, label: 'Amount (wring, ripple)' },
    depth: { type: 'float', default: 0.16, label: 'Half thickness (sign units, long side = 2)' },
    bevel: { type: 'float', default: 0.03, label: 'Bevel' },
    weight: { type: 'float', default: 0, label: 'Weight, grows or thins the ink' },
    flow: { type: 'float', default: 1, label: 'Surface flow' },
    scale: { type: 'float', default: 1.6, label: 'Surface pattern scale' },
    gloss: { type: 'float', default: 0.8, label: 'Gloss' },
    sway: { type: 'float', default: 0.35, label: 'Whole-object sway' },
    tilt: { type: 'float', default: 0.12, label: 'Tilt toward camera' },
    fill: { type: 'float', default: 0.8, label: 'Frame fill' },
    portrait: { type: 'bool', default: false, label: 'Stand the sign up (portrait screens)' },
    bg: { type: 'string', control: 'select', options: ['black', 'studio'], default: 'black', label: 'Background' },
    samples: { type: 'int', default: 1, label: 'Samples (4 for finals)' },
    grain: { type: 'float', default: 0.3, label: 'Grain' },
    threshold: { type: 'float', default: 0.12, label: 'Ink threshold (luminance)' },
    period: { type: 'float', default: 4, label: 'Loop (s)' },
    width: { type: 'int', default: 640, label: 'Width (640 = 33% of 1920)' },
    height: { type: 'int', default: 360, label: 'Height' },
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F)' },
    fps: { type: 'float', default: 25, label: 'Frames per second' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const W = Math.max(16, P.width), H = Math.max(16, P.height);
  const gpu = surface(W, H).canvas;
  const engine = createTwistEngine(gpu);
  if (!engine) throw new Error('ntl-twist renders on the GPU (WebGL2): open it in Studio or the exported editor; headless cascade run has no WebGL2 yet');
  // the neon glow would fatten the mask: strip it, keep the drawn ink
  const svg = readFileSync(abs(`nodes/ntl-twist/signs/${P.sign}.svg`), 'utf8').replace(/ filter="url\(#glow\)"/g, '');
  const img = await C.loadImage(Buffer.from(svg));
  engine.setField(buildField(img, (w: number, h: number) => canvas(w, h).cv, { threshold: P.threshold }));
  engine.render({ ...P, W, H }, (P.frame - 1) / Math.max(1, P.fps));
  const out = surface(W, H);
  out.context.drawImage(gpu, 0, 0);
  context.outputs.image.set(await writeImage(context, out.canvas, `${context.nodeId}.png`));
}
