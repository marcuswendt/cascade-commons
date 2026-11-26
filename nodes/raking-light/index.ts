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
  description: 'Renders a still book lit by a low moving lamp that rakes across the paper, silver ink and foil: a cover, a spread or the fore-edge, or a loop of all three.',
  category: 'generate',
  tags: ['book', 'lamp', 'light sweep', 'foil', 'paper', 'animation', 'loop', 'new conditions'],
  icon: 'Sun',
  runsOn: 'server',
  inputs: {},
  outputs: {
    image: { kind: 'data', type: 'image', description: 'The rendered frame as a PNG at width x height.' },
  },
  props: {
    scene: { type: 'string', control: 'select', options: ['loop', 'cover', 'spread', 'edge'], default: 'loop', label: 'Shot (loop plays all three)', description: 'Shot: cover, spread (Agency), edge (fore-edge macro), or loop (all three, dithering between them in the dark).' },
    width: { type: 'int', default: 540, label: 'Width (px; 540 = 50% of 1080)', description: 'Frame width in pixels.' },
    height: { type: 'int', default: 675, label: 'Height (px; 4:5)', description: 'Frame height in pixels.' },
    frame: { type: 'float', default: 0, label: 'Frame (drive with $F)', description: 'Timeline frame; with fps and loop length it sets the time through the shot.' },
    fps: { type: 'float', default: 24, label: 'Frames per second', description: 'Frames per second used to turn Frame into seconds.' },
    loopSeconds: { type: 'float', default: 10, label: 'Loop length (s)', description: 'Length of one pass of the light, in seconds.' },
    time: { type: 'float', default: -1, label: 'Time override 0..1 through the shot (-1 = from frame)', description: 'Position 0..1 through the shot; -1 derives it from Frame.' },
    band: { type: 'int', default: 0, label: 'Edge: band to light (1..8; 0 = follow time)', description: 'Edge shot only: which of the 8 page bands the slit lights; 0 follows time.' },
    intensity: { type: 'float', default: 2.4, label: 'Beam intensity', description: 'Brightness of the lamp beam (linear multiplier).' },
    ambient: { type: 'float', default: 0.006, label: 'Room light (fill)', description: 'Fill light in the room, 0 = black outside the beam.' },
    elevation: { type: 'float', default: 160, label: 'Lamp height above the table (mm)', description: 'Lamp height above the table in millimetres; lower rakes more.' },
    distance: { type: 'float', default: 460, label: 'Lamp distance behind the book (mm)', description: 'Lamp distance behind the book in millimetres.' },
    beam: { type: 'float', default: 8, label: 'Beam half-angle (degrees)', description: 'Beam half-angle in degrees.' },
    relief: { type: 'float', default: 0.14, label: 'Paper relief (fibre and tooth slope)', description: 'Paper surface slope from fibre and tooth; higher catches more raking light.' },
    flake: { type: 'float', default: 0.28, label: 'Silver flake tilt', description: 'Random tilt of the silver ink flakes; higher sparkles more.' },
    exposure: { type: 'float', default: 1.6, label: 'Exposure', description: 'Overall exposure multiplier before tone mapping.' },
    seed: { type: 'int', default: 3, label: 'Seed', description: 'Random seed for paper, flakes and dither.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const cv = await renderFrame(context.props);
  context.outputs.image.set(savePng(cv, `renders/raking-light/_work/${context.nodeId}.png`) as ImageRef);
}
