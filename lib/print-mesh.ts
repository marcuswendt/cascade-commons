// print-mesh: what the print-* nodes share about a solid. Host-free (no node:*), so print-check stays portable.
// Cascade models are Y-up with 1 unit = 1 mm; faces are closed `poly` primitives over a 3-wide P, wound outwards.
import type { Geometry } from 'cascade/contracts';
import { faceAreaVector, isFace, positionReader, type SolidKernel } from 'cascade/runtime';

export type Vec3 = [number, number, number];

export interface Triangles {
  /** x, y, z per point of the geometry, in the model's own axes. */
  readonly points: Float64Array;
  /** Three point numbers per triangle, wound as the face was. */
  readonly corners: Uint32Array;
  /** The face each triangle came from. */
  readonly primitive: Uint32Array;
}

const turn = (a: readonly number[], b: readonly number[], c: readonly number[]) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** Every face as triangles over the same points: a fan where one fits, the solid kernel for concave faces. */
export async function trianglesOf(geometry: Geometry, kernel: SolidKernel | undefined): Promise<Triangles> {
  const { vertexPoints, offsets } = geometry.topology;
  const at = positionReader(geometry);
  const points = new Float64Array(geometry.pointCount * 3);
  for (let p = 0; p < geometry.pointCount; p++) for (let k = 0; k < 3; k++) points[p * 3 + k] = at(p, k);

  const perFace: (readonly (readonly number[])[])[] = [];
  const hard: { face: number; polygon: [number, number][] }[] = [];
  for (let f = 0; f < geometry.primitiveCount; f++) {
    perFace.push([]);
    if (!isFace(geometry, f)) continue;
    const start = offsets[f];
    const sides = offsets[f + 1] - start;
    const fan = Array.from({ length: sides - 2 }, (_, i) => [0, i + 1, i + 2]);
    perFace[f] = fan;
    if (sides === 3) continue;
    const normal = faceAreaVector(geometry, f, at);
    // Drop the normal's largest axis; the order of the other two keeps the polygon counter-clockwise.
    const drop = [0, 1, 2].reduce((best, k) => (Math.abs(normal[k]) > Math.abs(normal[best]) ? k : best), 0);
    const [u, v] = normal[drop] > 0 ? [(drop + 1) % 3, (drop + 2) % 3] : [(drop + 2) % 3, (drop + 1) % 3];
    const polygon = Array.from({ length: sides }, (_, i): [number, number] => [at(vertexPoints[start + i], u), at(vertexPoints[start + i], v)]);
    const small = 1e-12 * Math.abs(normal[drop]);
    const fits = fan.every(([, i, j]) => turn(polygon[0], polygon[i], polygon[j]) > small && turn(polygon[0], polygon[1], polygon[j]) > small);
    if (!fits) hard.push({ face: f, polygon });
  }
  if (hard.length) {
    if (!kernel) throw new Error('This host has no solid kernel, so concave faces cannot be split into triangles here.');
    const solved = await kernel.triangulate(hard.map((h) => h.polygon));
    hard.forEach(({ face, polygon }, i) => {
      if (solved[i].length !== polygon.length - 2) throw new Error(`Face ${face} crosses itself, so it has no inside.`);
      perFace[face] = solved[i];
    });
  }

  const count = perFace.reduce((n, list) => n + list.length, 0);
  const corners = new Uint32Array(count * 3);
  const primitive = new Uint32Array(count);
  let t = 0;
  perFace.forEach((list, f) => {
    for (const [a, b, c] of list) {
      corners.set([vertexPoints[offsets[f] + a], vertexPoints[offsets[f] + b], vertexPoints[offsets[f] + c]], t * 3);
      primitive[t++] = f;
    }
  });
  return { points, corners, primitive };
}

export const cornerOf = (m: Triangles, t: number, i: number): Vec3 => {
  const p = m.corners[t * 3 + i] * 3;
  return [m.points[p], m.points[p + 1], m.points[p + 2]];
};
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Unit outward normal and area of a triangle; null when it has no area. */
export function facing(m: Triangles, t: number): { normal: Vec3; area: number } | null {
  const a = cornerOf(m, t, 0);
  const n = cross(sub(cornerOf(m, t, 1), a), sub(cornerOf(m, t, 2), a));
  const length = Math.hypot(...n);
  return length > 0 ? { normal: [n[0] / length, n[1] / length, n[2] / length], area: length / 2 } : null;
}

const LEAF = 4;

/** A box tree over the triangles, for finding those near a short segment. */
function boxTree(m: Triangles) {
  const count = m.primitive.length;
  const box = new Float64Array(count * 6);
  for (let t = 0; t < count; t++) {
    const c = [cornerOf(m, t, 0), cornerOf(m, t, 1), cornerOf(m, t, 2)];
    for (let k = 0; k < 3; k++) {
      box[t * 6 + k] = Math.min(c[0][k], c[1][k], c[2][k]);
      box[t * 6 + 3 + k] = Math.max(c[0][k], c[1][k], c[2][k]);
    }
  }
  const order = Uint32Array.from({ length: count }, (_, i) => i);
  type Node = { bounds: number[]; start: number; end: number; left?: Node; right?: Node };
  const middle = (t: number, k: number) => box[t * 6 + k] + box[t * 6 + 3 + k];
  const build = (start: number, end: number): Node => {
    const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = start; i < end; i++) for (let k = 0; k < 3; k++) {
      const t = order[i];
      bounds[k] = Math.min(bounds[k], box[t * 6 + k]);
      bounds[k + 3] = Math.max(bounds[k + 3], box[t * 6 + 3 + k]);
      lo[k] = Math.min(lo[k], middle(t, k));
      hi[k] = Math.max(hi[k], middle(t, k));
    }
    const node: Node = { bounds, start, end };
    if (end - start <= LEAF) return node;
    const axis = [0, 1, 2].reduce((best, k) => (hi[k] - lo[k] > hi[best] - lo[best] ? k : best), 0);
    const split = (lo[axis] + hi[axis]) / 2;
    let i = start;
    for (let j = start; j < end; j++) if (middle(order[j], axis) < split) {
      [order[i], order[j]] = [order[j], order[i]];
      i++;
    }
    if (i === start || i === end) i = (start + end) >> 1;
    node.left = build(start, i);
    node.right = build(i, end);
    return node;
  };
  const top = build(0, count);
  return (lo: Vec3, hi: Vec3, visit: (t: number) => void) => {
    const stack = [top];
    for (let node = stack.pop(); node; node = stack.pop()) {
      const b = node.bounds;
      if (b[0] > hi[0] || b[1] > hi[1] || b[2] > hi[2] || b[3] < lo[0] || b[4] < lo[1] || b[5] < lo[2]) continue;
      if (node.left && node.right) stack.push(node.left, node.right);
      else for (let i = node.start; i < node.end; i++) visit(order[i]);
    }
  };
}

export interface Thin {
  /** Surface, mm², that has less than the minimum behind it. */
  readonly area: number;
  /** Thinnest wall found per face, mm. */
  readonly faces: ReadonlyMap<number, { thickness: number; position: Vec3 }>;
}

const MAX_SPLIT = 24; // samples along a triangle's longest edge, at most

/**
 * Walls thinner than `least`: from points spread over every triangle, look straight inwards for the far side.
 * Only a far side that faces away counts (within 45°), so an ordinary corner is not a thin wall but a knife edge is.
 * Shells that overlap are walked through as one body, except from a face buried inside another shell.
 */
export function thinWalls(m: Triangles, least: number, size: number): Thin {
  const near = boxTree(m);
  const faces = new Map<number, { thickness: number; position: Vec3 }>();
  const spacing = Math.max(least * 2, size / 100);
  const limit = least * (1 - 1e-6);
  const skin = least * 1e-4;
  let area = 0;
  for (let t = 0; t < m.primitive.length; t++) {
    const face = facing(m, t);
    if (!face) continue;
    const [a, b, c] = [cornerOf(m, t, 0), cornerOf(m, t, 1), cornerOf(m, t, 2)];
    const into: Vec3 = [-face.normal[0], -face.normal[1], -face.normal[2]];
    const longest = Math.max(Math.hypot(...sub(b, a)), Math.hypot(...sub(c, b)), Math.hypot(...sub(a, c)));
    const n = Math.min(MAX_SPLIT, Math.max(1, Math.ceil(longest / spacing)));
    // The middles of the n² equal triangles this one divides into.
    for (let i = 0; i < n; i++) for (let j = 0; j < 2 * (n - i) - 1; j++) {
      const odd = j % 2;
      const v = (i + (odd ? 2 : 1) / 3) / n;
      const w = ((j - odd) / 2 + (odd ? 2 : 1) / 3) / n;
      const from: Vec3 = [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * v + (c[k] - a[k]) * w) as Vec3;
      const thickness = through(m, near, t, from, into, skin, limit);
      if (thickness === null) continue;
      area += face.area / (n * n);
      const known = faces.get(m.primitive[t]);
      if (!known || thickness < known.thickness) faces.set(m.primitive[t], { thickness, position: from });
    }
  }
  return { area, faces };
}

function through(m: Triangles, near: ReturnType<typeof boxTree>, self: number, from: Vec3, into: Vec3, skin: number, limit: number): number | null {
  const to: Vec3 = [from[0] + into[0] * limit, from[1] + into[1] * limit, from[2] + into[2] * limit];
  const hits: { t: number; leaving: number }[] = [];
  near(
    [Math.min(from[0], to[0]), Math.min(from[1], to[1]), Math.min(from[2], to[2])],
    [Math.max(from[0], to[0]), Math.max(from[1], to[1]), Math.max(from[2], to[2])],
    (t) => {
      if (t === self) return;
      const a = cornerOf(m, t, 0);
      const e1 = sub(cornerOf(m, t, 1), a), e2 = sub(cornerOf(m, t, 2), a);
      const p = cross(into, e2);
      const det = dot(e1, p);
      const normal = cross(e1, e2);
      const leaving = dot(normal, into) / (Math.hypot(...normal) || 1);
      if (Math.abs(leaving) < 1e-9) return;
      const s = sub(from, a);
      const u = dot(s, p) / det;
      const q = cross(s, e1);
      const v = dot(into, q) / det;
      const at = dot(e2, q) / det;
      if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9 || at < skin || at > limit) return;
      // A hit on the edge two triangles share is one crossing.
      if (hits.some((h) => Math.abs(h.t - at) < skin && h.leaving > 0 === leaving > 0)) return;
      hits.push({ t: at, leaving });
    },
  );
  hits.sort((x, y) => x.t - y.t);
  let depth = 1;
  for (const hit of hits) {
    depth += hit.leaving > 0 ? -1 : 1;
    if (depth === 0) return hit.leaving > Math.SQRT1_2 ? hit.t : null;
  }
  return null;
}
