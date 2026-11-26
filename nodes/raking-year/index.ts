// raking-year — Raking Light turned onto the hero brief (6 Nov): a year of research files as one pile
// in date order, the eight articles as inked bands inside it, the bound book flush on top. Only the
// light moves: a slit climbs the pile in story order while the camera pulls back from the first sheet
// to the whole year, then the lamp opens over everything. Renderer and caches in lib/raking-year.ts.
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { savePng } from '../../lib/plotter-kit';
import { renderFrame } from '../../lib/raking-year';

export const definition = {
  apiVersion: 1,
  label: 'Raking Light · Year',
  description: 'Renders a year of research sheets as one pile with the bound book on top, lit by a slit of raking light that climbs the pile while the camera pulls back.',
  category: 'generate',
  tags: ['book', 'pile', 'lamp', 'light sweep', 'timeline', 'animation', 'loop', 'new conditions'],
  icon: 'Sun',
  runsOn: 'server',
  inputs: {},
  outputs: {
    image: { kind: 'data', type: 'image', description: 'The rendered frame as a PNG at width x height.' },
  },
  props: {
    scene: { type: 'string', control: 'select', options: ['loop', 'still'], default: 'loop', label: 'Loop, or a still at Time', description: 'loop follows Frame through the animation; still renders the moment at Time.' },
    width: { type: 'int', default: 540, label: 'Width (px; 540 = 50% of 1080)', description: 'Frame width in pixels.' },
    height: { type: 'int', default: 676, label: 'Height (px; ~4:5, even for h264)', description: 'Frame height in pixels; keep it even for H.264.' },
    frame: { type: 'float', default: 0, label: 'Frame (drive with $F)', description: 'Timeline frame; with fps and loop length it sets the time through the loop.' },
    fps: { type: 'float', default: 24, label: 'Frames per second', description: 'Frames per second used to turn Frame into seconds.' },
    loopSeconds: { type: 'float', default: 10, label: 'Loop length (s)', description: 'Length of the loop in seconds.' },
    time: { type: 'float', default: -1, label: 'Time 0..1 through the loop (-1 = from frame)', description: 'Position 0..1 through the loop; -1 derives it from Frame.' },
    intensity: { type: 'float', default: 2.6, label: 'Beam intensity', description: 'Brightness of the lamp beam (linear multiplier).' },
    ambient: { type: 'float', default: 0.012, label: 'Room light (fill)', description: 'Fill light in the room, 0 = black outside the beam.' },
    slit: { type: 'float', default: 0.07, label: 'Slit half-height (share of the view)', description: 'Half-height of the lit slit as a share of the view height (0..1).' },
    exposure: { type: 'float', default: 1.6, label: 'Exposure', description: 'Overall exposure multiplier before tone mapping.' },
    seed: { type: 'int', default: 3, label: 'Seed', description: 'Random seed for the sheets and paper.' },
    data: { type: 'string', default: '/Users/marcus/Documents/Substrate/Work/Projects/New Conditions/data/nc-timeline.json', label: 'Weekly counts (placeholder until it exists)', description: 'JSON of weekly file counts that sets the pile; a placeholder pile is used while the file does not exist.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const cv = await renderFrame(context.props);
  context.outputs.image.set(savePng(cv, `renders/raking-light/_work/year-${context.nodeId}.png`) as ImageRef);
}
