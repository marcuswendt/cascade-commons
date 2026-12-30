// print-check: is this model fit to 3D print? Closed, size against the bed, thin walls, overhangs, separate parts.
// 1 unit = 1 mm, Y-up: the model's x and z lie on the bed and y is its height. It reports and marks, and repairs nothing.
// Open or inside-out meshes and models too big for the bed are errors (`ok` is false); the rest are warnings.
// The algorithms are in lib/print-mesh.ts; after changing it, touch this file so cached results are not reused.
import { createGeometry, type Geometry, type NodeDefinition, type NodeExecutionContext } from 'cascade/contracts';
import { analyseMesh, type SolidKernel } from 'cascade/runtime';
import { cornerOf, facing, thinWalls, trianglesOf, type Vec3 } from '../../lib/print-mesh';

export const definition = {
  apiVersion: 1,
  label: 'Print Check (3D)',
  description: 'Checks a solid model for 3D printing: closed, fits the bed, thin walls, overhangs and separate parts.',
  category: 'analysis',
  tags: ['3d', 'print', 'printing', 'mesh', 'solid', 'overhang', 'wall', 'bed', 'manifold'],
  icon: 'ClipboardCheck',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {
    geometry: { kind: 'data', type: 'geometry', description: 'The model: closed polygon faces, Y-up, 1 unit = 1 mm.' },
  },
  outputs: {
    geometry: { kind: 'data', type: 'geometry', description: 'The same model with face groups thin and overhang, coloured when Mark is on.' },
    ok: { kind: 'data', type: 'bool', description: 'True when the model is a closed solid that fits the bed; warnings do not change it.' },
    report: { kind: 'data', type: 'object', description: 'Errors and warnings in words, then size, volume, parts, thin walls and overhangs in mm, mm² and mm³.' },
  },
  props: {
    bed: { type: 'vec3', default: [250, 210, 220], label: 'Bed (width, depth, height, mm)', description: 'Largest printable size in mm: bed width, bed depth, then height.' },
    minWall: { type: 'float', default: 0.8, min: 0, label: 'Thinnest wall (mm)', description: 'Walls thinner than this are reported; two lines of a 0.4 mm nozzle is about 0.8. 0 skips the check.' },
    maxOverhang: { type: 'float', default: 45, min: 0, max: 90, label: 'Steepest overhang (degrees)', description: 'How far a face may lean out from vertical before it is reported: 0 is a wall, 90 a flat ceiling.' },
    parts: { type: 'int', default: 1, min: 1, label: 'Expected parts', description: 'How many separate parts the model should have; any other number is a warning.' },
    mark: { type: 'bool', default: true, label: 'Colour the problem faces', description: 'Colour faces by result: thin walls red, overhangs orange, the rest grey. Off keeps the model\'s own colours.' },
    stop: { type: 'bool', default: false, label: 'Stop on errors', description: 'Stop the run when the model is open or does not fit, instead of only reporting it.' },
  },
} as const satisfies NodeDefinition;

function mm(v: number) { return Number(v.toFixed(3)); }
function place(p: readonly number[]) { return p.map(mm); }

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const PLACES = 8;
  const RESTS = 0.05; // mm above the lowest point that still counts as lying on the bed
  const GREY = [0.72, 0.72, 0.72, 1], ORANGE = [0.96, 0.6, 0.15, 1], RED = [0.86, 0.15, 0.15, 1];
  const geometry = context.inputs.geometry as Geometry | undefined;
  if (!geometry) throw new Error('print-check: wire a model into geometry');
  const mesh = analyseMesh(geometry);
  const errors = mesh.problems.map((p) => p.message);
  const warnings: string[] = [];

  const bounds = mesh.bounds ?? { min: [0, 0, 0], max: [0, 0, 0] };
  const [x, y, z] = [0, 1, 2].map((k) => bounds.max[k] - bounds.min[k]);
  const [width, depth, height] = P.bed as Vec3;
  const fits = (w: number, d: number) => w <= width + 1e-6 && d <= depth + 1e-6 && y <= height + 1e-6;
  const fit = fits(x, z) ? 'yes' : fits(z, x) ? 'turned' : 'no';
  const measured = `${mm(x)} × ${mm(z)} × ${mm(y)} mm (width, depth, height)`;
  if (fit === 'no') errors.push(`The model is ${measured} and does not fit ${width} × ${depth} × ${height} mm.`);
  if (fit === 'turned') warnings.push(`The model is ${measured} and only fits the bed turned by 90°.`);

  const outer = mesh.parts.filter((part) => !part.cavity).length;
  const cavities = mesh.parts.length - outer;
  if (outer !== P.parts) warnings.push(`${outer} separate parts, expected ${P.parts}.`);
  if (cavities) warnings.push(`${cavities} closed hollow${cavities > 1 ? 's' : ''} inside: support or resin in there cannot come out.`);

  // Without a closed solid there is no inside to measure through and no sure outside.
  const thinFaces = new Uint8Array(geometry.primitiveCount);
  const overFaces = new Uint8Array(geometry.primitiveCount);
  let thin: { area: number; thinnest: number | null; places: { thickness: number; position: number[] }[] } | null = null;
  let overhangs: { area: number; steepest: number | null; places: { angle: number; position: number[] }[] } | null = null;
  if (mesh.solid) {
    const triangles = await trianglesOf(geometry, (context.capabilities.assets as { solids?: SolidKernel }).solids);

    if (P.minWall > 0) {
      const found = thinWalls(triangles, P.minWall, Math.hypot(x, y, z));
      const list = [...found.faces].sort(([, a], [, b]) => a.thickness - b.thickness);
      for (const [face] of list) thinFaces[face] = 1;
      thin = {
        area: mm(found.area),
        thinnest: list.length ? mm(list[0][1].thickness) : null,
        places: list.slice(0, PLACES).map(([, w]) => ({ thickness: mm(w.thickness), position: place(w.position) })),
      };
      if (list.length) warnings.push(`Walls under ${P.minWall} mm: thinnest ${thin.thinnest} mm, over ${thin.area} mm² of surface, near (${thin.places[0].position.join(', ')}).`);
    }

    let area = 0;
    const steep = new Map<number, { angle: number; position: number[] }>();
    for (let t = 0; t < triangles.primitive.length; t++) {
      const face = facing(triangles, t);
      if (!face) continue;
      const angle = (Math.asin(Math.min(1, Math.max(-1, -face.normal[1]))) * 180) / Math.PI;
      const corners = [0, 1, 2].map((i) => cornerOf(triangles, t, i));
      if (angle <= P.maxOverhang + 0.01 || corners.every((c) => c[1] <= bounds.min[1] + RESTS)) continue;
      area += face.area;
      const f = triangles.primitive[t];
      overFaces[f] = 1;
      if (!steep.has(f)) steep.set(f, { angle: mm(angle), position: place([0, 1, 2].map((k) => (corners[0][k] + corners[1][k] + corners[2][k]) / 3)) });
    }
    const list = [...steep.values()].sort((a, b) => b.angle - a.angle);
    overhangs = { area: mm(area), steepest: list[0]?.angle ?? null, places: list.slice(0, PLACES) };
    if (list.length) warnings.push(`Overhangs past ${P.maxOverhang}°: ${overhangs.area} mm², steepest ${overhangs.steepest}°, near (${list[0].position.join(', ')}). They need support, or a bridge where both ends rest on something.`);
  }

  if (P.stop && errors.length) throw new Error(`print-check: ${errors.join(' ')}`);

  let primitive = geometry.primitive;
  if (P.mark) {
    const data = new Float32Array(geometry.primitiveCount * 4);
    for (let f = 0; f < geometry.primitiveCount; f++) data.set(thinFaces[f] ? RED : overFaces[f] ? ORANGE : GREY, f * 4);
    primitive = { ...primitive, Cd: { storage: 'f32', size: 4, data } };
  }
  context.outputs.geometry.set(createGeometry({
    ...geometry,
    ...(P.mark ? { point: without(geometry.point), vertex: without(geometry.vertex) } : {}),
    primitive,
    primitiveGroups: { ...geometry.primitiveGroups, thin: thinFaces, overhang: overFaces },
  }));
  context.outputs.ok.set(errors.length === 0);
  context.outputs.report.set({
    ok: errors.length === 0,
    errors,
    warnings,
    closed: mesh.closed,
    solid: mesh.solid,
    fits: fit,
    size: { width: mm(x), depth: mm(z), height: mm(y) },
    volume: mesh.volume === null ? null : mm(mesh.volume),
    parts: outer,
    cavities,
    thin,
    overhangs,
  });
}

/** Point and corner colours would win over the marks. */
function without({ Cd: _, ...rest }: Geometry['point']) { return rest; }
