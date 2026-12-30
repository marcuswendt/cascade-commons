// print-export: a closed solid to a 3D print file, 3MF by default or binary STL. 1 unit = 1 mm. Cascade's Y-up is turned
// to the printer's Z-up (x, -z, y) and the model rests on the bed with its lowest corner at 0,0,0; slicers centre it.
// 3MF is the better file: it states millimetres and keeps shared points. An open or inside-out model is refused with
// what is wrong and where. An existing file is replaced.
import type { Geometry, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { requireSolid, type SolidKernel } from 'cascade/runtime';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { abs } from '../../lib/plotter-kit';
import { binaryStl, threeMf, toPrinter } from '../../lib/print-files';
import { trianglesOf } from '../../lib/print-mesh';

export const definition = {
  apiVersion: 1,
  label: 'Print Export (3MF, STL)',
  description: 'Writes a closed solid as a 3MF or STL print file in millimetres, turned Z-up and resting on the bed.',
  category: 'export',
  tags: ['3d', 'print', 'printing', '3mf', 'stl', 'mesh', 'solid', 'save', 'write'],
  icon: 'Download',
  runsOn: 'server',
  // `files` keeps the result out of the node cache: a cached cook would not write the file.
  capabilities: ['assets', 'files'],
  inputs: {
    geometry: { kind: 'data', type: 'geometry', description: 'The model: closed polygon faces wound outwards, Y-up, 1 unit = 1 mm.' },
  },
  outputs: {
    file: { kind: 'data', type: 'string', description: 'Absolute path of the written file, for Print Slice.' },
    info: { kind: 'data', type: 'object', description: 'What was written: file, format, size in mm on the printer\'s axes, volume, parts, triangles and bytes.' },
  },
  props: {
    out: { type: 'string', default: 'renders/print/model.3mf', label: 'Output file', description: 'Output file path, absolute or relative to the project; the extension follows the format and an existing file is replaced.' },
    format: {
      type: 'string', default: '3mf', label: 'Format', control: 'select',
      options: [{ value: '3mf', label: '3MF (keeps units and shared points)' }, { value: 'stl', label: 'STL (binary)' }],
      description: 'File format: 3mf states millimetres and stays closed; stl is for tools that read nothing else.',
    },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const geometry = context.inputs.geometry as Geometry | undefined;
  if (!geometry) throw new Error('print-export: wire a model into geometry');
  if (P.format !== '3mf' && P.format !== 'stl') throw new Error(`print-export: format "${P.format}" is not 3mf or stl`);
  const solid = requireSolid(geometry, 'print-export: the model');
  const mesh = toPrinter(await trianglesOf(geometry, (context.capabilities.assets as { solids?: SolidKernel }).solids));

  const file = `${abs(P.out).replace(/\.(3mf|stl)$/i, '')}.${P.format}`;
  const bytes = P.format === 'stl' ? binaryStl(mesh) : threeMf(mesh, basename(file, '.3mf'));
  mkdirSync(dirname(file), { recursive: true });
  // Written beside and moved into place, so a slicer never opens half a file.
  writeFileSync(`${file}.part`, bytes);
  renameSync(`${file}.part`, file);

  const [width, depth, height] = mesh.size.map((v) => Number(v.toFixed(4)));
  context.outputs.file.set(file);
  context.outputs.info.set({
    file,
    format: P.format,
    size: { width, depth, height },
    volume: Number(solid.volume!.toFixed(3)),
    parts: solid.parts.filter((part) => !part.cavity).length,
    triangles: mesh.triangles.length / 3,
    vertices: mesh.vertices.length / 3,
    bytes: bytes.length,
  });
}
