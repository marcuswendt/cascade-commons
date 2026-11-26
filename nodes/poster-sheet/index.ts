// poster-sheet — one poster per clip or still, cover-cropped and packed into one grid (JPEG when `out` ends .jpg).
// `items` is one "label=path" or "label=path@0.4" (frame at 40% of a clip) per line. Tile i sits at
// ((i % columns) * thumbWidth, (i // columns) * round(thumbWidth / aspect)).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Poster Sheet',
  icon: 'Grid',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'any' } },
  props: {
    items: { type: 'string', default: '', label: 'Items, one "label=path[@fraction]" per line' },
    columns: { type: 'int', default: 8, label: 'Columns' },
    thumbWidth: { type: 'int', default: 240, label: 'Tile width (px)' },
    aspect: { type: 'float', default: 0.8, label: 'Tile width / height' },
    quality: { type: 'int', default: 70, label: 'JPEG quality' },
    out: { type: 'string', default: '', label: 'Output .jpg or .png' },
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
    await runStage('poster_sheet', { items, columns: P.columns, thumb_w: P.thumbWidth, aspect: P.aspect, quality: P.quality, out: P.out }),
  );
}
