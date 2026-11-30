// ntl-tunnel-finish — puts the tunnel's layers together: the sign layer and the bridge (clock) layer
// added as light on a near-black street, a faint wet-road reflection below the horizon, a two-scale
// bloom so the hot cores glow without lifting the dark, and a soft vignette.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { readImage, surface, writeImage } from 'cascade/image';
import { refPath } from '../../lib/plotter-pure';

export const definition = {
  apiVersion: 1,
  label: 'NTL Tunnel Finish',
  description: 'Composites the tunnel sign layer and bridge layer as light over a near-black street, with a wet-road reflection, bloom and a vignette.',
  category: 'project',
  tags: ['ntl', 'tunnel', 'composite', 'bloom'],
  icon: 'Aperture',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {
    signs: { kind: 'data', type: 'image', description: 'The sign layer (light on black); required, and sets the output size.' },
    gate: { kind: 'data', type: 'image', description: 'Optional bridge (clock) layer, added as light.' },
  },
  outputs: { image: { kind: 'data', type: 'image', description: 'The finished tunnel frame.' } },
  props: {
    street: { type: 'string', default: '#020307', label: 'Street black', description: 'Background colour of the street (hex) under all the light.' },
    horizon: { type: 'float', default: 0.58, label: 'Horizon (x height), the reflection line', description: 'Line the wet-road reflection mirrors about, as a fraction of the frame height from the top.' },
    reflection: { type: 'float', default: 0.16, label: 'Wet road reflection', description: 'Opacity of the mirrored light below the horizon (0 = off).' },
    bloom: { type: 'float', default: 0.55, label: 'Wide bloom', description: 'Strength of the wide (1/10 scale) glow added over the frame (0 = off).' },
    halo: { type: 'float', default: 0.35, label: 'Tight halo', description: 'Strength of the tight (1/3 scale) glow around hot cores (0 = off).' },
    vignette: { type: 'float', default: 0.45, label: 'Vignette', description: 'Darkness of the edge vignette, 0 to 1 (0 = off).' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const I = context.inputs;
  if (!I.signs || !refPath(I.signs)) throw new Error('ntl-tunnel-finish: wire the sign layer into signs');
  const signs = await readImage(context, I.signs);
  const W = signs.width, H = signs.height;
  // light: signs + gate, additive
  const light = surface(W, H);
  const lg = light.context;
  lg.drawImage(signs, 0, 0);
  if (refPath(I.gate)) {
    lg.globalCompositeOperation = 'lighter';
    lg.drawImage(await readImage(context, refPath(I.gate)), 0, 0, W, H);
    lg.globalCompositeOperation = 'source-over';
  }
  const out = surface(W, H);
  const g = out.context;
  g.fillStyle = P.street;
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  g.drawImage(light.canvas, 0, 0);
  // wet road: the light mirrored about the horizon, squashed, softened and fading toward the camera
  if (P.reflection > 0) {
    const cy = P.horizon * H;
    const small = surface(Math.max(1, W >> 2), Math.max(1, H >> 2));
    small.context.drawImage(light.canvas, 0, 0, small.canvas.width, small.canvas.height);
    const refl = surface(W, H);
    const rg = refl.context;
    rg.save();
    rg.translate(0, cy);
    rg.scale(1, -0.55);
    rg.translate(0, -cy);
    rg.imageSmoothingQuality = 'high';
    rg.drawImage(small.canvas, 0, 0, W, H);
    rg.restore();
    rg.globalCompositeOperation = 'destination-in';
    // the mirrored frame ends at cy + 0.55 cy; fade to nothing before that edge
    const fade = rg.createLinearGradient(0, cy, 0, Math.min(H, cy + 0.55 * cy));
    fade.addColorStop(0, 'rgba(0,0,0,0)');
    fade.addColorStop(0.06, 'rgba(0,0,0,1)');
    fade.addColorStop(0.5, 'rgba(0,0,0,0.45)');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    rg.fillStyle = fade;
    rg.fillRect(0, 0, W, H);
    g.globalAlpha = P.reflection;
    g.drawImage(refl.canvas, 0, 0);
    g.globalAlpha = 1;
  }
  // bloom at two scales: downsample and lay back up, additive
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
  context.outputs.image.set(await writeImage(context, out.canvas, `${context.nodeId}.png`));
}
