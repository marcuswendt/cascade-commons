// ntl-inflate-pt — Typography: Inflatables, path traced (P371, 16 Nov 2026). The same inflating letters as
// ntl-inflate (its scene(): the per-letter power-diagram field, the stretch, the walls), rendered as a lit
// studio product shot: multi-bounce global illumination on WebGPU (so it runs headless through Dawn),
// rectangular softboxes with next-event estimation, a GGX clear coat over the printed vinyl (or a foil
// coat), a physical set (an open box the letters press into, standing on a sweep with a cove), thin-lens
// depth of field and progressive samples (an optional guided a-trous denoise, off by default: at 1024+
// spp the raw image is cleaner). One frame per execution; the node writes its own PNG like ntl-inflate.
// Timing on the M-series GPU at 768x432: about 4.5 ms per sample per frame (1024 spp ~5 s, 4096 ~17 s),
// plus ~1 s for the letter field on the CPU.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { BufferUsage } from 'cascade/gpu';
import { existsSync, readFileSync } from 'node:fs';
import { abs, canvas, savePng } from '../../lib/plotter-kit';
import { scene } from '../../lib/inflate-scene';
import { atrousShader, finishShader, prepShader, traceShader } from './shader';

export const definition = {
  apiVersion: 1,
  label: 'NTL Inflate (path traced)',
  description: 'Renders the inflating sign or type as a path-traced studio product shot, one frame per run. Needs a WebGPU device; free.',
  category: 'project',
  tags: ['ntl', 'inflatable', 'typography', 'pathtrace'],
  icon: 'Type',
  runsOn: 'server',
  capabilities: ['gpu', 'assets'],
  inputs: {},
  outputs: { image: { kind: 'data', type: 'image', description: 'The rendered frame, also written as a PNG to out/slug.' } },
  props: {
    src: { type: 'string', default: '/Users/marcus/Documents/Substrate/Work/Pitches/P371 Nike EMEA NTL Screen Content/research/_attachments/inflatables/signs/cinema.svg', label: 'Sign artwork (SVG rebuild or PNG mask)', description: 'Sign artwork to inflate: an SVG rebuild or a flat letter-mask PNG; ignored when text is set.' },
    text: { type: 'string', default: '', label: 'Real type instead of the sign (a bar starts a new line; empty = use the sign)', description: 'Type to set instead of the sign; a | starts a new line, empty uses src.' },
    font: { type: 'string', control: 'select', options: ['titan', 'chango', 'modak', 'lilita', 'rammetto'], default: 'titan', label: 'Face for real type', description: 'Heavy rounded face used when text is set.' },
    threshold: { type: 'float', default: 0.45, label: 'Mask threshold', description: 'Brightness cut-off 0..1 that turns the artwork into a letter mask.' },
    slug: { type: 'string', default: 'inflate-pt', label: 'Output name', description: 'Name of the output subfolder and PNG file stem.' },
    width: { type: 'int', default: 768, label: 'Width (px)', description: 'Output width in pixels.' },
    height: { type: 'int', default: 432, label: 'Height (px)', description: 'Output height in pixels.' },
    res: { type: 'int', default: 1400, label: 'Letter field resolution (px across the word)', description: 'Resolution of the letter distance field in pixels across the word.' },
    frame: { type: 'int', default: 1, label: 'Frame (drive with $F)', description: 'Frame number to render within the loop; drive with $F.' },
    frames: { type: 'int', default: 125, label: 'Loop length (frames)', description: 'Loop length in frames.' },
    inflate: { type: 'float', default: -1, label: 'Inflation 0..1 (-1 = from the loop)', description: 'Fixed inflation 0..1; -1 takes it from the loop timing.' },
    fill: { type: 'float', default: -1, label: 'Fill 0..1 (-1 = from the loop)', description: 'Fixed frame fill 0..1; -1 takes it from the loop timing.' },
    margin: { type: 'float', default: 0.5, label: 'Frame margin around the word (share of its width)', description: 'Margin round the word as a share of its width.' },
    stretch: { type: 'float', default: 2.1, label: 'Fill: most the letters stretch upward (x)', description: 'Maximum upward stretch of the letters when filling (multiplier).' },
    swell: { type: 'float', default: 0.03, label: 'Fill: how far each letter grows into its cell', description: 'How far each letter grows into its own cell when filling, in scene units.' },
    push: { type: 'float', default: 1, label: 'Fill: camera push (1 = still)', description: 'Maximum camera push-in when filling (multiplier, 1 = camera still).' },
    spread: { type: 'float', default: 0, label: 'Fill: widen toward the sides', description: 'How far the word widens toward the side edges when filling (0 none, 1 touching).' },
    fillEnd: { type: 'float', default: 1.04, label: 'Fill ends at (share of the loop)', description: 'Point in the loop (share) where filling is complete; above 1 it never quite finishes.' },
    vary: { type: 'float', default: 1, label: 'Letters differ (0 = all alike)', description: 'How much letters differ in pressure and pop time (0 = all alike).' },
    compete: { type: 'float', default: 0.06, label: 'Competing', description: 'How far a stronger letter pushes into its neighbours, in units times its pressure.' },
    jostle: { type: 'float', default: 0.35, label: 'Jostle', description: 'How much letter pressures swing against each other while held (0..1).' },
    pressure: { type: 'float', default: 1.5, label: 'Walls: growth after meeting the walls (x)', description: 'How far the word keeps growing after meeting the side walls (multiplier).' },
    walls: { type: 'bool', default: true, label: 'The frame edges are solid walls', description: 'When on, the frame edges are solid and the letters press flat against them.' },
    minLetter: { type: 'float', default: 0.035, label: 'Drop small shapes', description: 'Shapes smaller than this share of the largest letter are dropped.' },
    bulge: { type: 'float', default: 1.25, label: 'Depth (x stroke width)', description: 'Inflated depth as a multiple of stroke width.' },
    puff: { type: 'float', default: 0.45, label: 'Puff radius (x stroke width)', description: 'Rounding radius of the solid as a multiple of stroke width.' },
    crumple: { type: 'float', default: 0.3, label: 'Wrinkles when slack', description: 'Wrinkle strength while the fabric is still slack; fades as it inflates.' },
    rim: { type: 'float', default: 1, label: 'Sign border kept (0 = letters only)', description: 'Edge crease and sign border: 1 keeps a rim round each letter, 0 gives letters only as smooth domes.' },
    zoom: { type: 'float', default: 1, label: 'Zoom', description: 'Camera zoom multiplier.' },
    seed: { type: 'int', default: 11, label: 'Seed (letters and print)', description: 'Seed for per-letter variation and the print pattern.' },
    ink: { type: 'string', default: '#5a0f2e', label: 'Flat type colour (before it inflates)', description: 'Hex colour of the flat type before the print appears.' },
    palette: { type: 'string', default: '#ffc93c, #e8432e, #f4b6d2, #2f1b8c, #19a974, #7a1238', label: 'Print colours (one colour = plain vinyl)', description: 'Comma-separated hex colours for the printed bands (up to 8); one colour gives plain vinyl.' },
    pattern: { type: 'float', default: 0.42, label: 'Print scale', description: 'Scale of the printed pattern; bigger means larger bands.' },
    look: { type: 'string', control: 'select', options: ['sweep', 'dark', 'colour'], default: 'sweep', label: 'Lighting and set (sweep = warm pastel studio, dark = black studio with rim strips, colour = set in one colour)', description: 'Studio preset for set colours and softboxes: sweep, dark or colour.' },
    set: { type: 'string', default: '', label: 'Set colour (empty = the look\'s own)', description: 'Hex colour for the set and box; empty uses the look\'s own.' },
    box: { type: 'bool', default: true, label: 'Open box: the frame is a real box the letters press into', description: 'When on, the frame is a physical open box the letters press into.' },
    setFrame: { type: 'int', default: 100, label: 'Frame whose letter depth sizes the box, camera and lights (they stay still)', description: 'Reference frame whose letter depth sizes the box, camera and lights so they stay still.' },
    boxFront: { type: 'float', default: 0.3, label: 'Box rim depth (share of the letters\' depth; the rest bulges out)', description: 'Box rim depth as a share of the letters\' depth; the rest bulges out.' },
    boxThick: { type: 'float', default: 0.07, label: 'Box wall thickness (units)', description: 'Box wall thickness in scene units.' },
    view: { type: 'float', default: 0.78, label: 'Framing (1 = the box opening fills the frame, less = see the set)', description: 'Framing: 1 fills the frame with the box opening, lower shows more of the set.' },
    orbitYaw: { type: 'float', default: -8, label: 'Camera orbit (deg)', description: 'Camera orbit around the box in degrees.' },
    orbitPitch: { type: 'float', default: 6, label: 'Camera height (deg)', description: 'Camera elevation in degrees.' },
    aperture: { type: 'float', default: 0.05, label: 'Lens aperture radius (0 = pinhole)', description: 'Lens aperture radius for depth of field; 0 is a pinhole.' },
    focus: { type: 'float', default: 0.7, label: 'Focus depth (share of the letters\' depth in front of the box)', description: 'Focus distance as a share of the letters\' depth in front of the box rim.' },
    gloss: { type: 'float', default: 0.75, label: 'Gloss (0 satin, 1 wet)', description: 'Clear-coat gloss from 0 satin to 1 wet.' },
    smoothN: { type: 'float', default: 3, label: 'Surface smoothing (normal step, in letter-field cells; hides the field grid as orange peel)', description: 'Normal sampling step in letter-field cells; higher hides the field grid.' },
    foil: { type: 'float', default: 0, label: 'Foil: the coat turns metallic (0 vinyl, 1 foil)', description: 'How metallic the coat is, from 0 vinyl to 1 foil.' },
    spp: { type: 'int', default: 256, label: 'Samples per pixel', description: 'Path-tracing samples per pixel; more is cleaner and slower.' },
    bounces: { type: 'int', default: 5, label: 'Bounces', description: 'Maximum light bounces per path (at least 1).' },
    denoise: { type: 'float', default: 0, label: 'Denoise (0 off .. 1 full; at 1024 spp off is cleaner, the a-trous pass softens highlights and leaves dark specks)', description: 'Blend of the a-trous denoise from 0 off to 1 full.' },
    exposure: { type: 'float', default: 1, label: 'Exposure', description: 'Exposure multiplier.' },
    hdri: { type: 'string', default: '', label: 'Optional HDRI cache (.f32, 512x256, from ntl-inflate) mixed into the studio', description: 'Optional 512x256 .f32 HDRI cache from NTL Inflate mixed into the studio light; empty for none.' },
    hdriStrength: { type: 'float', default: 0.3, label: 'HDRI strength', description: 'Strength of the HDRI when one is given.' },
    hdriTurn: { type: 'float', default: 0, label: 'Turn the HDRI (deg)', description: 'Rotation of the HDRI in degrees.' },
    out: { type: 'string', default: 'renders/nike-ntl-inflate/pt', label: 'Output folder', description: 'Folder the PNG frames are written to, relative to the project.' },
  },
} as const satisfies NodeDefinition;

type V3 = [number, number, number];
interface Light { c: V3; a: V3; w: number; h: number; e: V3 }
interface Look { set: string; box: string; envTop: V3; envBot: V3; env: number; lights: Light[] }

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const W = P.width, H = P.height, aspect = W / H;
  const S = await scene({ ...P, frame: P.frame }, aspect);
  const { F, hw, hh, zMax, cw, ch, pr } = S;
  // the set, camera and lights stay put while the letters inflate: they are sized from the letters at a
  // reference frame (a coarse field is enough for the depth)
  const zRef = (await scene({ ...P, frame: P.setFrame, res: Math.min(P.res, 260) }, aspect)).zMax;

  // the set, in object units: box back wall, rim, floor, the sweep behind
  const e = 0.004, th = P.boxThick;
  const zBack = -0.003, zFront = zRef * P.boxFront; // the flat type lies on the back wall, then inflates out of it
  const floorY = -(hh + e + (P.box ? th : 0));
  const wallZ = zBack - th - 2.2, coveR = 1.4;

  // camera: orbit around the box, framing it so the opening fills `view` of the frame height
  const deg = Math.PI / 180, tanF = Math.tan(15 * deg);
  const dist = ch / 2 / tanF / S.zoom / Math.max(0.2, P.view);
  const yaw = P.orbitYaw * deg, pit = P.orbitPitch * deg;
  const target: V3 = [0, -hh * 0.06, zRef * 0.2];
  const cam: V3 = [target[0] + dist * Math.sin(yaw) * Math.cos(pit), target[1] + dist * Math.sin(pit), target[2] + dist * Math.cos(yaw) * Math.cos(pit)];
  const fwd = norm(sub(target, cam));
  const right = norm(cross(fwd, [0, 1, 0]));
  const up = cross(right, fwd);
  const focusD = len(sub([0, 0, zFront + (zRef - zFront) * P.focus], cam));

  const L = looks(P.look, hw, hh, zRef);
  const setCol = lin(P.set || L.set), boxCol = lin(P.set || L.box);
  const pal = String(P.palette).split(',').map((c) => lin(c.trim())).filter((c) => c.every(Number.isFinite));
  const printed = smooth(0.04, 0.3, S.a);

  const u = new Float32Array(48 * 4);
  const put = (i: number, v: number[]) => u.set(v, i * 4);
  put(0, [W, H, F.W, F.H]);
  put(1, [F.s, F.ox, F.oy, S.sX]);
  put(2, [S.sY, S.depth, S.sq, S.rc]);
  put(3, [pr, S.wr, S.lip, hw]);
  put(4, [hh, zMax, P.walls ? 1 : 0, printed]);
  put(5, [P.pattern, P.seed, pal.length, 0.5 - 0.42 * Math.max(0, Math.min(1, P.gloss))]);
  put(6, [...cam, tanF]);
  put(7, [...right, Math.max(0, P.aperture)]);
  put(8, [...up, focusD]);
  put(9, [...fwd, 0]);
  put(10, [...lin(P.ink), 4]);
  for (let i = 0; i < 8; i++) put(11 + i, [...(pal[i] ?? pal[0] ?? [0.5, 0.5, 0.5])]);
  put(19, [...setCol, 1]);
  put(20, [...boxCol, P.box ? 1 : 0]);
  put(21, [th, zFront, zBack, floorY]);
  put(22, [wallZ, coveR, e, Math.max(1, P.bounces)]);
  const hdri = P.hdri && existsSync(abs(P.hdri)) ? readFileSync(abs(P.hdri)) : null;
  put(23, [...L.envTop, hdri ? P.hdriStrength : L.env]);
  put(24, [...L.envBot, hdri ? 1 : 0]);
  put(25, [P.hdriTurn * deg, Math.min(4, L.lights.length), 1, aspect]);
  L.lights.slice(0, 4).forEach((l, i) => {
    const n = norm(sub(l.a, l.c));
    let eu = cross(n, [0, 1, 0]);
    if (len(eu) < 1e-3) eu = [1, 0, 0];
    eu = scale(norm(eu), l.w);
    const ev = scale(norm(cross(eu, n)), l.h);
    const corner = sub(sub(l.c, scale(eu, 0.5)), scale(ev, 0.5));
    put(26 + i * 5, [...corner, 1]);
    put(27 + i * 5, [...eu, 0]);
    put(28 + i * 5, [...ev, 0]);
    put(29 + i * 5, [...n, l.w * l.h]);
    put(30 + i * 5, [...l.e, 0]);
  });
  put(46, [0.05, Math.max(0, Math.min(1, P.foil)), cw / 2 + pr + 0.03, ch / 2 + pr + 0.03]);
  put(47, [Math.max(0.0005, P.smoothN * F.s), 0, 0, 0]);

  // the letter field, sd and height interleaved
  const fld = new Float32Array(F.W * F.H * 2);
  for (let i = 0; i < F.W * F.H; i++) { fld[i * 2] = F.sd[i]; fld[i * 2 + 1] = F.hf[i]; }
  let env = new Float32Array(3);
  if (hdri) {
    env = new Float32Array(hdri.buffer.slice(hdri.byteOffset, hdri.byteOffset + hdri.byteLength));
    let m = 0;
    for (let i = 0; i < env.length; i += 3) m += 0.2126 * env[i] + 0.7152 * env[i + 1] + 0.0722 * env[i + 2];
    m /= env.length / 3;
    for (let i = 0; i < env.length; i++) env[i] /= Math.max(1e-6, m);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const gpu: any = (context as any).capabilities.gpu;
  const px = await render(gpu.device, u, fld, env, W, H, Math.max(1, P.spp), Math.max(0, Math.min(1, P.denoise)), P.exposure);

  const { cv, g } = canvas(W, H);
  const img = g.createImageData(W, H);
  (img.data as Uint8ClampedArray).set(px);
  g.putImageData(img, 0, 0);
  const f = String(P.frame).padStart(4, '0');
  context.outputs.image.set(savePng(cv, `${P.out}/${P.slug}/${P.slug}.${f}.png`));
}

// --- the GPU passes: trace in batches (so no single submit runs long), prep, a-trous x4, finish, read back ---
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function render(device: any, u: Float32Array, fld: Float32Array, env: Float32Array, W: number, H: number, spp: number, denoise: number, exposure: number) {
  const N = W * H;
  const mk = (size: number, usage: number) => device.createBuffer({ size: Math.max(16, size), usage });
  const ST = BufferUsage.STORAGE, CD = BufferUsage.COPY_DST, CS = BufferUsage.COPY_SRC, UN = BufferUsage.UNIFORM;
  const uni = mk(u.byteLength, UN | CD);
  const fb = mk(fld.byteLength, ST | CD), eb = mk(env.byteLength, ST | CD);
  const acc = mk(N * 16, ST | CD), alb = mk(N * 16, ST | CD), nrm = mk(N * 16, ST | CD);
  const A = mk(N * 16, ST), B = mk(N * 16, ST), outB = mk(N * 4, ST | CS), rb = mk(N * 4, BufferUsage.MAP_READ | CD);
  device.queue.writeBuffer(fb, 0, fld);
  device.queue.writeBuffer(eb, 0, env);
  const zero = new Float32Array(N * 4);
  device.queue.writeBuffer(acc, 0, zero); device.queue.writeBuffer(alb, 0, zero); device.queue.writeBuffer(nrm, 0, zero);

  const pipe = async (code: string, label: string) => {
    const module = device.createShaderModule({ code, label });
    try {
      return await device.createComputePipelineAsync({ label, layout: 'auto', compute: { module, entryPoint: 'main' } });
    } catch (err) {
      const info = module.getCompilationInfo ? await module.getCompilationInfo() : null;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const msgs = info ? info.messages.map((m: any) => `${m.type} ${m.lineNum}:${m.linePos} ${m.message}`).join('\n') : '';
      throw new Error(`ntl-inflate-pt ${label}: ${(err as Error)?.message ?? err}\n${msgs}`);
    }
  };
  const [pT, pP, pA, pF] = await Promise.all([pipe(traceShader(), 'trace'), pipe(prepShader(), 'prep'), pipe(atrousShader(), 'atrous'), pipe(finishShader(), 'finish')]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const bg = (p: any, bufs: any[]) => device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: bufs.map((buffer, binding) => ({ binding, resource: { buffer } })) });
  const small = (v: number[]) => { const b = mk(16, UN | CD); device.queue.writeBuffer(b, 0, new Float32Array(v)); return b; };
  const gx = Math.ceil(W / 8), gy = Math.ceil(H / 8);
  const run = (p: unknown, g: unknown) => {
    const enc = device.createCommandEncoder();
    const cp = enc.beginComputePass();
    cp.setPipeline(p); cp.setBindGroup(0, g); cp.dispatchWorkgroups(gx, gy); cp.end();
    device.queue.submit([enc.finish()]);
  };

  const per = 4, passes = Math.ceil(spp / per);
  const gT = bg(pT, [uni, fb, eb, acc, alb, nrm]);
  for (let k = 0; k < passes; k++) {
    u[9 * 4 + 3] = k;
    device.queue.writeBuffer(uni, 0, u);
    run(pT, gT);
    await device.queue.onSubmittedWorkDone();
  }
  const dims = small([W, H, 0, 0]);
  run(pP, bg(pP, [dims, acc, alb, nrm, A]));
  let src = A, dst = B;
  for (const step of [1, 2, 4, 8]) {
    run(pA, bg(pA, [small([W, H, step, 0.6]), src, dst, alb, nrm]));
    const x = src; src = dst; dst = x;
  }
  run(pF, bg(pF, [small([W, H, exposure, denoise]), acc, src, alb, outB]));
  const enc = device.createCommandEncoder();
  enc.copyBufferToBuffer(outB, 0, rb, 0, N * 4);
  device.queue.submit([enc.finish()]);
  await rb.mapAsync(1);
  const px = new Uint8Array(rb.getMappedRange().slice(0));
  rb.unmap();
  for (const b of [uni, fb, eb, acc, alb, nrm, A, B, outB, rb]) b.destroy();
  return px;
}

// --- the looks: set colours, studio fill and softboxes (centre, aimed at, width, height, radiance) ---------
function looks(look: string, hw: number, hh: number, zMax: number): Look {
  const at: V3 = [0, 0, zMax * 0.3];
  const k = (c: V3, s: number): V3 => [c[0] * s, c[1] * s, c[2] * s];
  if (look === 'dark') {
    return {
      set: '#1a1a1d', box: '#232327', envTop: [1, 1, 1], envBot: [0.5, 0.5, 0.5], env: 0.02,
      lights: [
        { c: [-hw - 1.3, 0.4, zMax + 1.1], a: [0, 0, zMax * 0.5], w: 0.5, h: 3.4, e: k([1, 0.97, 0.94], 20) },
        { c: [hw + 1.3, 0.4, zMax + 1.1], a: [0, 0, zMax * 0.5], w: 0.5, h: 3.4, e: k([0.94, 0.97, 1], 20) },
        { c: [0.4, hh + 2.2, 3.2], a: at, w: 2.4, h: 0.9, e: k([1, 0.98, 0.95], 6.5) },
      ],
    };
  }
  if (look === 'colour') {
    return {
      set: '#f4b6d2', box: '#f4b6d2', envTop: [1, 0.86, 0.92], envBot: [0.9, 0.62, 0.72], env: 0.22,
      lights: [
        { c: [hw * 1.1, hh + 2.0, 3.0], a: at, w: 2.8, h: 2.0, e: k([1, 0.97, 0.94], 8) },
        { c: [-hw - 2.0, 0.2, 2.0], a: at, w: 1.6, h: 2.6, e: k([1, 0.95, 0.97], 1.6) },
        { c: [0, hh + 2.6, -1.2], a: [0, 0, 0], w: 3.2, h: 1.0, e: k([1, 1, 1], 3.5) },
      ],
    };
  }
  return {
    set: '#efd5c6', box: '#f3dccf', envTop: [1, 0.96, 0.92], envBot: [0.95, 0.85, 0.78], env: 0.28,
    lights: [
      { c: [-hw - 0.8, hh + 1.9, 3.0], a: at, w: 2.8, h: 1.9, e: k([1, 0.95, 0.88], 7) },
      { c: [hw + 2.0, 0.5, 2.2], a: at, w: 1.6, h: 2.6, e: k([0.92, 0.96, 1], 1.8) },
      { c: [0.4, hh + 2.6, -0.6], a: [0, 0, 0], w: 3.4, h: 1.4, e: k([1, 0.98, 0.95], 2.6) },
    ],
  };
}

// --- small maths -------------------------------------------------------------------------------------
function sub(a: V3, b: V3): V3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function scale(a: V3, s: number): V3 { return [a[0] * s, a[1] * s, a[2] * s]; }
function len(a: V3) { return Math.hypot(a[0], a[1], a[2]); }
function norm(a: V3): V3 { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function cross(a: V3, b: V3): V3 { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function smooth(e0: number, e1: number, x: number) { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }
function lin(hex: string): V3 {
  const v = parseInt(hex.replace('#', ''), 16);
  const c = (x: number) => { x /= 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
  return [c((v >> 16) & 255), c((v >> 8) & 255), c(v & 255)];
}
