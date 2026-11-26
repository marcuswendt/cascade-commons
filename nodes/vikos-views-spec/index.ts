// vikos-views-spec — the other cameras (all estimated) and the world wind turned into each camera's screen vector, as views.json.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Vikos Views Spec (cameras + screen wind)',
  icon: 'Compass',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'any' } },
  props: {
    out: { type: 'string', default: '', label: 'Output views.json' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  if (!context.props.out) return;
  context.outputs.info.set(await runStage('vikos_views_spec', { out: context.props.out }));
}
