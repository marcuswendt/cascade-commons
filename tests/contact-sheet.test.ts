// still_contact_sheet decodes JPEGs with PIL draft mode (item 12b): same sheet size and layout, near-identical pixels, faster.
// Needs python3 with Pillow and numpy; skipped when they are missing.
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

const hasPil = spawnSync('python3', ['-c', 'import PIL, numpy']).status === 0;

const SCRIPT = `
import sys, json, time, os, numpy as np
sys.path.insert(0, sys.argv[1])
from PIL import Image
import still_stages
d = sys.argv[2]
rng = np.random.default_rng(1)
base = (np.linspace(0, 255, 4000)[None, :, None] * np.ones((3000, 1, 3))).astype('uint8')
items = []
for i in range(6):
    p = os.path.join(d, f'in{i}.jpg')
    Image.fromarray(np.roll(base, i * 300, axis=1)).save(p, quality=90)
    items.append([f'm{i}', p])
def run(name):
    t = time.time()
    r = still_stages.still_contact_sheet({'items': items, 'tile_w': 300, 'columns': 3, 'out': os.path.join(d, name)})
    return r['sheet'], time.time() - t
run('warm.png')
a, ta = run('draft.png')
from PIL import JpegImagePlugin
orig = JpegImagePlugin.JpegImageFile.draft
JpegImagePlugin.JpegImageFile.draft = lambda self, *x, **k: None
b, tb = run('full.png')
JpegImagePlugin.JpegImageFile.draft = orig
A, B = Image.open(a), Image.open(b)
diff = float(np.abs(np.asarray(A, dtype=int) - np.asarray(B, dtype=int)).mean())
print(json.dumps({'sizeA': A.size, 'sizeB': B.size, 'diff': diff, 'draft_s': ta, 'full_s': tb}))
`;

describe.skipIf(!hasPil)('still_contact_sheet draft decode', () => {
  test('same size and layout as a full decode, pixels within noise', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sheet-'));
    const script = join(dir, 'run.py');
    writeFileSync(script, SCRIPT);
    const r = spawnSync('python3', [script, join(import.meta.dir, '..', 'runtime'), dir], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const o = JSON.parse(r.stdout.trim().split('\n').pop()!);
    expect(o.sizeA).toEqual(o.sizeB);
    expect(o.sizeA).toEqual([3 * 312 + 12, 2 * (225 + 28 + 14) + 12]);
    expect(o.diff).toBeLessThan(3);
    console.log(`contact sheet: draft ${o.draft_s.toFixed(3)} s, full ${o.full_s.toFixed(3)} s`);
  });
});
