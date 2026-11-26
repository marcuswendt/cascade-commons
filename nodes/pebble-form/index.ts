// pebble-form — a seeded, shaded pebble silhouette on warm paper. Free and
// reproducible: the procedural form that nano-banana dresses with a material.
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Pebble Form',
  icon: 'Circle',
  runsOn: 'server',
  inputs: {},
  outputs: {
    image: { kind: 'data', type: 'image' },
  },
  props: {
    seed: { type: 'int', default: 1, label: 'Seed' },
    aspect: { type: 'float', default: 0.72, label: 'Height / width' },
    squareness: { type: 'float', default: 0.4, label: 'Squareness (0 oval, 1 boxy)' },
    rough: { type: 'float', default: 0.06, label: 'Outline roughness' },
    size: { type: 'int', default: 1024, label: 'Size (px)' },
    out: { type: 'string', default: '', label: 'Output file (default renders/pebbles/form-<seed>.png)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const result = (await runStage('pebble_form', { ...context.props })) as { image: ImageRef };
  context.outputs.image.set(result.image);
}
