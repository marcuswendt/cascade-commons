// pebble-form — a seeded, shaded pebble silhouette on warm paper. Free and
// reproducible: the procedural form that nano-banana dresses with a material.
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Pebble Form',
  description: 'Draws a seeded, shaded pebble silhouette on warm paper, a free procedural form for an image model to dress.',
  category: 'generate',
  tags: ['stone', 'shape', 'superellipse', 'procedural'],
  icon: 'Circle',
  runsOn: 'server',
  inputs: {},
  outputs: {
    image: { kind: 'data', type: 'image', description: 'The pebble image.' },
  },
  props: {
    seed: { type: 'int', default: 1, label: 'Seed', description: 'Random seed for the outline.' },
    aspect: { type: 'float', default: 0.72, label: 'Height / width', description: 'Pebble height divided by width.' },
    squareness: { type: 'float', default: 0.4, label: 'Squareness (0 oval, 1 boxy)', description: 'Outline squareness, 0 oval to 1 boxy.' },
    rough: { type: 'float', default: 0.06, label: 'Outline roughness', description: 'Low-frequency roughness of the outline (0 = smooth).' },
    size: { type: 'int', default: 1024, label: 'Size (px)', description: 'Square image size in pixels.' },
    out: { type: 'string', default: '', label: 'Output file (default renders/pebbles/form-<seed>.png)', description: 'Output PNG path; empty writes renders/pebbles/form-<seed>.png.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const result = (await runStage('pebble_form', { ...context.props })) as { image: ImageRef };
  context.outputs.image.set(result.image);
}
