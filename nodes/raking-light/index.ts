// raking-light — New Conditions Vol 1, motion direction 5 (Raking Light). The book never moves; only
// the light does: a low lamp behind the book travels across it, so the beam rakes the paper, the silver
// ink and the cover foil flash, and the page edges show as ridges. Shots: cover, spread (Agency), edge
// (the fore-edge in macro; a slit picks one piece's band). `loop` plays all three, dithering between
// them in the dark. The renderer and its per-shot caches live in lib/raking-light.ts.
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { savePng } from '../../lib/plotter-kit';
import { renderFrame } from '../../lib/raking-light';

export const definition = {
  apiVersion: 1,
  label: 'Raking Light',
  icon: 'Sun',
  runsOn: 'server',
  inputs: {},
  outputs: {
    image: { kind: 'data', type: 'image' },
  },
  props: {
    scene: { type: 'string', control: 'select', options: ['loop', 'cover', 'spread', 'edge'], default: 'loop', label: 'Shot (loop plays all three)' },
    width: { type: 'int', default: 540, label: 'Width (px; 540 = 50% of 1080)' },
    height: { type: 'int', default: 675, label: 'Height (px; 4:5)' },
    frame: { type: 'float', default: 0, label: 'Frame (drive with $F)' },
    fps: { type: 'float', default: 24, label: 'Frames per second' },
    loopSeconds: { type: 'float', default: 10, label: 'Loop length (s)' },
    time: { type: 'float', default: -1, label: 'Time override 0..1 through the shot (-1 = from frame)' },
    band: { type: 'int', default: 0, label: 'Edge: band to light (1..8; 0 = follow time)' },
    intensity: { type: 'float', default: 2.4, label: 'Beam intensity' },
    ambient: { type: 'float', default: 0.006, label: 'Room light (fill)' },
    elevation: { type: 'float', default: 160, label: 'Lamp height above the table (mm)' },
    distance: { type: 'float', default: 460, label: 'Lamp distance behind the book (mm)' },
    beam: { type: 'float', default: 8, label: 'Beam half-angle (degrees)' },
    relief: { type: 'float', default: 0.14, label: 'Paper relief (fibre and tooth slope)' },
    flake: { type: 'float', default: 0.28, label: 'Silver flake tilt' },
    exposure: { type: 'float', default: 1.6, label: 'Exposure' },
    seed: { type: 'int', default: 3, label: 'Seed' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const cv = await renderFrame(context.props);
  context.outputs.image.set(savePng(cv, `renders/raking-light/_work/${context.nodeId}.png`) as ImageRef);
}
