// vikos-views-spec — the other cameras (all estimated) and the world wind turned into each camera's screen vector, as views.json.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Vikos Views Spec (cameras + screen wind)',
  description: 'Writes views.json: the estimated Vikos cameras and the world wind turned into each camera\'s screen-space vector.',
  category: 'project',
  tags: ['vikos', 'camera', 'wind', 'views'],
  icon: 'Compass',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'object', description: 'Result from the spec stage: the file written and the cameras in it.' } },
  props: {
    out: { type: 'string', default: '', label: 'Output views.json', description: 'Path of the views.json file to write; empty does nothing.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  if (!context.props.out) return;
  context.outputs.info.set(await runStage('vikos_views_spec', { out: context.props.out }));
}
