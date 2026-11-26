// goldenNode: cook one node of the commons library headless and compare it to a stored fingerprint.
//
//   tests/goldens/<node>/graph.cascade   a tiny graph: the node under test has the id "node"; feed it with
//                                         core generators (Color, Ramp, Checkers, Noise), never files or APIs
//   tests/goldens/<node>/expected.json   { images: { "<file>": "<sha256 of the PNG bytes>" } }
//
// Core has no `cascade/testing` export yet, so this drives the cascade CLI (`cascade run --json`) in a
// throwaway project folder that symlinks this repo's nodes/ and lib/ (no Python environment needed, so
// only nodes that run in JS qualify). The CLI is CASCADE_CLI, else `cascade` on PATH.
//
// Settings come from an environment variable or, where the shell cannot set one, a flag file in tests/
// (gitignored, one line): CASCADE_CLI | .cascade-cli  path to cascade's dist/cli/index.js
//                         UPDATE_GOLDENS | .update-goldens  recapture expected.json (then review and commit it
//                         with the change that caused it)
//                         GOLDEN_OUT | .golden-out  also copy every cooked PNG into <dir>/<node>/ to look at
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

export const ROOT = join(import.meta.dir, '..');
export const GOLDENS = join(import.meta.dir, 'goldens');

export type Expected = { images: Record<string, string> };

const sha = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');

/** An environment variable, else the first line of tests/<flagFile>, else undefined. */
export function setting(envName: string, flagFile: string): string | undefined {
  if (process.env[envName]) return process.env[envName];
  const f = join(import.meta.dir, flagFile);
  return existsSync(f) ? (readFileSync(f, 'utf8').split('\n')[0].trim() || '1') : undefined;
}

export function cookGolden(node: string): Expected {
  const dir = mkdtempSync(join(tmpdir(), `golden-${node}-`));
  try {
    writeFileSync(join(dir, 'cascade.json'), JSON.stringify({ name: `golden-${node}` }));
    symlinkSync(join(ROOT, 'nodes'), join(dir, 'nodes'));
    symlinkSync(join(ROOT, 'lib'), join(dir, 'lib'));
    symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'));
    cpSync(join(GOLDENS, node, 'graph.cascade'), join(dir, 'graph.cascade'));
    const out = join(dir, 'out');
    const cli = setting('CASCADE_CLI', '.cascade-cli');
    const args = ['run', join(dir, 'graph.cascade'), '--json', '--out', out, '--seed', '1'];
    const r = cli ? spawnSync('node', [cli, ...args], { encoding: 'utf8', cwd: dir }) : spawnSync('cascade', args, { encoding: 'utf8', cwd: dir });
    const env = JSON.parse(r.stdout || '{}');
    if (!env.ok) throw new Error(`${node}: cook failed: ${env.error?.message ?? r.stderr}`);
    const images: Record<string, string> = {};
    for (const f of (env.data.images ?? []) as Array<string | { file?: string; path?: string }>) {
      const p = typeof f === 'string' ? f : (f.file ?? f.path)!;
      const abs = p.startsWith('/') ? p : join(dir, p);
      images[basename(abs)] = sha(readFileSync(abs));
      const look = setting('GOLDEN_OUT', '.golden-out');
      if (look) {
        mkdirSync(join(look, node), { recursive: true });
        cpSync(abs, join(look, node, basename(abs)));
      }
    }
    return { images };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function goldenNode(node: string): { actual: Expected; expected: Expected | null } {
  const actual = cookGolden(node);
  const file = join(GOLDENS, node, 'expected.json');
  if (setting('UPDATE_GOLDENS', '.update-goldens')) writeFileSync(file, `${JSON.stringify(actual, null, 2)}\n`);
  return { actual, expected: existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Expected) : null };
}
