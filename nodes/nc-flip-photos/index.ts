// nc-flip-photos — Jann's in-situ shots of the printed New Conditions Vol 1, centre-cropped to the
// film's aspect (4:5) at full size and cached in renders/page-nc-flip/photos/. Some of the "png"
// files are JPEG inside; the canvas decoder sniffs the bytes, so either loads.
// Chosen (12 Nov): NC_MU88 (cover on the steel shelf, raking sun) opens; NC_MU71 (Cloud Observatory
// opener in leaf shadow) closes, matching the last rendered spread. NC_MU109 is out: AI-garbled labels.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { join } from 'node:path';
import { abs, canvas, exists, loadImage, savePng } from '../../lib/plotter-kit';
import type { PhotoSet } from '../../lib/nc-flip';

export const definition = {
  apiVersion: 1,
  label: 'NC Flip: Photos',
  icon: 'Image',
  runsOn: 'server',
  inputs: {},
  outputs: { photos: { kind: 'data', type: 'any' } },
  props: {
    source: { type: 'string', default: '/Users/marcus/.field-io/cairn/agents/C-THE-BLOCK/work/jann-mockups', label: "Jann's mock-up folder" },
    names: { type: 'string', default: 'NC_MU88,NC_MU71', label: 'Shots (file names without extension)' },
    width: { type: 'int', default: 1080, label: 'Crop width (px)' },
    height: { type: 'int', default: 1350, label: 'Crop height (px)' },
    out: { type: 'string', default: 'renders/page-nc-flip/photos', label: 'Crop folder' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const set: PhotoSet = { photos: {}, width: P.width, height: P.height };
  for (const name of String(P.names).split(',').map((s) => s.trim()).filter(Boolean)) {
    const rel = `${P.out}/${name}-${P.width}x${P.height}.png`;
    if (!exists(rel)) {
      let src = join(P.source, `${name}.png`);
      if (!exists(src)) src = join(P.source, `${name}.jpeg`);
      const img = await loadImage(src);
      const s = Math.max(P.width / img.width, P.height / img.height);
      const w = P.width / s, h = P.height / s;
      const { cv, g } = canvas(P.width, P.height);
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h, 0, 0, P.width, P.height);
      savePng(cv, rel);
    }
    set.photos[name] = abs(rel);
  }
  context.outputs.photos.set(set);
}
