// year-stream-frame — one frame of the year as a stream of light. A near ribbon carries each moment's own fall of light
// (its graded colour profile, brightest at the core), blended into its neighbours with chroma carried through the blend
// so mixed hues stay colour, never mud; behind it the same stream seen deeper, slower and softer shows each moment's deep
// coloured base, so space is felt through parallax alone. Each moment leans at its own slant, sits higher when the sun
// was high and runs wider when it was looked at longer. Gamut-mapped by chroma at fixed lightness and hue. No overlay
// texture. Launch film scene 2.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Year Stream Frame',
  description: 'Renders one frame of the year stream: a near ribbon of per-moment colour profiles over a slower, softer far field, each moment at its own slant.',
  category: 'generate',
  tags: ['stream', 'light', 'colour field', 'parallax', 'photons', 'grain', 'observatory', 'launch film'],
  icon: 'Waves',
  runsOn: 'server',
  inputs: {
    json: { kind: 'data', type: 'string', description: 'Graded moments json.' },
    pace: { kind: 'data', type: 'string', description: 'Pace json from Year Pace.' },
  },
  outputs: { image: { kind: 'data', type: 'image', description: 'The frame (sRGB png).' } },
  props: {
    frame: { type: 'int', default: 1, label: 'Frame', description: 'Frame number (1-based); drive with $F.' },
    width: { type: 'int', default: 1920, label: 'Width', description: 'Output width in px.' },
    height: { type: 'int', default: 1080, label: 'Height', description: 'Output height in px.' },
    workWidth: { type: 'int', default: 480, label: 'Field resolution (px wide)', description: 'Width the colour field is computed at before it is diffused and scaled up.' },
    soft: { type: 'float', default: 0.7, label: 'Blend between moments', description: 'Gaussian sigma as a share of a moment\'s width: higher melts neighbours together.' },
    shear: { type: 'float', default: 1.0, label: 'Slant scale', description: 'Scales each moment\'s own slant (from the graded json): how far the stream runs ahead at the top of the frame.' },
    farSoft: { type: 'float', default: 2.2, label: 'Far field blend', description: 'The same for the far field.' },
    parallax: { type: 'float', default: 0.55, label: 'Far field speed', description: 'Speed of the far field as a share of the near stream.' },
    farRise: { type: 'float', default: 0.35, label: 'Far field rise', description: 'How far up its fall of light the far field reaches at mid height (0 = only the deep base).' },
    farLight: { type: 'float', default: 0.88, label: 'Far field lightness', description: 'Lightness scale of the far field (the deep base).' },
    ribbon: { type: 'float', default: 0.3, label: 'Ribbon half height', description: 'Half height of the near ribbon, share of the frame height; scaled 0.7..1.3 by each moment\'s weight.' },
    liftScale: { type: 'float', default: 0.09, label: 'Sun lift', description: 'How far the ribbon core rises for moments with the sun high (share of frame height).' },
    feather: { type: 'float', default: 0.55, label: 'Ribbon feather', description: 'Softness of the ribbon edge.' },
    diffuse: { type: 'float', default: 3.5, label: 'Vertical diffusion (field px)', description: 'Gaussian softening across the stream, in field pixels, so the bands melt.' },
    glow: { type: 'float', default: 0.08, label: 'Core glow (OKLab L)', description: 'Lightness added along the ribbon core.' },
    seed: { type: 'int', default: 7, label: 'Seed', description: 'Seed for the slow warps.' },
    out: { type: 'string', default: '', label: 'Output png', description: 'Empty = renders/launch-scene2/_work/stream.<frame>.png.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const json = context.inputs.json as string | undefined, pace = context.inputs.pace as string | undefined;
  if (!json || !pace) return;
  const r = (await runStage('year_stream_frame', { ...P, json, pace })) as { image: unknown };
  context.outputs.image.set(r.image as never);
}
