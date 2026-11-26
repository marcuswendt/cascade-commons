// still-contact-sheet: Contact sheet with a label under each tile. Tiles come from connected images (`a` to `l`, labelled by `labels`, one per line, in order) and from `items` ("label|path" per line, project-relative paths). A label may hold {report.json:key}, replaced by that value of a json report (scores).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

const SLOTS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'] as const;

export const definition = {
  apiVersion: 1,
  label: 'Still Contact Sheet',
  icon: 'Grid',
  runsOn: 'server',
  inputs: {
    a: { kind: 'data', type: 'image' }, b: { kind: 'data', type: 'image' }, c: { kind: 'data', type: 'image' }, d: { kind: 'data', type: 'image' },
    e: { kind: 'data', type: 'image' }, f: { kind: 'data', type: 'image' }, g: { kind: 'data', type: 'image' }, h: { kind: 'data', type: 'image' },
    i: { kind: 'data', type: 'image' }, j: { kind: 'data', type: 'image' }, k: { kind: 'data', type: 'image' }, l: { kind: 'data', type: 'image' },
  },
  outputs: {
    info: { kind: 'data', type: 'any' },
    preview: { kind: 'data', type: 'image' },
  },
  props: {
    labels: { type: 'string', default: '', label: 'Labels for the connected images a, b, c ... (one per line, in order)' },
    items: { type: 'string', default: '', label: 'One "label|path" per line (placed before the connected images)' },
    tileWidth: { type: 'int', default: 900, label: 'Tile width (px)' },
    columns: { type: 'int', default: 3, label: 'Columns' },
    out: { type: 'string', default: '', label: 'Output jpg or png' },
    base: { type: 'string', default: '', label: 'Folder that relative paths resolve against' },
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
