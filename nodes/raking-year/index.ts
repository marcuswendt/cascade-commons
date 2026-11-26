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
  icon: 'Sun',
  runsOn: 'server',
  inputs: {},
  outputs: {
    image: { kind: 'data', type: 'image' },
  },
  props: {
    scene: { type: 'string', control: 'select', options: ['loop', 'still'], default: 'loop', label: 'Loop, or a still at Time' },
    width: { type: 'int', default: 540, label: 'Width (px; 540 = 50% of 1080)' },
    height: { type: 'int', default: 676, label: 'Height (px; ~4:5, even for h264)' },
    frame: { type: 'float', default: 0, label: 'Frame (drive with $F)' },
    fps: { type: 'float', default: 24, label: 'Frames per second' },
    loopSeconds: { type: 'float', default: 10, label: 'Loop length (s)' },
    time: { type: 'float', default: -1, label: 'Time 0..1 through the loop (-1 = from frame)' },
    intensity: { type: 'float', default: 2.6, label: 'Beam intensity' },
    ambient: { type: 'float', default: 0.012, label: 'Room light (fill)' },
    slit: { type: 'float', default: 0.07, label: 'Slit half-height (share of the view)' },
    exposure: { type: 'float', default: 1.6, label: 'Exposure' },
    seed: { type: 'int', default: 3, label: 'Seed' },
    data: { type: 'string', default: '/Users/marcus/Documents/Substrate/Work/Projects/New Conditions/data/nc-timeline.json', label: 'Weekly counts (placeholder until it exists)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const cv = await renderFrame(context.props);
  context.outputs.image.set(savePng(cv, `renders/raking-light/_work/year-${context.nodeId}.png`) as ImageRef);
}
