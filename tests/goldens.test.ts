// Cooks every node that has a golden (tests/goldens/<node>/graph.cascade) and compares the output
// fingerprint to expected.json. See golden.ts for how to add one and how to recapture.
// Skipped (with a note) when no cascade CLI is reachable: set CASCADE_CLI=<path to dist/cli/index.js>.
import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { GOLDENS, goldenNode, setting } from './golden';

const cli = setting('CASCADE_CLI', '.cascade-cli');
const hasCli = cli ? existsSync(cli) : spawnSync('cascade', ['--version']).status === 0;
const nodes = existsSync(GOLDENS)
  ? readdirSync(GOLDENS, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(join(GOLDENS, d.name, 'graph.cascade')))
      .map((d) => d.name)
      .sort()
  : [];

describe.skipIf(!hasCli)('golden nodes', () => {
  for (const node of nodes) {
    test(node, () => {
      const { actual, expected } = goldenNode(node);
      expect(expected, `${node}: no expected.json, run UPDATE_GOLDENS=1`).not.toBeNull();
      const written = Object.keys(actual.images).length + Object.keys(actual.files ?? {}).length;
      expect(written, `${node}: cook wrote no image or listed file`).toBeGreaterThan(0);
      expect(actual).toEqual(expected!);
    });
  }
});
