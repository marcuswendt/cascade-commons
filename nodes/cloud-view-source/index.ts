// cloud-view-source — one camera view for the cloud volume desk: its video, its gradient-domain video and the
// estimated camera (heading, pitch, hfov). Defaults come from the raytracer's clips/views.json (as-shot,
// orthogonal, top-down, oblique-left); any prop set here overrides them. Cameras are estimated, not measured.
// views.json pitch is positive down, the engine's is positive up, so this node flips it.
import { readBytes } from 'cascade/image';
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';


export const definition = {
  apiVersion: 1,
  label: 'Cloud View Source (video + camera)',
  description: 'Reads one camera view for the cloud volume desk: its video, its gradient-domain video and the estimated camera angles.',
  category: 'load',
  tags: ['camera', 'views', 'heading', 'fov', 'observatory'],
  icon: 'Video',
  runsOn: 'server',
  inputs: {},
  outputs: { view: { kind: 'data', type: 'object', description: 'The view: { id, label, file, gd, heading, pitch, hfov, horizon }, for Cloud Volume.' } },
  props: {
    view: { type: 'string', default: 'as-shot', label: 'View in views.json (as-shot, orthogonal, top-down, oblique-left)', description: 'Name of the view in views.json (as-shot, orthogonal, top-down, oblique-left).' },
    spec: { type: 'string', default: 'assets/cloud-desk/views.json', label: 'views.json', description: 'Path of the views.json that lists the views; relative video paths resolve against its folder.' },
    file: { type: 'string', default: '', label: 'Video path (blank = from views.json)', description: 'Video path overriding the view; blank takes it from views.json.' },
    gd: { type: 'string', default: '', label: 'Gradient-domain video path (blank = from views.json)', description: 'Gradient-domain video path overriding the view; blank takes it from views.json.' },
    heading: { type: 'float', default: -1000, label: 'Heading, deg from north (-1000 = from views.json)', description: 'Camera heading in degrees from north; -1000 takes it from views.json.' },
    pitch: { type: 'float', default: -1000, label: 'Pitch, deg, positive down (-1000 = from views.json)', description: 'Camera pitch in degrees, positive down; -1000 takes it from views.json.' },
    hfov: { type: 'float', default: -1000, label: 'Horizontal field of view, deg (-1000 = from views.json)', description: 'Horizontal field of view in degrees; -1000 takes it from views.json.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const j = JSON.parse(new TextDecoder().decode(await readBytes(context, P.spec)));
  const s = (j.views as any[]).find((v) => v.name === P.view);
  if (!s) throw new Error(`cloud-view-source: no view "${P.view}" in ${P.spec} (has ${(j.views as any[]).map((v) => v.name).join(', ')})`);
  const dir = P.spec.replace(/\/[^/]*$/, '');
  const abs = (f: string) => (f.startsWith('/') ? f : `${dir}/${f}`);
  const pick = (v: number, d: number) => (v <= -999 ? d : v);
  const file = abs(P.file || s.file);
  // as-shot has no GD of its own: the long GD clip has the same duration; otherwise the video is its own GD
  const gdName = P.gd || s.gd || (s.name === 'as-shot' ? 'gd-long.mp4' : '');
  const pitch = -pick(P.pitch, s.pitch || 0);
  context.outputs.view.set({
    id: s.name, label: s.name, file, gd: gdName ? abs(gdName) : file,
    heading: pick(P.heading, s.heading), pitch, hfov: pick(P.hfov, s.hfov), horizon: pitch <= -45 ? -0.2 : 0.57,
  });
}
