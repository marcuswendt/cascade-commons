// ntl-sign-route — the route order of the rebuilt Mare Street signs for the NTL neon tunnel
// (P371 Entrance, 16 Nov 2026). Reads the lane files in Marcus's order (a, then b, then c), one sign
// per line: slug, then the Street View source file. The wall comes from the source: a capture looking
// _left_ puts the sign on the left wall, _right_ on the right. Signs without a PNG, and the orphaned
// kebab-house, are left out.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RouteSign } from '../../lib/ntl-tunnel';

export const definition = {
  apiVersion: 1,
  label: 'NTL Sign Route',
  icon: 'Route',
  runsOn: 'server',
  inputs: {},
  outputs: {
    route: { kind: 'data', type: 'any' },
    info: { kind: 'data', type: 'any' },
  },
  props: {
    lanes: { type: 'string', default: '/Users/marcus/.field-io/cairn/agents/C-NTL-TYPOGRAPHY/work/pairs/lanes', label: 'Lane folder' },
    order: { type: 'string', default: 'a, b, c', label: 'Lanes in route order' },
    signs: { type: 'string', default: '/Users/marcus/.field-io/cairn/agents/C-NTL-TYPOGRAPHY/work/pairs/svg', label: 'Sign PNG folder (<slug>.png)' },
    exclude: { type: 'string', default: 'kebab-house', label: 'Leave out (slugs)' },
    prefer: { type: 'string', default: '', label: 'Preferred sign folder (e.g. …/pairs/svg2); per slug, falls back to the Sign PNG folder when <slug>.png is missing there' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const skip = new Set(String(P.exclude).split(',').map((s) => s.trim()).filter(Boolean));
  const route: RouteSign[] = [];
  const missing: string[] = [];
  const fallback: string[] = [];
  const seen = new Set<string>();
  for (const lane of String(P.order).split(',').map((s) => s.trim()).filter(Boolean)) {
    const file = join(P.lanes, `${lane}.tsv`);
    if (!existsSync(file)) throw new Error(`ntl-sign-route: no lane file ${file}`);
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const [slug, source] = line.split('\t').map((s) => (s ?? '').trim());
      if (!slug || !source || skip.has(slug) || seen.has(slug)) continue;
      const preferred = P.prefer ? join(P.prefer, `${slug}.png`) : '';
      const png = preferred && existsSync(preferred) ? preferred : join(P.signs, `${slug}.png`);
      if (preferred && png !== preferred) fallback.push(slug);
      if (!existsSync(png)) { missing.push(slug); continue; }
      const side = source.includes('_left_') ? 'left' : source.includes('_right_') ? 'right' : null;
      if (!side) { missing.push(`${slug} (no side in ${source})`); continue; }
      seen.add(slug);
      route.push({ slug, side, lane, order: route.length, png });
    }
  }
  context.outputs.route.set(route);
  context.outputs.info.set({
    signs: route.length,
    left: route.filter((s) => s.side === 'left').length,
    right: route.filter((s) => s.side === 'right').length,
    missing,
    fallback,
  });
}
