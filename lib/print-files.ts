// print-files: triangles to the bytes of a 3MF or a binary STL, in the printer's axes (Z-up, mm, resting on z = 0).
// Node only (node:zlib): import it from server nodes.
import { crc32, deflateRawSync } from 'node:zlib';
import type { Triangles, Vec3 } from './print-mesh';

export interface PrinterMesh {
  /** x, y, z per vertex, single precision: what slicers keep. */
  readonly vertices: Float32Array;
  readonly triangles: Uint32Array;
  readonly size: Vec3;
}

/**
 * Turn Y-up into Z-up (x, -z, y), move the lowest corner to 0,0,0 and round to single precision. Edges shorter
 * than that precision are collapsed whole, both triangles at once, so the mesh stays closed; if it does not, stop.
 */
export function toPrinter(m: Triangles): PrinterMesh {
  const n = m.points.length / 3;
  const turned = new Float64Array(n * 3);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const used = new Uint8Array(n);
  for (const p of m.corners) used[p] = 1;
  for (let p = 0; p < n; p++) {
    turned.set([m.points[p * 3], -m.points[p * 3 + 2], m.points[p * 3 + 1]], p * 3);
    if (used[p]) for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], turned[p * 3 + k]);
      hi[k] = Math.max(hi[k], turned[p * 3 + k]);
    }
  }
  const at = Float32Array.from(turned, (v, i) => v - lo[i % 3]);

  const parent = Uint32Array.from({ length: n }, (_, i) => i);
  const root = (p: number) => {
    while (parent[p] !== p) p = parent[p] = parent[parent[p]];
    return p;
  };
  const same = (a: number, b: number) => at[a * 3] === at[b * 3] && at[a * 3 + 1] === at[b * 3 + 1] && at[a * 3 + 2] === at[b * 3 + 2];
  for (let i = 0; i < m.corners.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = m.corners[i + k], b = m.corners[i + ((k + 1) % 3)];
    if (same(a, b)) parent[root(a)] = root(b);
  }

  const index = new Map<number, number>();
  const vertices: number[] = [];
  const triangles: number[] = [];
  const number = (p: number) => {
    let i = index.get(p);
    if (i === undefined) {
      index.set(p, (i = index.size));
      vertices.push(at[p * 3], at[p * 3 + 1], at[p * 3 + 2]);
    }
    return i;
  };
  for (let i = 0; i < m.corners.length; i += 3) {
    const [a, b, c] = [root(m.corners[i]), root(m.corners[i + 1]), root(m.corners[i + 2])];
    if (a !== b && b !== c && c !== a) triangles.push(number(a), number(b), number(c));
  }
  requireClosed(triangles, index.size);
  return { vertices: Float32Array.from(vertices), triangles: Uint32Array.from(triangles), size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] };
}

/** Every edge used once in each direction. */
function requireClosed(triangles: readonly number[], count: number) {
  const edges = new Set<number>();
  for (let i = 0; i < triangles.length; i += 3) for (let k = 0; k < 3; k++)
    edges.add(triangles[i + k] * count + triangles[i + ((k + 1) % 3)]);
  let ok = triangles.length > 0 && edges.size === triangles.length;
  if (ok) for (const e of edges) if (!edges.has((e % count) * count + Math.floor(e / count))) { ok = false; break; }
  if (!ok) throw new Error('The model has detail finer than a print file can hold, and would not stay closed. Clean it up or make it larger.');
}

/** Shortest text that reads back as the same single-precision number. */
function decimal(v: number): string {
  for (let digits = 6; digits < 9; digits++) {
    const text = Number(v.toPrecision(digits));
    if (Math.fround(text) === v) return String(text);
  }
  return String(Number(v.toPrecision(9)));
}

const escape = (s: string) => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** A 3MF package: one object, millimetres, vertices shared as in the model. */
export function threeMf(mesh: PrinterMesh, title: string): Uint8Array {
  const { vertices: v, triangles: t } = mesh;
  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>\n',
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n',
    `<metadata name="Title">${escape(title)}</metadata>\n<metadata name="Application">Cascade</metadata>\n`,
    `<resources><object id="1" type="model" name="${escape(title)}"><mesh>\n<vertices>\n`,
  ];
  for (let i = 0; i < v.length; i += 3) out.push(`<vertex x="${decimal(v[i])}" y="${decimal(v[i + 1])}" z="${decimal(v[i + 2])}"/>\n`);
  out.push('</vertices>\n<triangles>\n');
  for (let i = 0; i < t.length; i += 3) out.push(`<triangle v1="${t[i]}" v2="${t[i + 1]}" v3="${t[i + 2]}"/>\n`);
  out.push('</triangles>\n</mesh></object></resources>\n<build><item objectid="1"/></build>\n</model>\n');
  return zip([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>\n'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>\n'],
    ['3D/3dmodel.model', out.join('')],
  ]);
}

/** Binary STL. It has no units and no shared vertices; slicers read it as mm. */
export function binaryStl(mesh: PrinterMesh): Uint8Array {
  const { vertices: v, triangles: t } = mesh;
  const count = t.length / 3;
  const bytes = new Uint8Array(84 + count * 50);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode('Cascade, millimetres, Z up'));
  view.setUint32(80, count, true);
  for (let i = 0; i < count; i++) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((axis) => v[t[i * 3 + k] * 3 + axis]));
    const e = b.map((x, k) => x - a[k]), f = c.map((x, k) => x - a[k]);
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const length = Math.hypot(...n) || 1;
    [...n.map((x) => x / length), ...a, ...b, ...c].forEach((x, k) => view.setFloat32(84 + i * 50 + k * 4, x, true));
  }
  return bytes;
}

/** A zip with a fixed date, so the same model always gives the same file. */
function zip(files: readonly (readonly [string, string])[]): Uint8Array {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [path, text] of files) {
    const name = Buffer.from(path);
    const data = Buffer.from(text);
    const packed = deflateRawSync(data);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); // version needed
    common.writeUInt16LE(8, 4); // deflate
    common.writeUInt16LE(0x21, 8); // 1 January 1980
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), common, name, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    directory.push(Buffer.concat([Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), common, tail, name]));
    parts.push(local);
    offset += local.length;
  }
  const size = directory.reduce((n, d) => n + d.length, 0);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...directory, end]);
}
