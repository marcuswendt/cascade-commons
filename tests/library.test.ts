// Library lint for the commons node library.
// Every node definition must carry what `cascade help node` shows an agent: a
// description, a category, a description on every prop, and typed data ports.
// ALLOWLIST holds today's failures and may only shrink: a node that is fixed
// must leave the list (the test fails if an allowlisted node now passes), a new
// node must pass from the start.
import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ALLOW_GOLDEN, ALLOW_LINT } from './library-allowlist';

const NODES = join(import.meta.dir, '..', 'nodes');
const GOLDENS = join(import.meta.dir, 'goldens');
const CATEGORIES = [
  'load', 'adjust', 'mask', 'composite', 'layout', 'type', 'generate',
  'upscale', 'export', 'video', 'analysis', 'data', 'project',
];

type Def = {
  description?: string;
  category?: string;
  tags?: string[];
  inputs?: Record<string, { kind: string; type?: string; description?: string }>;
  outputs?: Record<string, { kind: string; type?: string; description?: string }>;
  props?: Record<string, { description?: string }>;
};

export function lint(name: string, def: Def): string[] {
  const out: string[] = [];
  const words = (def.description ?? '').trim().split(/\s+/).filter(Boolean).length;
  if (words < 3) out.push('description');
  if (!def.category || !CATEGORIES.includes(def.category)) out.push('category');
  if (def.tags && !def.tags.every((t) => t === t.toLowerCase() && t.length > 0)) out.push('tags');
  if (Object.entries(def.props ?? {}).some(([, p]) => !(p.description ?? '').trim())) out.push('prop-descriptions');
  // `any` is only tolerated on an input that documents the forms it accepts
  // ("a still handle or a native image reference"): the runtime has no union types.
  const polymorphic = (p: { description?: string }) => / or /.test(p.description ?? '');
  const ports = [
    ...Object.values(def.inputs ?? {}).filter((p) => !(p.type === 'any' && polymorphic(p))),
    ...Object.values(def.outputs ?? {}),
  ];
  if (ports.some((p) => p.kind === 'data' && (p.type === 'any' || !p.type))) out.push('untyped-port');
  return out;
}

const names = readdirSync(NODES, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(NODES, d.name, 'index.ts')))
  .map((d) => d.name)
  .sort();

const defs = new Map<string, Def>();
for (const n of names) {
  const mod = await import(join(NODES, n, 'index.ts'));
  defs.set(n, mod.definition as Def);
}

describe('commons node library', () => {
  test('every node folder exports a definition', () => {
    for (const n of names) expect(defs.get(n), n).toBeTruthy();
  });

  test('metadata contract: allowlist only shrinks', () => {
    const fresh: string[] = [];
    const stale: string[] = [];
    for (const n of names) {
      const problems = lint(n, defs.get(n)!);
      const allowed = n in ALLOW_LINT;
      if (problems.length && !allowed) fresh.push(`${n}: ${problems.join(', ')}`);
      if (!problems.length && allowed) stale.push(n);
    }
    expect(fresh, 'nodes failing the library lint and not on the allowlist').toEqual([]);
    expect(stale, 'nodes now passing: remove them from ALLOW_LINT').toEqual([]);
  });

  test('every allowlist entry names a real node', () => {
    for (const n of Object.keys(ALLOW_LINT)) expect(names, n).toContain(n);
    for (const n of ALLOW_GOLDEN) expect(names, n).toContain(n);
  });

  test('goldens: nodes without one only shrink', () => {
    const missing = names.filter((n) => !existsSync(join(GOLDENS, n, 'expected.json')));
    const fresh = missing.filter((n) => !ALLOW_GOLDEN.includes(n));
    const stale = ALLOW_GOLDEN.filter((n) => !missing.includes(n));
    expect(fresh, 'nodes without a golden and not on ALLOW_GOLDEN').toEqual([]);
    expect(stale, 'nodes that now have a golden: remove them from ALLOW_GOLDEN').toEqual([]);
    console.log(`library: ${names.length} nodes, ${Object.keys(ALLOW_LINT).length} on the lint allowlist, ${missing.length} without a golden`);
  });
});
