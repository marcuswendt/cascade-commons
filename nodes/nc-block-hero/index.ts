// nc-block-hero — New Conditions Vol 1, The Block as the hero visual (Layer stack framing, 6 Nov).
// A year of research drops onto a pile in date order (Dec 2025 → Nov 2026), loose and grey after
// Claude Code lands, ordered and coloured as the topics form; the article pages land on top; then
// the pile squares up and condenses, band by band, into the book with its cover. Holds, dithers out.
//
// engine.js is plain JS shared with the artifact nc-block-hero.html, in two parts: createStory (the
// data loader, timeline, per-sheet transforms, camera path and print) and createCpuRenderer (the
// software z-buffer that draws it). A GPU renderer can take the same story.
//
// Loop: `frame` 1..loopFrames maps to u = 0..1 (empty at both ends, so it loops seamlessly).
// Data: placeholder weekly counts until Work/Projects/New Conditions/data/ lands; pass the dataset
// as JSON in `dataJson`: items (date, kind research or page, article 1..8) or weekly counts plus pages.
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { canvas, savePng } from '../../lib/plotter-kit';
// @ts-ignore plain JS engine shared with the artifact
import { createStory, createCpuRenderer } from './engine.js';

export const definition = {
  apiVersion: 1,
  label: 'NC Block Hero',
  description: 'Renders one frame of the New Conditions Block hero loop: a year of research sheets piling up and condensing into the book.',
  category: 'project',
  tags: ['nc', 'block', 'hero', 'loop'],
  icon: 'Box',
  runsOn: 'server',
  inputs: {},
  outputs: {
    image: { kind: 'data', type: 'image', description: 'The rendered frame as a PNG.' },
  },
  props: {
    width: { type: 'int', default: 540, label: 'Width (px)', description: 'Frame width in px.' },
    height: { type: 'int', default: 676, label: 'Height (px; even for H.264)', description: 'Frame height in px; keep it even for H.264.' },
    ss: { type: 'int', default: 2, label: 'Supersampling (per axis)', description: 'Supersampling factor per axis for anti-aliasing (2 = 4 samples per pixel).' },
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F; 1 = loop start)', description: 'Frame number, usually $F; 1 is the loop start and it wraps every loopFrames.' },
    loopFrames: { type: 'int', default: 192, label: 'Loop length (frames; 192 = 8 s at 24 fps)', description: 'Loop length in frames (192 = 8 s at 24 fps).' },
    still: { type: 'bool', default: false, label: 'Still (use At instead of Frame)', description: 'When on, renders the loop position At instead of Frame.' },
    at: { type: 'float', default: 0.5, label: 'At: loop position 0..1 for a still', description: 'Loop position 0..1 used when Still is on.' },
    seed: { type: 'int', default: 3, label: 'Seed', description: 'Random seed for sheet placement and placeholder data.' },
    dataJson: { type: 'string', default: '', label: 'Dataset JSON (empty = placeholder weekly counts)', description: 'Dataset as JSON (items or weekly counts plus pages); empty or invalid uses placeholder weekly counts.' },
    out: { type: 'string', default: 'renders/page-nc-block/hero', label: 'Work folder', description: 'Folder the frame PNG is written to, named after the node id.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  let data = {};
  if (P.dataJson) { try { data = JSON.parse(P.dataJson); } catch { data = {}; } }
  const story = createStory({ seed: P.seed, data });
  const renderer = createCpuRenderer(story, { W: P.width, H: P.height, makeCanvas: (w: number, h: number) => canvas(w, h).g });
  const u = P.still ? Math.min(1, Math.max(0, P.at)) : (((Math.round(P.frame) - 1) % P.loopFrames) + P.loopFrames) % P.loopFrames / P.loopFrames;
  const px = renderer.render(u, P.ss) as Uint8ClampedArray;
  const { cv, g } = canvas(P.width, P.height);
  const img = g.createImageData(P.width, P.height);
  img.data.set(px);
  g.putImageData(img, 0, 0);
  context.outputs.image.set(savePng(cv, `${P.out}/${context.nodeId}.png`) as ImageRef);
}
