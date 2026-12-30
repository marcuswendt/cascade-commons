// The print-* nodes against models whose answers are known by arithmetic. PrusaSlicer is never started: print-slice runs
// a small stand-in script that records its arguments and answers in PrusaSlicer's format, or hangs.
import { afterAll, describe, expect, test } from 'bun:test';
import { createGeometry, type Geometry } from 'cascade/contracts';
import type { SolidKernel } from 'cascade/runtime';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { flatConfig, sliceTotals } from '../lib/prusa-profile';
import * as check from '../nodes/print-check/index';
import * as exporter from '../nodes/print-export/index';
import * as slice from '../nodes/print-slice/index';

const dir = mkdtempSync(join(tmpdir(), 'print-test-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

type V = readonly [number, number, number];

function solid(points: readonly V[], faces: readonly (readonly number[])[]): Geometry {
  const offsets = [0];
  for (const f of faces) offsets.push(offsets[offsets.length - 1] + f.length);
  return createGeometry({
    pointCount: points.length,
    point: { P: { storage: 'f64', size: 3, data: Float64Array.from(points.flat()) } },
    topology: {
      vertexPoints: Int32Array.from(faces.flat()), offsets: Int32Array.from(offsets),
      kinds: new Uint8Array(faces.length), closed: new Uint8Array(faces.length).fill(1),
    },
  });
}

/** Boxes as separate shells, each given by its lowest and highest corner. `inward` turns one inside out: a hollow. */
function boxes(...list: { lo: V; hi: V; inward?: boolean }[]): Geometry {
  const points: V[] = [];
  const faces: number[][] = [];
  for (const { lo, hi, inward } of list) {
    const at = points.length;
    for (let i = 0; i < 8; i++) points.push([i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]]);
    for (const f of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]])
      faces.push((inward ? [...f].reverse() : f).map((p) => p + at));
  }
  return solid(points, faces);
}

const defaults = (definition: { props: Record<string, { default: unknown }> }) =>
  Object.fromEntries(Object.entries(definition.props).map(([k, p]) => [k, p.default]));

/** Run a node's execute with its default props, as a host would. */
async function cook(node: { definition: any; execute: (context: any) => Promise<void> }, inputs: object, props: object = {}, solids?: SolidKernel): Promise<any> {
  const out: Record<string, unknown> = {};
  const outputs = Object.fromEntries(Object.keys(node.definition.outputs).map((k) => [k, { set: (v: unknown) => { out[k] = v; } }]));
  await node.execute({ inputs, props: { ...defaults(node.definition), ...props }, outputs, capabilities: { assets: { solids } }, signal: new AbortController().signal });
  return out;
}

const report = async (g: Geometry, props: object = {}) => (await cook(check, { geometry: g }, props)).report;

describe('print-check', () => {
  test('a sound block: no errors, no warnings, size and volume by arithmetic', async () => {
    const r = await report(boxes({ lo: [0, 0, 0], hi: [20, 30, 10] }));
    expect(r).toMatchObject({ ok: true, errors: [], warnings: [], closed: true, solid: true, fits: 'yes', volume: 6000, parts: 1, cavities: 0 });
    expect(r.size).toEqual({ width: 20, depth: 10, height: 30 });
  });

  test('bed: fits, fits turned, does not fit, too tall', async () => {
    expect((await report(boxes({ lo: [0, 0, 0], hi: [250, 220, 210] }))).fits).toBe('yes');
    const turned = await report(boxes({ lo: [0, 0, 0], hi: [200, 10, 240] }));
    expect(turned).toMatchObject({ fits: 'turned', ok: true });
    expect(turned.warnings.join()).toContain('turned by 90°');
    expect(await report(boxes({ lo: [0, 0, 0], hi: [260, 10, 10] }))).toMatchObject({ fits: 'no', ok: false });
    expect(await report(boxes({ lo: [0, 0, 0], hi: [10, 221, 10] }))).toMatchObject({ fits: 'no', ok: false });
  });

  test('thin walls: a 0.5 mm plate is thin over both large faces and nowhere else', async () => {
    const plate = boxes({ lo: [0, 0, 0], hi: [20, 20, 0.5] });
    const r = await report(plate);
    expect(r.thin.thinnest).toBeCloseTo(0.5, 3);
    expect(r.thin.area).toBeCloseTo(800, 2);
    expect(r.ok).toBe(true);
    expect((await report(plate, { minWall: 0.5 })).thin.area).toBe(0);
    expect((await report(plate, { minWall: 0 })).thin).toBeNull();
  });

  test('overhangs: a raised slab counts its underside, the face on the bed does not', async () => {
    const post = { lo: [0, 0, 0], hi: [10, 20, 10] } as const;
    const r = await report(boxes(post, { lo: [20, 10, 0], hi: [40, 15, 10] }), { parts: 2 });
    expect(r.overhangs.steepest).toBe(90);
    expect(r.overhangs.area).toBeCloseTo(200, 3);
    expect((await report(boxes(post))).overhangs.area).toBe(0);
  });

  test('overhangs: a 45° face passes the default limit and fails a stricter one', async () => {
    const wedge = solid(
      [[0, 0, 0], [10, 0, 0], [20, 10, 0], [0, 10, 0], [0, 0, 10], [10, 0, 10], [20, 10, 10], [0, 10, 10]],
      [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]],
    );
    expect((await report(wedge)).overhangs.area).toBe(0);
    const strict = await report(wedge, { maxOverhang: 40 });
    expect(strict.overhangs.steepest).toBeCloseTo(45, 2);
    expect(strict.overhangs.area).toBeCloseTo(Math.SQRT2 * 100, 2);
  });

  test('separate parts and closed hollows', async () => {
    const two = boxes({ lo: [0, 0, 0], hi: [5, 5, 5] }, { lo: [10, 0, 0], hi: [15, 5, 5] });
    const r = await report(two);
    expect(r.parts).toBe(2);
    expect(r.warnings.join()).toContain('2 separate parts, expected 1');
    expect((await report(two, { parts: 2 })).warnings).toEqual([]);
    const hollow = await report(boxes({ lo: [0, 0, 0], hi: [20, 20, 20] }, { lo: [5, 5, 5], hi: [15, 15, 15], inward: true }));
    expect(hollow).toMatchObject({ parts: 1, cavities: 1, volume: 7000 });
  });

  test('an open mesh is an error, and stops the run only when asked', async () => {
    const whole = boxes({ lo: [0, 0, 0], hi: [5, 5, 5] });
    const open = solid(
      Array.from({ length: 8 }, (_, i): V => [i & 1 ? 5 : 0, i & 2 ? 5 : 0, i & 4 ? 5 : 0]),
      [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2]],
    );
    const r = await report(open);
    expect(r).toMatchObject({ ok: false, closed: false, solid: false, thin: null, overhangs: null });
    expect(r.errors.length).toBeGreaterThan(0);
    await expect(report(open, { stop: true })).rejects.toThrow('print-check:');
    expect((await report(whole, { stop: true })).ok).toBe(true);
  });

  test('marks: thin faces red, overhangs orange, groups named', async () => {
    const { geometry } = await cook(check, { geometry: boxes({ lo: [0, 0, 0], hi: [20, 20, 0.5] }, { lo: [30, 10, 0], hi: [40, 20, 10] }) }, { parts: 2 });
    expect([...geometry.primitiveGroups.thin]).toEqual([1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect([...geometry.primitiveGroups.overhang]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0]);
    const red = [...geometry.primitive.Cd.data.slice(0, 4)];
    const orange = [...geometry.primitive.Cd.data.slice(32, 36)];
    expect(red[0]).toBeGreaterThan(red[1] * 3);
    expect(orange[1]).toBeGreaterThan(orange[2] * 2);
  });
});

interface Read { vertices: number[][]; triangles: number[][] }

function read3mf(file: string): Read & { xml: string; names: string[] } {
  const b = readFileSync(file);
  const files = new Map<string, string>();
  for (let at = 0; b.readUInt32LE(at) === 0x04034b50;) {
    const packed = b.readUInt32LE(at + 18), name = b.readUInt16LE(at + 26), start = at + 30 + name;
    files.set(b.toString('utf8', at + 30, start), inflateRawSync(b.subarray(start, start + packed)).toString('utf8'));
    at = start + packed;
  }
  const xml = files.get('3D/3dmodel.model')!;
  return {
    xml, names: [...files.keys()],
    vertices: [...xml.matchAll(/<vertex x="(.+?)" y="(.+?)" z="(.+?)"\/>/g)].map((m) => m.slice(1).map(Number)),
    triangles: [...xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"\/>/g)].map((m) => m.slice(1).map(Number)),
  };
}

function readStl(file: string): Read {
  const b = readFileSync(file);
  const count = b.readUInt32LE(80);
  expect(b.length).toBe(84 + count * 50);
  const index = new Map<string, number>();
  const vertices: number[][] = [];
  const triangles = Array.from({ length: count }, (_, i) => [0, 1, 2].map((k) => {
    const p = [0, 1, 2].map((axis) => b.readFloatLE(84 + i * 50 + 12 + k * 12 + axis * 4));
    const key = p.join();
    if (!index.has(key)) index.set(key, vertices.push(p) - 1);
    return index.get(key)!;
  }));
  return { vertices, triangles };
}

function measure({ vertices, triangles }: Read) {
  const low = [0, 1, 2].map((k) => Math.min(...vertices.map((v) => v[k])));
  const size = [0, 1, 2].map((k) => Math.max(...vertices.map((v) => v[k])) - low[k]);
  const edges = new Set(triangles.flatMap(([a, b, c]) => [`${a},${b}`, `${b},${c}`, `${c},${a}`]));
  const closed = edges.size === triangles.length * 3 && [...edges].every((e) => edges.has(e.split(',').reverse().join()));
  const volume = triangles.reduce((sum, [a, b, c]) => {
    const [p, q, r] = [vertices[a], vertices[b], vertices[c]];
    return sum + (p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6;
  }, 0);
  return { low, size, closed, volume };
}

describe('print-export', () => {
  const block = boxes({ lo: [-5, -7, 3], hi: [15, 23, 13] }); // 20 wide, 30 tall (Y), 10 deep (Z)

  test('3MF: millimetres, Z up, on the bed, closed, same volume', async () => {
    const { file, info } = await cook(exporter, { geometry: block }, { out: join(dir, 'block.stl') });
    expect(file).toBe(join(dir, 'block.3mf')); // the extension follows the format
    const r = read3mf(file);
    expect(r.names).toEqual(['[Content_Types].xml', '_rels/.rels', '3D/3dmodel.model']);
    expect(r.xml).toContain('unit="millimeter"');
    expect(r.vertices.length).toBe(8);
    expect(measure(r)).toEqual({ low: [0, 0, 0], size: [20, 10, 30], closed: true, volume: 6000 });
    expect(info).toMatchObject({ size: { width: 20, depth: 10, height: 30 }, volume: 6000, triangles: 12, vertices: 8 });
    expect(existsSync(`${file}.part`)).toBe(false);
  });

  test('STL: same size, closed, positive volume', async () => {
    const { file } = await cook(exporter, { geometry: block }, { out: join(dir, 'block'), format: 'stl' });
    expect(measure(readStl(file))).toEqual({ low: [0, 0, 0], size: [20, 10, 30], closed: true, volume: 6000 });
  });

  test('a front corner of the model stays at the front of the bed: y = -z', async () => {
    // A step at high Z (towards the viewer) must land at low bed y.
    const step = boxes({ lo: [0, 0, 0], hi: [10, 10, 10] }, { lo: [0, 0, 20], hi: [10, 2, 30] });
    const { file } = await cook(exporter, { geometry: step }, { out: join(dir, 'step') });
    const low = read3mf(file).vertices.filter((v) => v[2] === 2).map((v) => v[1]);
    expect(Math.max(...low)).toBe(10);
  });

  test('the same model gives the same bytes', async () => {
    const a = await cook(exporter, { geometry: block }, { out: join(dir, 'same') });
    const first = readFileSync(a.file);
    await cook(exporter, { geometry: block }, { out: join(dir, 'same') });
    expect(readFileSync(a.file).equals(first)).toBe(true);
  });

  test('a concave face goes to the solid kernel wound counter-clockwise', async () => {
    const L: [number, number][] = [[0, 0], [20, 0], [20, 10], [10, 10], [10, 20], [0, 20]];
    const prism = solid(
      [...L.map(([x, y]): V => [x, y, 0]), ...L.map(([x, y]): V => [x, y, 5])],
      [[5, 4, 3, 2, 1, 0], [6, 7, 8, 9, 10, 11], ...L.map((_, i) => [i, (i + 1) % 6, 6 + ((i + 1) % 6), 6 + i])],
    );
    await expect(cook(exporter, { geometry: prism }, { out: join(dir, 'L') })).rejects.toThrow('no solid kernel');
    const area = (p: readonly (readonly number[])[]) => p.reduce((n, [x, y], i) => n + x * p[(i + 1) % p.length][1] - y * p[(i + 1) % p.length][0], 0) / 2;
    const kernel = {
      triangulate: async (polygons: [number, number][][]) => polygons.map((p) => {
        expect(area(p)).toBeCloseTo(300);
        // The inside corner sees every other corner, so a fan from it is right.
        const from = p.findIndex(([x, y]) => x === 10 && y === 10);
        return [1, 2, 3, 4].map((i) => [from, (from + i) % 6, (from + i + 1) % 6]);
      }),
    } as unknown as SolidKernel;
    const { file } = await cook(exporter, { geometry: prism }, { out: join(dir, 'L') }, kernel);
    const m = measure(read3mf(file));
    expect(m.closed).toBe(true);
    expect(m.volume).toBeCloseTo(1500, 6);
  });

  test('an open or inside-out model is refused and writes nothing', async () => {
    const inside = boxes({ lo: [0, 0, 0], hi: [5, 5, 5], inward: true });
    await expect(cook(exporter, { geometry: inside }, { out: join(dir, 'bad') })).rejects.toThrow('print-export: the model');
    expect(existsSync(join(dir, 'bad.3mf'))).toBe(false);
  });
});

const PROFILE = join(import.meta.dir, 'fixtures', 'print-profile.ini');
const NAMES = { printer: 'Test Printer 0.4', print: '0.20mm TEST', filament: 'Test PLA' };

describe('prusa-profile', () => {
  const text = readFileSync(PROFILE, 'utf8');
  const lines = (ini: string) => new Map(ini.trim().split('\n').map((l) => l.split(' = ') as [string, string]));

  test('later parents win, a profile wins over its parents, changed settings win over all', () => {
    const c = lines(flatConfig(text, NAMES, 'fill_density = 40%'));
    expect(c.get('layer_height')).toBe('0.2');
    expect(c.get('perimeters')).toBe('3');
    expect(c.get('fill_density')).toBe('40%');
    expect(c.get('bed_shape')).toBe('0x0,250x0,250x210,0x210');
    expect(c.get('start_gcode')).toBe('G28 ; home\\nG1 Z5 F5000');
    expect(c.get('printer_settings_id')).toBe('Test Printer 0.4');
    expect(c.get('binary_gcode')).toBe('0');
  });

  test('nothing that reaches a printer or runs a program gets through', () => {
    const c = flatConfig(text, NAMES);
    expect(c).not.toMatch(/post_process|print_?host|host_type|inherits|compatible_|default_print/);
    for (const line of ['post_process = /bin/sh', 'print_host = 10.0.0.2', 'printhost_apikey = x'])
      expect(() => flatConfig(text, NAMES, line)).toThrow('is not allowed');
  });

  test('a wrong name lists the closest profiles; a plain exported config needs no names', () => {
    expect(() => flatConfig(text, { ...NAMES, filament: 'PLA' })).toThrow('Closest: Test PLA');
    expect(flatConfig('layer_height = 0.1\npost_process = x\n', NAMES)).toBe('binary_gcode = 0\nlayer_height = 0.1\n');
  });

  test('print time and filament, with days and several extruders', () => {
    const g = (time: string, grams: string) => `G1 X1\n; filament used [mm] = 1234.50\n; filament used [cm3] = 2.97\n; filament used [g] = ${grams}\n; total filament used [g] = 99\n; estimated printing time (normal mode) = ${time}\n; estimated printing time (silent mode) = 9h\n`;
    expect(sliceTotals(g('1h 2m 3s', '3.68'))).toEqual({ printTime: '1h 2m 3s', seconds: 3723, filamentMm: 1234.5, filamentCm3: 2.97, filamentG: 3.68 });
    expect(sliceTotals(g('1d 0h 0m 5s', '1.5, 2.25'))).toMatchObject({ seconds: 86405, filamentG: 3.75 });
    expect(() => sliceTotals('G1 X1\n')).toThrow('no print time');
  });
});

describe('print-slice, with a stand-in for PrusaSlicer', () => {
  const model = join(dir, 'model.3mf');
  writeFileSync(model, 'not read by the stand-in');

  /** A shell script that logs each call's arguments, one per line, then runs the branch for that step. */
  function standIn(name: string, info: string, slicing: string) {
    const app = join(dir, name);
    const log = join(dir, `${name}.log`);
    writeFileSync(app, `#!/bin/sh
printf '%s\\n' "$@" == >> '${log}'
for a in "$@"; do [ "$p" = --output ] && out="$a"; [ "$a" = --info ] && info=1; p="$a"; done
if [ "$info" ]; then
${info}
else
${slicing}
fi
`);
    chmodSync(app, 0o755);
    return { app, calls: () => readFileSync(log, 'utf8').trim().split('==').map((c) => c.trim().split('\n')).filter((c) => c[0]) };
  }
  const INFO = `printf '[model.3mf]\\nsize_x = 80.000000\\nsize_y = 50.000000\\nsize_z = 43.000000\\nnumber_of_facets = 218\\nmanifold = yes\\nnumber_of_parts = 1\\n'`;
  const SLICED = `echo '10 => Processing triangulated mesh'
echo 'print warning: Low bed adhesion' >&2
printf 'G1 X1\\n; filament used [mm] = 5000.00\\n; filament used [cm3] = 12.03\\n; filament used [g] = 14.91\\n; estimated printing time (normal mode) = 1h 1m 1s\\n' > "$out"`;
  const run = (app: string, name: string, props: object = {}) =>
    cook(slice, { model }, { app, profiles: PROFILE, ...NAMES, out: join(dir, name), ...props });

  test('arguments of both steps, G-code moved into place, totals and warnings read', async () => {
    const s = standIn('ok', INFO, SLICED);
    const r = await run(s.app, 'ok.gcode');
    const [info, slicing] = s.calls();
    const scratch = info[1];
    expect(info).toEqual(['--datadir', scratch, '--info', model]);
    expect(slicing).toEqual(['--datadir', scratch, '--load', join(dir, 'ok.ini'), '--export-gcode', '--output', join(scratch, 'model.gcode'), model]);
    expect(existsSync(scratch)).toBe(false);
    expect(readFileSync(r.gcode, 'utf8')).toStartWith('G1 X1');
    expect(r).toMatchObject({ gcode: join(dir, 'ok.gcode'), seconds: 3661, grams: 14.91 });
    expect(r.info).toMatchObject({ printTime: '1h 1m 1s', filamentMm: 5000, size: { width: 80, depth: 50, height: 43 }, warnings: ['print warning: Low bed adhesion'] });
  });

  test('a model that needs repair is refused before slicing', async () => {
    const s = standIn('repair', `printf 'size_x = 1\\nmanifold = no\\nopen_edges = 3\\n'`, SLICED);
    await expect(run(s.app, 'repair.gcode')).rejects.toThrow('needs repair. manifold = no; open_edges = 3');
    expect(s.calls().length).toBe(1);
  });

  test('a hang fails with the step, the limit and what to do, and leaves no process or G-code', async () => {
    const pid = join(dir, 'hang.pid');
    const s = standIn('hang', `echo $$ > '${pid}'; exec sleep 30`, SLICED);
    const started = Date.now();
    await expect(run(s.app, 'hang.gcode', { timeout: 0.01 })).rejects.toThrow(/hung while reading the model: it was not finished after 0\.6 s and was stopped\. It printed nothing\. Open PrusaSlicer once by hand/);
    expect(Date.now() - started).toBeLessThan(5000);
    expect(() => process.kill(Number(readFileSync(pid, 'utf8')), 0)).toThrow();
    expect(existsSync(join(dir, 'hang.gcode'))).toBe(false);
  });

  test('a hang while slicing says so and quotes the last output', async () => {
    const s = standIn('hang2', INFO, `echo '20 => Generating perimeters'; exec sleep 30`);
    await expect(run(s.app, 'hang2.gcode', { timeout: 0.01 })).rejects.toThrow(/hung while slicing.*Last output: 20 => Generating perimeters/);
  });

  test('a failure carries the slicer\'s own words', async () => {
    const s = standIn('fail', INFO, `echo 'Objects could not fit on the bed' >&2; exit 1`);
    await expect(run(s.app, 'fail.gcode')).rejects.toThrow('failed while slicing. Objects could not fit on the bed');
  });

  test('Slice off writes the config and starts nothing', async () => {
    const s = standIn('off', INFO, SLICED);
    const r = await run(s.app, 'off.gcode', { slice: false });
    expect(r.gcode).toBe('');
    expect(readFileSync(join(dir, 'off.ini'), 'utf8')).toContain('layer_height = 0.2\n');
    expect(existsSync(join(dir, 'off.log'))).toBe(false);
  });
});
