// cloud-volume-gpu — the Observatory cloud volume as a live mixing desk (Marcus, 25 Nov 2026: "a system in
// Cascade where we are able to mix and remix these layers interactively"). A WebGL2 particle volume: a cube of
// landscape made of particles, one video per view (with its gradient-domain video), turned by yaw/pitch/roll
// and mixed from four layers: photo, supernatural, grain (dust), rays. Every prop below is a parameter of the
// shared engine (engine.js is word for word the raytracer's src/engine.js; the editor artifact editor.html
// shares it too), so publishing a prop gives Studio a slider and keyframing it animates the same mix.
//
// Runs where WebGL2 and a <video> element exist (Studio, the editor). Headless `cascade run` has no WebGL2, so
// the node then fails with a clear message. HEADLESS ROUTE: the same values render headless through the ray
// tracer's own Chrome renderer:
//   node nodes/cloud-volume-gpu/export-params.mjs vikos-desk.cascade desk > params.json   (props + keyframes)
//   node <raytracer>/tools/render.mjs stills|tour --params params.json --out <dir>
// render.mjs drives the same engine.js in headless Chrome, so the frames come from the graph's values.
//
// Inputs: `views` (a list from core.Merge, or view1..view4 one by one): each is the object cloud-view-source
// makes: { id, label, file, gd, heading, pitch, hfov, horizon }. Output: image.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { readBytes, readImage, surface, writeImage } from 'cascade/image';
// @ts-ignore plain JS: the videos and the swarm that lives across cooks
import { cook, hasVideoHost } from './host.js';


export const definition = {
  apiVersion: 1,
  label: 'Cloud Volume (GPU mixing desk)',
  description: 'Renders the Observatory cloud volume, a particle landscape built from up to four camera videos, mixed live from photo, supernatural, dust and ray layers. Needs WebGL2 and video (Studio or the editor); headless runs fail.',
  category: 'generate',
  tags: ['webgl', 'particles', 'gpu', 'observatory', 'clouds', 'mixing'],
  icon: 'Cloud',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {
    views: { kind: 'data', type: 'array', description: 'A list of views from Cloud View Source (for example through a Merge); the first four are used.' },
    view1: { kind: 'data', type: 'object', description: 'First view from Cloud View Source.' },
    view2: { kind: 'data', type: 'object', description: 'Second view from Cloud View Source.' },
    view3: { kind: 'data', type: 'object', description: 'Third view from Cloud View Source.' },
    view4: { kind: 'data', type: 'object', description: 'Fourth view from Cloud View Source.' },
  },
  outputs: { image: { kind: 'data', type: 'image', description: 'The rendered frame.' } },
  props: {
    slug: { type: 'string', default: 'cloud-desk', label: 'Output name', description: 'Base name of the written frame file (<slug>.<frame>.png).' },
    width: { type: 'int', default: 960, label: 'Width (px)', description: 'Frame width in pixels (at least 64).' },
    height: { type: 'int', default: 540, label: 'Height (px)', description: 'Frame height in pixels (at least 64).' },
    clip: { type: 'float', default: 4, label: 'Clip time (s, drive with an expression of F)', description: 'Time in the clips in seconds; drive it with an expression of F to animate.' },
    warm: { type: 'int', default: 12, label: 'Pre-warm steps when the swarm starts or jumps', description: 'Simulation steps run before drawing when the swarm starts or the time jumps.' },
    fps: { type: 'float', default: 24, label: 'Step rate (frames per second)', description: 'Simulation step rate in frames per second.' },
    motion: { type: 'string', default: 'assets/cloud-desk/motion-spec.json', label: 'Motion spec (wind, sun)', description: 'Path of the motion spec JSON (wind and sun).' },
    height_map: { type: 'string', default: 'assets/vikos-views/height.png', label: 'Baked heightfield (height.png)', description: 'Path of the baked terrain heightfield PNG; missing means no terrain.' },
    count: { type: 'float', default: 2, label: 'Particles per view (millions)', description: 'Particles per view, in millions.' },
    // orientation
    yaw: { type: 'float', default: 0, label: 'Yaw (deg)', description: 'Volume yaw in degrees.' },
    pitch: { type: 'float', default: 0, label: 'Pitch (deg)', description: 'Volume pitch in degrees.' },
    roll: { type: 'float', default: 0, label: 'Roll (deg)', description: 'Volume roll in degrees.' },
    // layers (multiply what the angle decides; 1 = as decided)
    wPhoto: { type: 'float', default: 1, label: 'Photo weight', description: 'Multiplier on the photo layer the angle decides; 1 = as decided.' },
    wSuper: { type: 'float', default: 1, label: 'Supernatural weight', description: 'Multiplier on the supernatural (gradient-domain colour) layer; 1 = as decided.' },
    wGrain: { type: 'float', default: 1, label: 'Grain / dust weight', description: 'Multiplier on the grain / dust layer; 1 = as decided.' },
    wRays: { type: 'float', default: 1, label: 'Rays weight', description: 'Multiplier on the rays layer; 1 = as decided.' },
    layer: { type: 'float', default: -1, label: 'Force layer (-1 auto, 0 real, 1 supernatural, 2 dust, 3 dust + rays)', description: 'Forces one layer: -1 auto from the angle, 0 real, 1 supernatural, 2 dust, 3 dust and rays.' },
    // views
    // poses mode: each view's own layer flavour (0 real, 1 supernatural GD colour, 2 supernatural + dust); sent to the engine as view_<id>_layer
    viewLayer1: { type: 'float', default: 0, label: 'View 1 layer (as-shot)', description: 'Layer flavour of view 1 in poses mode: 0 real, 1 supernatural, 2 supernatural and dust.' },
    viewLayer2: { type: 'float', default: 1, label: 'View 2 layer (orthogonal)', description: 'Layer flavour of view 2 in poses mode: 0 real, 1 supernatural, 2 supernatural and dust.' },
    viewLayer3: { type: 'float', default: 0, label: 'View 3 layer (top-down)', description: 'Layer flavour of view 3 in poses mode: 0 real, 1 supernatural, 2 supernatural and dust.' },
    viewLayer4: { type: 'float', default: 1, label: 'View 4 layer (oblique-left)', description: 'Layer flavour of view 4 in poses mode: 0 real, 1 supernatural, 2 supernatural and dust.' },
    viewPow: { type: 'float', default: 6, label: 'View sharpness', description: 'Exponent on each view’s facing weight; higher makes the nearest view win more sharply.' },
    // look
    supernatural: { type: 'float', default: 0.6, label: 'Supernatural push (chroma)', description: 'Chroma push of the supernatural layer.' },
    dust: { type: 'float', default: 1, label: 'Dust spread', description: 'How far dust particles spread.' },
    dustSize: { type: 'float', default: 1, label: 'Dust speck size', description: 'Size multiplier of dust specks.' },
    rayGain: { type: 'float', default: 0.9, label: 'Ray strength', description: 'Brightness of the rays.' },
    rayLen: { type: 'float', default: 2.2, label: 'Ray length', description: 'Length of the rays.' },
    rayFrac: { type: 'float', default: 0.14, label: 'Ray amount', description: 'Share of particles drawn as rays (0-1).' },
    focus: { type: 'float', default: 0.5, label: 'Focus', description: 'Focus distance in volume depth (0 near, 1 far).' },
    focusSweep: { type: 'float', default: 0.2, label: 'Focus sweep', description: 'How far the focus drifts over time.' },
    lens: { type: 'float', default: 0.3, label: 'Aperture (lens blur)', description: 'Aperture: amount of lens blur away from focus.' },
    exposure: { type: 'float', default: 1, label: 'Exposure', description: 'Exposure multiplier; 1 = as rendered.' },
    grainAmt: { type: 'float', default: 0.32, label: 'Grain', description: 'Film grain amount over the frame.' },
    // depth and haze
    depth: { type: 'float', default: 1, label: 'Depth spread', description: 'Depth spread of the layers (0 = one sheet, 1 = as estimated, 2 = exaggerated).' },
    fogTop: { type: 'float', default: 0.2, label: 'Fog top (height)', description: 'Top height of the fog sea in world units (ridges reach 0.9).' },
    fogThick: { type: 'float', default: 0.5, label: 'Fog depth', description: 'How deep the fog reaches below its top (exponential scale).' },
    haze: { type: 'float', default: 1, label: 'Haze (fade past the frame)', description: 'Haze that fades particles past the frame edge.' },
    overscan: { type: 'float', default: 1.7, label: 'Overscan', description: 'How far past the frame the volume extends (1 = frame size).' },
    // angle thresholds (degrees from the as-shot angle)
    tColour: { type: 'float', default: 16, label: 'Supernatural from (deg)', description: 'Angle from the as-shot view, in degrees, where the supernatural layer starts.' },
    tSpread: { type: 'float', default: 50, label: 'Dust from (deg)', description: 'Angle from the as-shot view, in degrees, where dust starts.' },
    tRays: { type: 'float', default: 62, label: 'Rays from (deg)', description: 'Angle from the as-shot view, in degrees, where rays start.' },
    tWidth: { type: 'float', default: 14, label: 'Dissolve width (deg)', description: 'Width in degrees of the dissolve between layers.' },
    poseFrom: { type: 'float', default: 0, label: 'Pose From', description: 'Poses: index of the view the dissolve starts from.' },
    poseTo: { type: 'float', default: 1, label: 'Pose To', description: 'Poses: index of the view the dissolve goes to.' },
    poseAmt: { type: 'float', default: 0, label: 'Pose Amt', description: 'Poses: dissolve from one view to the other (0 = from, 1 = to).' },
    poseWindow: { type: 'float', default: 0.5, label: 'Pose Window', description: 'Poses: share of the dissolve each particle spends in flight (1 = all of it, 0.2 = a quick staggered hop).' },
    flight: { type: 'float', default: 0.14, label: 'Flight',description: 'Scattered state during a dissolve: random spread of the particles.' },
    curl: { type: 'float', default: 0.05, label: 'Curl', description: 'Scattered state: curl-noise drift of the particles.' },
    flightDrift: { type: 'float', default: 0.14, label: 'Flight Drift', description: 'Scattered state: drift along the sun direction (screen).' },
    flightDust: { type: 'float', default: 1, label: 'Flight Dust', description: 'Scattered state: dot size multiplier.' },
    flightChroma: { type: 'float', default: 1.1, label: 'Flight Chroma', description: 'Scattered state: chroma multiplier.' },
    flightLens: { type: 'float', default: 1.2, label: 'Flight Lens', description: 'Scattered state: lens blur (circle of confusion) multiplier.' },
    flightHue: { type: 'float', default: 1, label: 'Flight Hue', description: 'Scattered state: hue shift multiplier.' },
    detailSuper: { type: 'float', default: 0.5, label: 'Detail Super', description: 'Poses: how much less high-pass detail the supernatural picture takes (halo control).' },
    shadowLift: { type: 'float', default: 1, label: 'Shadow Lift', description: 'Poses: indigo lift of the shadows.' },
    detailGD: { type: 'float', default: 0, label: 'Detail G D', description: 'Poses: high-pass detail from the nearest view’s gradient-domain picture, fading through the dissolve.' },
    parallax: { type: 'float', default: 12, label: 'Parallax', description: 'Largest rotation in degrees away from a rest pose (small turns give depth parallax).' },
    decay: { type: 'float', default: 0.45, label: 'Decay', description: 'Accumulation decay per step (0-1); higher forgets earlier frames faster.' },
    flowGain: { type: 'float', default: 1.5, label: 'Flow Gain', description: 'Gain on the video motion flow that moves the particles.' },
    driftGain: { type: 'float', default: 1.6, label: 'Drift Gain', description: 'Gain on the wind drift from the motion spec.' },
    lensReal: { type: 'float', default: 0.8, label: 'Lens Real', description: 'Lens blur share in the real state (1 = full lens, rising to full as the dust spreads).' },
    painterly: { type: 'float', default: 0.05, label: 'Painterly', description: 'Painterly smear amount.' },
    detail: { type: 'float', default: 1.1, label: 'Detail', description: 'High-pass detail gain from the source picture.' },
    fill: { type: 'float', default: 0.7, label: 'Fill', description: 'How fully the accumulated particles fill the frame (lower = sparser).' },
    match: { type: 'float', default: 0.9, label: 'Match', description: 'How closely the real state follows the photograph’s statistics (0-1).' },
    lowMatch: { type: 'float', default: 0.85, label: 'Low Match', description: 'How closely the real state follows the photograph’s lightness (0-1).' },
    hueMatch: { type: 'float', default: 1, label: 'Hue Match', description: 'How closely the real state follows the photograph’s local hue (0-1).' },
    volume: { type: 'float', default: 0.3, label: 'Volume', description: 'Baseline particle density through the volume.' },
    terrain: { type: 'float', default: 0.55, label: 'Terrain', description: 'Weight of the ridge / terrain particles (soft, never solid).' },
    outDensity: { type: 'float', default: 1, label: 'Out Density', description: 'Density of the medium where it continues past the frame.' },
    fadeIn: { type: 'float', default: 0.7, label: 'Fade In', description: 'How fast the medium fades in past the frame edge.' },
    fadeOut: { type: 'float', default: 2.2, label: 'Fade Out', description: 'How far the medium fades out into the scene’s fog and sky past the frame.' },
    hazeWarm: { type: 'float', default: 0.6, label: 'Haze Warm', description: 'Warmth of the haze colour past the frame.' },
    dofDepth: { type: 'float', default: 0.3, label: 'Dof Depth', description: 'Depth compression used for focus.' },
    gdSmooth: { type: 'float', default: 1.4, label: 'Gd Smooth', description: 'Blur of the gradient-domain picture before the chroma push (mip level).' },
    satLimit: { type: 'float', default: 0.2, label: 'Sat Limit', description: 'Soft chroma ceiling.' },
    sway: { type: 'float', default: 1, label: 'Sway', description: 'Flat mode: parallax sway.' },
    boxAspect: { type: 'float', default: 1.78, label: 'Box Aspect', description: 'Cube mode: width / height of the landscape cube.' },
    boxDepth: { type: 'float', default: 1.4, label: 'Box Depth', description: 'Cube mode: depth of the landscape cube.' },
    faceFill: { type: 'float', default: 1.14, label: 'Face Fill', description: 'Cube mode: how far the picture fills the frame at its true angle.' },
    faceFillFar: { type: 'float', default: 0.95, label: 'Face Fill Far', description: 'Cube mode: how far the picture fills the frame once the cube has turned away.' },
    feather: { type: 'float', default: 0.3, label: 'Feather', description: 'Cube mode: feathered edge of each view.' },
    bgL: { type: 'float', default: 0.075, label: 'Bg L', description: 'Cube mode: background lightness (0-1).' },
    rayWidth: { type: 'float', default: 0.012, label: 'Ray Width', description: 'Width of a ray.' },
  },
} as const satisfies NodeDefinition;


export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props as Record<string, any>;
  const NOT_ENGINE = ['slug', 'width', 'height', 'clip', 'warm', 'fps', 'motion', 'height_map', 'viewLayer1', 'viewLayer2', 'viewLayer3', 'viewLayer4'];
  if (!hasVideoHost()) throw new Error('cloud-volume-gpu renders on the GPU with video (WebGL2 and <video>): open it in Studio or the editor artifact; headless cascade run has none. Render headless through the raytracer: node render.mjs stills|tour --params <file> (see the header of this node)');
  const given = context.inputs as Record<string, any>;
  const views: any[] = [];
  for (const k of ['views', 'view1', 'view2', 'view3', 'view4']) for (const v of [given[k]].flat()) if (v && v.file) views.push(v);
  if (!views.length) throw new Error('cloud-volume-gpu: connect at least one cloud-view-source');
  const used = views.slice(0, 4), W = Math.max(64, P.width), H = Math.max(64, P.height);
  const params: Record<string, number> = {};
  for (const k of Object.keys(P)) if (!NOT_ENGINE.includes(k)) params[k] = P[k];
  used.forEach((v, i) => { params['view_' + v.id + '_layer'] = P['viewLayer' + (i + 1)]; });
  const key = JSON.stringify([used.map((v) => [v.id, v.file, v.gd, v.heading, v.pitch, v.hfov, v.horizon]), W, H, P.motion, P.height_map]);
  const gpu = await cook({
    views: used, key, W, H, params, euler: [P.yaw, P.pitch, P.roll], clip: P.clip, fps: P.fps, warm: P.warm,
    // a fresh canvas with no 2D context: surface() takes the 2D context, which would make getContext('webgl2') return null
    makeCanvas: () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; },
    readBytes: (path: string) => readBytes(context, path),
    readMotion: async () => JSON.parse(new TextDecoder().decode(await readBytes(context, P.motion))),
    readHeight: async () => { try { return await readImage(context, P.height_map); } catch { return null; } },
  });
  const out = surface(W, H);
  out.context.drawImage(gpu, 0, 0, W, H);
  context.outputs.image.set(await writeImage(context, out.canvas, `${P.slug}.${String(Math.round(P.clip * P.fps)).padStart(4, '0')}.png`));
}

