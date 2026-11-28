// still-contact-sheet: Contact sheet with a label under each tile. Tiles come from connected images (`a` to `l`, labelled by `labels`, one per line, in order) and from `items` ("label|path" per line, project-relative paths). A label may hold {report.json:key}, replaced by that value of a json report (scores).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

const SLOTS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'] as const;

export const definition = {
  apiVersion: 1,
  label: 'Still Contact Sheet',
  description: 'Lays images out as a contact sheet with a label under each tile and writes it as a JPEG or PNG. Tiles come from up to twelve connected images and from a list of file paths. Kept because it writes straight to `out` and uses report labels, which portable cascade.image.ContactSheet cannot; for a plain sheet use ContactSheet.',
  category: 'layout',
  tags: ['contact sheet', 'grid', 'proof', 'labels', 'thumbnails', 'review'],
  icon: 'Grid',
  runsOn: 'server',
  inputs: {
    a: { kind: 'data', type: 'image', description: 'Tile 1 image.' }, b: { kind: 'data', type: 'image', description: 'Tile 2 image.' },
    c: { kind: 'data', type: 'image', description: 'Tile 3 image.' }, d: { kind: 'data', type: 'image', description: 'Tile 4 image.' },
    e: { kind: 'data', type: 'image', description: 'Tile 5 image.' }, f: { kind: 'data', type: 'image', description: 'Tile 6 image.' },
    g: { kind: 'data', type: 'image', description: 'Tile 7 image.' }, h: { kind: 'data', type: 'image', description: 'Tile 8 image.' },
    i: { kind: 'data', type: 'image', description: 'Tile 9 image.' }, j: { kind: 'data', type: 'image', description: 'Tile 10 image.' },
    k: { kind: 'data', type: 'image', description: 'Tile 11 image.' }, l: { kind: 'data', type: 'image', description: 'Tile 12 image.' },
  },
  outputs: {
    info: { kind: 'data', type: 'object', description: 'What was written: file path and sheet size.' },
    preview: { kind: 'data', type: 'image', description: 'Small preview of the sheet for the viewer.' },
  },
  props: {
    labels: { type: 'string', default: '', label: 'Labels for the connected images a, b, c ... (one per line, in order)', description: 'Labels for the connected images, one per line in order a, b, c; a label may contain {report.json:key} to show a value from a json report.' },
    items: { type: 'string', default: '', label: 'One "label|path" per line (placed before the connected images)', description: 'Extra tiles, one per line as label|path with project-relative paths; placed before the connected images.' },
    tileWidth: { type: 'int', default: 900, label: 'Tile width (px)', description: 'Width of each tile in pixels.' },
    columns: { type: 'int', default: 3, label: 'Columns', description: 'Number of tiles per row.' },
    out: { type: 'string', default: '', label: 'Output jpg or png', description: 'Output file path (.jpg or .png), absolute or relative to base.' },
    base: { type: 'string', default: '', label: 'Folder that relative paths resolve against', description: 'Folder that relative paths resolve against; empty uses the project folder.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const labels = String(P.labels).split('\n');
  const items: string[][] = [];
  let n = 0;
  for (const s of SLOTS) {
    const ref = (context.inputs as any)[s];
    if (ref?.path) items.push([(labels[n] ?? s).trim(), ref.path]);
    if (ref) n++;
  }
  const lines = String(P.items).split('\n').map((l) => l.trim()).filter(Boolean).map((l) => l.split('|'));
  const r = (await runStage('still_contact_sheet', {
    tile_w: P.tileWidth,
    columns: P.columns,
    out: P.out,
    base: P.base,
    items: lines.concat(items.map(([l, p]) => [l, '@cwd:' + p])),   // typed items first, connected images after
  })) as any;
  context.outputs.info.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
}
