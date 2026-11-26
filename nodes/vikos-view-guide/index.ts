// vikos-view-guide — render the baked Vikos heightfield from one camera as a geometry guide: ridges and valley in the right
// places, fog at the boundary-layer height as a flat soft layer, the photo's dawn sky, the sun from the motion spec.
// `views` is views.json (vikos-views-spec); `view` names one camera in it. Also writes a sky/fog/terrain mask png.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Vikos View Guide (heightfield render)',
  description: 'Renders the baked Vikos heightfield from one named camera as a geometry guide PNG with fog layer, dawn sky and sun, plus a sky/fog/terrain mask PNG.',
  category: 'project',
  tags: ['vikos', 'heightfield', 'render', 'guide'],
  icon: 'Mountain',
  runsOn: 'server',
  inputs: {},
  outputs: { info: { kind: 'data', type: 'object', description: 'Result from the render stage: the files written and the camera used.' } },
  props: {
    views: { type: 'string', default: '', label: 'views.json', description: 'Path to views.json from Vikos Views Spec; empty does nothing.' },
    view: { type: 'string', default: 'orthogonal', label: 'Camera name in views.json', description: 'Name of the camera in views.json to render from.' },
    height: { type: 'string', default: 'assets/vikos-views/height.png', label: 'Height plate (vikos-bake)', description: 'Path to the height plate written by Vikos Bake.' },
    albedo: { type: 'string', default: 'assets/vikos-views/albedo.png', label: 'Albedo plate (vikos-bake)', description: 'Path to the albedo plate written by Vikos Bake.' },
    out: { type: 'string', default: '', label: 'Output guide png', description: 'Path of the guide PNG to write; empty does nothing.' },
    maskOut: { type: 'string', default: '', label: 'Output mask png (R sky, G fog, B terrain above fog)', description: 'Path of the mask PNG (R sky, G fog, B terrain above fog); empty skips it.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!P.views || !P.out) return;
  context.outputs.info.set(
    await runStage('vikos_view_guide', { views: P.views, view: P.view, height: P.height, albedo: P.albedo, out: P.out, mask_out: P.maskOut }),
  );
}
