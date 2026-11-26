// ntl-tunnel-finish-v2 — puts the v2 tunnel together (P371, 16 Nov 2026), back to front:
// the street black; the rail bridges and street furniture (solid shapes over, light lines added);
// the arches, the signs and the details added as light, so overlapping glows build up; the wet-road
// reflection and a two-scale bloom from all of it; the huge cropped letters laid over as solid
// colour; then the climax: full-frame colour floods strobing from the score, some steps with the
// street inverted on the colour (difference), and back to dark.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { readImage, surface, writeImage } from 'cascade/image';
import { refPath } from '../../lib/plotter-pure';
import { parseList, type Score } from '../../lib/ntl-tunnel-v2';

export const definition = {
  apiVersion: 1,
  label: 'NTL Tunnel Finish v2',
  description: 'Composites the v2 tunnel layers (bridges, furniture, arches, signs, details, huge letters) into one frame, with reflection, bloom and the score-driven colour floods.',
  category: 'project',
  tags: ['ntl', 'tunnel', 'composite', 'flood'],
  icon: 'Aperture',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {
    bridge: { kind: 'data', type: 'image', description: 'Rail bridge layer, laid over as solid shapes.' },
    furniture: { kind: 'data', type: 'image', description: 'Street furniture layer, laid over as solid shapes.' },
    arches: { kind: 'data', type: 'image', description: 'Arch gate layer, added as light.' },
    signs: { kind: 'data', type: 'image', description: 'Sign layer, added as light; required.' },
    details: { kind: 'data', type: 'image', description: 'Street details layer, added as light.' },
    huge: { kind: 'data', type: 'image', description: 'Huge cropped letters layer, laid over as solid colour.' },
    ride: { kind: 'data', type: 'object', description: 'The NTL Ride Score for this frame: size, flood level, flood step and phase.' },
  },
  outputs: { image: { kind: 'data', type: 'image', description: 'The finished v2 tunnel frame.' } },
  props: {
    street: { type: 'string', default: '#020307', label: 'Street black', description: 'Background colour of the street (hex) under all the light.' },
    horizon: { type: 'float', default: 0.56, label: 'Horizon (x height), the reflection line', description: 'Line the wet-road reflection mirrors about, as a fraction of the frame height from the top.' },
    reflection: { type: 'float', default: 0.2, label: 'Wet road reflection', description: 'Opacity of the mirrored light below the horizon (0 = off).' },
    bloom: { type: 'float', default: 0.5, label: 'Wide bloom', description: 'Strength of the wide (1/10 scale) glow added over the frame (0 = off).' },
    halo: { type: 'float', default: 0.4, label: 'Tight halo', description: 'Strength of the tight (1/3 scale) glow around hot cores (0 = off).' },
    vignette: { type: 'float', default: 0.3, label: 'Vignette', description: 'Darkness of the edge vignette, 0 to 1 (0 = off).' },
    floods: { type: 'string', default: '#b9a4ff, #ff6fd8, #ff1fc4, #ff2a2a, #ffb08a, #ffffff, #3b52ff', label: 'Flood colours in turn (lavender, pink, magenta, red, peach, white, blue)', description: 'Comma-separated hex colours the full-frame flood cycles through, one per flood step.' },
    floodLight: { type: 'float', default: 0.45, label: 'Street light kept on top of a flood', description: 'Opacity of the street light added back over a non-inverted flood, 0 to 1.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const I = context.inputs;
  const ride = I.ride as Score;
  if (!ride?.W || !refPath(I.signs)) throw new Error('ntl-tunnel-finish-v2: wire the ride score and the sign layer');
  const W = ride.W, H = ride.H;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const load = async (r: unknown) => (refPath(r) ? readImage(context, refPath(r)) : null) as Promise<any>;
  // the street layer: solids over, light added
  const light = surface(W, H);
  const lg = light.context;
  lg.fillStyle = '#000';
  lg.fillRect(0, 0, W, H);
  for (const key of ['bridge', 'furniture'] as const) {
    const im = await load(I[key]);
    if (im) lg.drawImage(im, 0, 0, W, H);
  }
  lg.globalCompositeOperation = 'lighter';
  for (const key of ['arches', 'signs', 'details'] as const) {
    const im = await load(I[key]);
    if (im) lg.drawImage(im, 0, 0, W, H);
  }
  lg.globalCompositeOperation = 'source-over';
  const huge = await load(I.huge);
  if (huge) lg.drawImage(huge, 0, 0, W, H);

  const out = surface(W, H);
  const g = out.context;
  g.fillStyle = P.street;
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  g.drawImage(light.canvas, 0, 0);
  reflect(g, light.canvas, W, H, P.horizon, P.reflection);
  for (const [div, amt] of [[3, P.halo], [10, P.bloom]] as Array<[number, number]>) {
    if (amt <= 0) continue;
    const a = surface(Math.max(1, Math.round(W / div)), Math.max(1, Math.round(H / div)));
    a.context.imageSmoothingQuality = 'high';
    a.context.drawImage(light.canvas, 0, 0, a.canvas.width, a.canvas.height);
    const b = surface(Math.max(1, a.canvas.width >> 1), Math.max(1, a.canvas.height >> 1));
    b.context.imageSmoothingQuality = 'high';
    b.context.drawImage(a.canvas, 0, 0, b.canvas.width, b.canvas.height);
    g.imageSmoothingQuality = 'high';
    g.globalAlpha = amt;
    g.drawImage(b.canvas, 0, 0, W, H);
    g.globalAlpha = 1;
  }
  g.globalCompositeOperation = 'source-over';
  if (P.vignette > 0) {
    const v = g.createRadialGradient(W / 2, H * 0.55, Math.min(W, H) * 0.35, W / 2, H * 0.55, Math.hypot(W, H) * 0.6);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, `rgba(0,0,0,${P.vignette})`);
    g.fillStyle = v;
    g.fillRect(0, 0, W, H);
  }
  // the flood: one colour fills the frame; the street stays on top as light, or cuts through inverted
  if (ride.flood > 0) {
    const cols = parseList(P.floods);
    const c = cols[((ride.floodStep % cols.length) + cols.length) % cols.length];
    g.globalAlpha = ride.flood;
    g.fillStyle = c;
    g.fillRect(0, 0, W, H);
    g.globalAlpha = 1;
    if (ride.phase === 'flood') {
      g.globalCompositeOperation = ride.floodInvert ? 'difference' : 'lighter';
      g.globalAlpha = ride.floodInvert ? 1 : P.floodLight;
      g.drawImage(light.canvas, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
  } else if (ride.phase === 'flood') {
    // a black step in the strobe: only the street light, harder
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    g.drawImage(light.canvas, 0, 0);
    g.globalCompositeOperation = 'source-over';
  }
  context.outputs.image.set(await writeImage(context, out.canvas, `${context.nodeId}.png`));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function reflect(g: any, src: any, W: number, H: number, horizon: number, amount: number) {
  if (amount <= 0) return;
  const cy = horizon * H;
  const small = surface(Math.max(1, W >> 2), Math.max(1, H >> 2));
  small.context.drawImage(src, 0, 0, small.canvas.width, small.canvas.height);
  const refl = surface(W, H);
  const rg = refl.context;
  rg.save();
  rg.translate(0, cy);
  rg.scale(1, -0.55);
  rg.translate(0, -cy);
  rg.drawImage(small.canvas, 0, 0, W, H);
  rg.restore();
  rg.globalCompositeOperation = 'destination-in';
  const fade = rg.createLinearGradient(0, cy, 0, Math.min(H, cy + 0.55 * cy));
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(0.06, 'rgba(0,0,0,1)');
  fade.addColorStop(0.5, 'rgba(0,0,0,0.45)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  rg.fillStyle = fade;
  rg.fillRect(0, 0, W, H);
  g.globalAlpha = amount;
  g.drawImage(refl.canvas, 0, 0);
  g.globalAlpha = 1;
}
