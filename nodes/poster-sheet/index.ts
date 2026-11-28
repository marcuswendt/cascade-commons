// poster-sheet — one poster per clip or still, cover-cropped and packed into one grid (JPEG when `out` ends .jpg).
// `items` is one "label=path" or "label=path@0.4" (frame at 40% of a clip) per line. Tile i sits at
// ((i % columns) * thumbWidth, (i // columns) * round(thumbWidth / aspect)).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Poster Sheet',
  description: 'Packs one cover-cropped poster frame per clip or still into a gapless grid and writes it as one JPEG or PNG. Video frames need ffmpeg and ffprobe. Kept for mixed clip and still posters in one node; cascade.video.Frames feeding cascade.image.ContactSheet (cover-crop to an aspect, gap 0) covers the same sheet.',
  category: 'layout',
  tags: ['contact sheet', 'grid', 'posters', 'thumbnails', 'overview'],
  icon: 'Grid',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'object', description: 'Report: image (the written path), size [w, h], tile [w, h], columns, count.' } },
  props: {
    items: { type: 'string', default: '', label: 'Items, one "label=path[@fraction]" per line', description: 'One "label=path" per line; a clip may add "@0.4" to take the frame at 40% of its length (default 0.5).' },
    columns: { type: 'int', default: 8, label: 'Columns', description: 'Tiles per row; rows fill in order.' },
    thumbWidth: { type: 'int', default: 240, label: 'Tile width (px)', description: 'Width of each tile in pixels.' },
    aspect: { type: 'float', default: 0.8, label: 'Tile width / height', description: 'Tile width divided by height (0.8 = 4:5 portrait); tile height = round(width / aspect).' },
    quality: { type: 'int', default: 70, label: 'JPEG quality', description: 'JPEG quality 1..95 when Output ends .jpg; ignored for PNG.' },
    out: { type: 'string', default: '', label: 'Output .jpg or .png', description: 'Sheet file; .jpg or .jpeg writes JPEG, anything else PNG. Empty does nothing.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const items = String(P.items)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const i = l.indexOf('=');
      const m = l.slice(i + 1).match(/^(.*)@([0-9.]+)$/);
      return { label: l.slice(0, i), path: m ? m[1] : l.slice(i + 1), at: m ? Number(m[2]) : 0.5 };
    });
  if (!items.length || !P.out) return;
  context.outputs.info.set(
    (await runStage('poster_sheet', { items, columns: P.columns, thumb_w: P.thumbWidth, aspect: P.aspect, quality: P.quality, out: P.out })) as Record<string, unknown>,
  );
}
