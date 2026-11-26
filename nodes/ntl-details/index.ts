// ntl-details — the small street details for the v2 tunnel (P371, 16 Nov 2026): blade signs, the
// pharmacy cross, street name plates, traffic lights, gold balls, festoon lamps, OPEN and 24 HRS.
// Another worker writes them to …/pairs/details/<slug>.png with an index.tsv; this node only reads
// that folder (never writes there), at render time, so a re-render picks up whatever is there.
// Each PNG is keyed to light on black (transparent or #050505 ground alike) into a cache, so the
// layer can add it as light. An empty or missing folder gives an empty list: the layer stays dark.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { canvas, exists, loadImage, savePng } from '../../lib/plotter-kit';
import type { Detail } from '../../lib/ntl-tunnel-v2';

export const definition = {
  apiVersion: 1,
  label: 'NTL Street Details',
  description: 'Reads the street detail PNGs from a folder, keys each to light on black into a cache, and lists them with their kind and aspect.',
  category: 'project',
  tags: ['ntl', 'details', 'street'],
  icon: 'Sparkles',
  runsOn: 'server',
  inputs: {},
  outputs: {
    details: { kind: 'data', type: 'array', description: 'Details found: slug, kind (cross, traffic, lamp, plate, other), keyed texture path and aspect.' },
    info: { kind: 'data', type: 'object', description: 'Folder read, detail count, kinds and skipped slugs.' },
  },
  props: {
    folder: { type: 'string', default: '/Users/marcus/.field-io/cairn/agents/C-NTL-TYPOGRAPHY/work/pairs/details', label: 'Details folder (<slug>.png, index.tsv)', description: 'Folder of detail PNGs with an optional index.tsv; read only.' },
    black: { type: 'int', default: 6, label: 'Ground keyed out (0..255; #050505 = 5)', description: 'Channel level (0 to 255) keyed out as the black ground.' },
    out: { type: 'string', default: 'renders/nike-ntl-tunnel/_details', label: 'Cache folder', description: 'Folder the keyed textures are cached in.' },
    before: { type: 'string', default: '', label: 'Only PNGs written before (local time, e.g. 2026-11-16T11:36); pins the set for a multi-part render. Empty = all', description: 'Local date-time cutoff; only PNGs modified before it are used (empty = all).' },
  },
} as const satisfies NodeDefinition;

const kindOf = (s: string): Detail['kind'] =>
  /pharm|cross/i.test(s) ? 'cross' : /traffic|signal/i.test(s) ? 'traffic' : /festoon|lamp|bulb/i.test(s) ? 'lamp' : /plate|street.?name/i.test(s) ? 'plate' : 'other';

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const out: Detail[] = [];
  const skipped: string[] = [];
  const cutoff = P.before ? Date.parse(P.before) || 0 : 0;
  if (existsSync(P.folder)) {
    // the index names the items and says what they are; PNGs without a line still come in
    const lines = new Map<string, string>();
    const idx = join(P.folder, 'index.tsv');
    if (existsSync(idx)) {
      for (const line of readFileSync(idx, 'utf8').split('\n')) {
        const slug = line.split('\t')[0]?.trim().replace(/\.png$/, '');
        if (slug && !/^slug$/i.test(slug)) lines.set(slug, line);
      }
    }
    const pngs = readdirSync(P.folder).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4)).sort();
    for (const slug of pngs) {
      const file = join(P.folder, `${slug}.png`);
      try {
        const st = statSync(file);
        if (st.size < 100 || (cutoff && st.mtimeMs > cutoff)) { skipped.push(slug); continue; }
        const tex = `${P.out}/${slug}.${Math.round(st.mtimeMs)}.png`;
        let aspect = 1;
        if (!exists(tex)) aspect = await key(file, tex, P.black);
        else { const im = await loadImage(tex); aspect = im.width / im.height; }
        out.push({ slug, kind: kindOf(`${slug} ${lines.get(slug) ?? ''}`), tex, aspect });
      } catch {
        skipped.push(slug); // still being written
      }
    }
  }
  context.outputs.details.set(out);
  context.outputs.info.set({ folder: P.folder, details: out.length, kinds: out.map((d) => `${d.slug}:${d.kind}`), skipped });
}

/** Premultiply onto black and key the ground out, so the detail adds as light. Returns the aspect. */
async function key(file: string, rel: string, black: number) {
  const img = await loadImage(file);
  const { cv, g } = canvas(img.width, img.height);
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, img.width, img.height);
  const d = data.data as Uint8ClampedArray;
  const k = 255 / Math.max(1, 255 - black);
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255;
    for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, (d[i + c] * a - black) * k);
    d[i + 3] = 255;
  }
  g.putImageData(data, 0, 0);
  savePng(cv, rel);
  return img.width / img.height;
}
