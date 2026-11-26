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
  icon: 'Cloud',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {
    views: { kind: 'data', type: 'any' },
    view1: { kind: 'data', type: 'any' },
    view2: { kind: 'data', type: 'any' },
    view3: { kind: 'data', type: 'any' },
    view4: { kind: 'data', type: 'any' },
  },
  outputs: { image: { kind: 'data', type: 'image' } },
  props: {
    slug: { type: 'string', default: 'cloud-desk', label: 'Output name' },
    width: { type: 'int', default: 960, label: 'Width (px)' },
    height: { type: 'int', default: 540, label: 'Height (px)' },
    clip: { type: 'float', default: 4, label: 'Clip time (s, drive with an expression of F)' },
    warm: { type: 'int', default: 12, label: 'Pre-warm steps when the swarm starts or jumps' },
    fps: { type: 'float', default: 24, label: 'Step rate (frames per second)' },
    motion: { type: 'string', default: 'assets/cloud-desk/motion-spec.json', label: 'Motion spec (wind, sun)' },
    height_map: { type: 'string', default: 'assets/vikos-views/height.png', label: 'Baked heightfield (height.png)' },
    count: { type: 'float', default: 2, label: 'Particles per view (millions)' },
    // orientation
    yaw: { type: 'float', default: 0, label: 'Yaw (deg)' },
    pitch: { type: 'float', default: 0, label: 'Pitch (deg)' },
    roll: { type: 'float', default: 0, label: 'Roll (deg)' },
    // layers (multiply what the angle decides; 1 = as decided)
    wPhoto: { type: 'float', default: 1, label: 'Photo weight' },
    wSuper: { type: 'float', default: 1, label: 'Supernatural weight' },
    wGrain: { type: 'float', default: 1, label: 'Grain / dust weight' },
    wRays: { type: 'float', default: 1, label: 'Rays weight' },
    layer: { type: 'float', default: -1, label: 'Force layer (-1 auto, 0 real, 1 supernatural, 2 dust, 3 dust + rays)' },
    // views
    // poses mode: each view's own layer flavour (0 real, 1 supernatural GD colour, 2 supernatural + dust); sent to the engine as view_<id>_layer
    viewLayer1: { type: 'float', default: 0, label: 'View 1 layer (as-shot)' },
    viewLayer2: { type: 'float', default: 1, label: 'View 2 layer (orthogonal)' },
    viewLayer3: { type: 'float', default: 0, label: 'View 3 layer (top-down)' },
    viewLayer4: { type: 'float', default: 1, label: 'View 4 layer (oblique-left)' },
    viewPow: { type: 'float', default: 6, label: 'View sharpness' },
    // look
    supernatural: { type: 'float', default: 0.6, label: 'Supernatural push (chroma)' },
    dust: { type: 'float', default: 1, label: 'Dust spread' },
    dustSize: { type: 'float', default: 1, label: 'Dust speck size' },
    rayGain: { type: 'float', default: 0.9, label: 'Ray strength' },
    rayLen: { type: 'float', default: 2.2, label: 'Ray length' },
    rayFrac: { type: 'float', default: 0.14, label: 'Ray amount' },
    focus: { type: 'float', default: 0.5, label: 'Focus' },
    focusSweep: { type: 'float', default: 0.2, label: 'Focus sweep' },
    lens: { type: 'float', default: 0.3, label: 'Aperture (lens blur)' },
    exposure: { type: 'float', default: 1, label: 'Exposure' },
    grainAmt: { type: 'float', default: 0.32, label: 'Grain' },
    // depth and haze
    depth: { type: 'float', default: 1, label: 'Depth spread' },
    fogTop: { type: 'float', default: 0.2, label: 'Fog top (height)' },
    fogThick: { type: 'float', default: 0.5, label: 'Fog depth' },
    haze: { type: 'float', default: 1, label: 'Haze (fade past the frame)' },
    overscan: { type: 'float', default: 1.7, label: 'Overscan' },
    // angle thresholds (degrees from the as-shot angle)
    tColour: { type: 'float', default: 16, label: 'Supernatural from (deg)' },
    tSpread: { type: 'float', default: 50, label: 'Dust from (deg)' },
    tRays: { type: 'float', default: 62, label: 'Rays from (deg)' },
    tWidth: { type: 'float', default: 14, label: 'Dissolve width (deg)' },
    poseFrom: { type: 'float', default: 0, label: 'Pose From' },
    poseTo: { type: 'float', default: 1, label: 'Pose To' },
    poseAmt: { type: 'float', default: 0, label: 'Pose Amt' },
    poseWindow: { type: 'float', default: 0.5, label: 'Pose Window' },
    flight: { type: 'float', default: 0.14, label: 'Flight' },
    curl: { type: 'float', default: 0.05, label: 'Curl' },
    flightDrift: { type: 'float', default: 0.14, label: 'Flight Drift' },
    flightDust: { type: 'float', default: 1, label: 'Flight Dust' },
    flightChroma: { type: 'float', default: 1.1, label: 'Flight Chroma' },
    flightLens: { type: 'float', default: 1.2, label: 'Flight Lens' },
    flightHue: { type: 'float', default: 1, label: 'Flight Hue' },
    detailSuper: { type: 'float', default: 0.5, label: 'Detail Super' },
    shadowLift: { type: 'float', default: 1, label: 'Shadow Lift' },
    detailGD: { type: 'float', default: 0, label: 'Detail G D' },
    parallax: { type: 'float', default: 12, label: 'Parallax' },
    decay: { type: 'float', default: 0.45, label: 'Decay' },
    flowGain: { type: 'float', default: 1.5, label: 'Flow Gain' },
    driftGain: { type: 'float', default: 1.6, label: 'Drift Gain' },
    lensReal: { type: 'float', default: 0.8, label: 'Lens Real' },
    painterly: { type: 'float', default: 0.05, label: 'Painterly' },
    detail: { type: 'float', default: 1.1, label: 'Detail' },
    fill: { type: 'float', default: 0.7, label: 'Fill' },
    match: { type: 'float', default: 0.9, label: 'Match' },
    lowMatch: { type: 'float', default: 0.85, label: 'Low Match' },
    hueMatch: { type: 'float', default: 1, label: 'Hue Match' },
    volume: { type: 'float', default: 0.3, label: 'Volume' },
    terrain: { type: 'float', default: 0.55, label: 'Terrain' },
    outDensity: { type: 'float', default: 1, label: 'Out Density' },
    fadeIn: { type: 'float', default: 0.7, label: 'Fade In' },
    fadeOut: { type: 'float', default: 2.2, label: 'Fade Out' },
    hazeWarm: { type: 'float', default: 0.6, label: 'Haze Warm' },
    dofDepth: { type: 'float', default: 0.3, label: 'Dof Depth' },
    gdSmooth: { type: 'float', default: 1.4, label: 'Gd Smooth' },
    satLimit: { type: 'float', default: 0.2, label: 'Sat Limit' },
    sway: { type: 'float', default: 1, label: 'Sway' },
    boxAspect: { type: 'float', default: 1.78, label: 'Box Aspect' },
    boxDepth: { type: 'float', default: 1.4, label: 'Box Depth' },
    faceFill: { type: 'float', default: 1.14, label: 'Face Fill' },
    faceFillFar: { type: 'float', default: 0.95, label: 'Face Fill Far' },
    feather: { type: 'float', default: 0.3, label: 'Feather' },
    bgL: { type: 'float', default: 0.075, label: 'Bg L' },
    rayWidth: { type: 'float', default: 0.012, label: 'Ray Width' },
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

