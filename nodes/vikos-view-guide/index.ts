// vikos-view-guide — render the baked Vikos heightfield from one camera as a geometry guide: ridges and valley in the right
// places, fog at the boundary-layer height as a flat soft layer, the photo's dawn sky, the sun from the motion spec.
// `views` is views.json (vikos-views-spec); `view` names one camera in it. Also writes a sky/fog/terrain mask png.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Vikos View Guide (heightfield render)',
  icon: 'Mountain',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'any' } },
  props: {
    views: { type: 'string', default: '', label: 'views.json' },
    view: { type: 'string', default: 'orthogonal', label: 'Camera name in views.json' },
    height: { type: 'string', default: 'assets/vikos-views/height.png', label: 'Height plate (vikos-bake)' },
    albedo: { type: 'string', default: 'assets/vikos-views/albedo.png', label: 'Albedo plate (vikos-bake)' },
    out: { type: 'string', default: '', label: 'Output guide png' },
    maskOut: { type: 'string', default: '', label: 'Output mask png (R sky, G fog, B terrain above fog)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!P.views || !P.out) return;
  context.outputs.info.set(
    await runStage('vikos_view_guide', { views: P.views, view: P.view, height: P.height, albedo: P.albedo, out: P.out, mask_out: P.maskOut }),
  );
}
