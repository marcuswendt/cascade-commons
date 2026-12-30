// runtime/worker.py is the warm twin of node_cli.py (exec.stages.worker): same stages, one process, NDJSON protocol.
import { describe, expect, test } from 'bun:test';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const ROOT = join(import.meta.dir, '..');
const hasPy = spawnSync('python3', ['-c', 'import PIL, numpy']).status === 0;

describe.skipIf(!hasPy)('warm stage worker', () => {
  test('answers by id, reports errors, keeps stdout clean, stays warm after a failure', async () => {
    const proc = spawn('python3', [join(ROOT, 'runtime', 'worker.py')], { cwd: ROOT });
    const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
    const ask = async (msg: object) => {
      proc.stdin.write(JSON.stringify(msg) + '\n');
      return JSON.parse((await lines.next()).value as string);
    };
    try {
      expect(await ask({ id: 1, stage: 'still_contact_sheet', args: { items: [], tile_w: 100, columns: 2, out: 'x.png' } }))
        .toEqual({ id: 1, ok: true, result: { sheet: null } });
      const unknown = await ask({ id: 2, stage: 'no_such_stage', args: {} });
      expect(unknown.ok).toBe(false);
      expect(unknown.error).toContain('no_such_stage');
      const bad = await ask({ id: 3, stage: 'still_contact_sheet', args: {} });
      expect(bad.ok).toBe(false);
      expect(bad.id).toBe(3);
      expect((await ask({ id: 4, stage: 'still_contact_sheet', args: { items: [], tile_w: 100, columns: 2, out: 'x.png' } })).ok).toBe(true);
    } finally {
      proc.kill();
    }
  });
});
