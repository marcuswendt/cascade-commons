// ntl-inflate — Typography: Inflatables (P371, 16 Nov 2026). An invented Mare Street sign (its
// letter-matched rebuild, SVG or a flat letter mask PNG) becomes a soft printed inflatable in 3D space.
// After Marcus's reference clip (research/_attachments/inflatables/reference fillframe.mp4): flat type
// pops into puffy cushions, holds, then swells until the letters press against each other and the
// frame, edge to edge, with a crease wherever two letters meet.
// The letterforms are never redrawn: the sign's own mask is split into letters (connected shapes),
// each letter owns the cell of space nearest to it, and as it fills a letter grows into its cell,
// clipped by the frame. Depth at each point grows with the square root of its distance from the
// cell's edge (blurred, so strokes dome instead of creasing down the middle); a puff radius rounds
// the solid. The surface carries a printed pattern of hard-edged colour bands that stretches with the
// fabric. CPU raymarch, so it renders headless; one frame per execution.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { abs, canvas, savePng } from '../../lib/plotter-kit';
import { sample, sampleH, scene } from '../../lib/inflate-scene';

export const definition = {
  apiVersion: 1,
  label: 'NTL Inflate',
  description: 'Turns a sign or a line of type into a printed inflatable that puffs up and swells to fill the frame, rendering one frame of the loop. Runs on the CPU, free.',
  category: 'project',
  tags: ['ntl', 'inflatable', 'typography', '3d'],
  icon: 'Type',
  runsOn: 'server',
  inputs: {},
  outputs: { image: { kind: 'data', type: 'image', description: 'The rendered frame, also written as a PNG to out/slug.' } },
  props: {
    src: { type: 'string', default: '/Users/marcus/Documents/Substrate/Work/Pitches/P371 Nike EMEA NTL Screen Content/research/_attachments/inflatables/signs/cinema.svg', label: 'Sign artwork (SVG rebuild or PNG mask)', description: 'Sign artwork to inflate: an SVG rebuild or a flat letter-mask PNG; ignored when text is set.' },
    text: { type: 'string', default: '', label: 'Real type instead of the sign (a bar starts a new line; empty = use the sign)', description: 'Type to set instead of the sign; a | starts a new line, empty uses src.' },
    font: { type: 'string', control: 'select', options: ['titan', 'chango', 'modak', 'lilita', 'rammetto'], default: 'titan', label: 'Face for real type (heavy, rounded)', description: 'Heavy rounded face used when text is set.' },
    rim: { type: 'float', default: 1, label: 'Edge crease (1 = a stitched rim round each letter, 0 = one smooth balloon dome)', description: 'Edge crease: 1 gives a stitched rim round each letter, 0 one smooth balloon dome.' },
    threshold: { type: 'float', default: 0.45, label: 'Mask threshold (0..1; SVG glow filters are stripped first)', description: 'Brightness cut-off 0..1 that turns the artwork into a letter mask.' },
    slug: { type: 'string', default: 'cinema', label: 'Output name', description: 'Name of the output subfolder and PNG file stem.' },
    width: { type: 'int', default: 432, label: 'Width (px; 432x540 = 40% of 1080x1350)', description: 'Output width in pixels.' },
    height: { type: 'int', default: 540, label: 'Height (px)', description: 'Output height in pixels.' },
    ss: { type: 'int', default: 1, label: 'Supersampling (1 preview, 2 final)', description: 'Supersampling factor: renders ss times larger and scales down (1 preview, 2 final).' },
    res: { type: 'int', default: 640, label: 'Letter field resolution (px across the word)', description: 'Resolution of the letter distance field in pixels across the word; higher is smoother and slower.' },
    frame: { type: 'int', default: 1, label: 'Frame (drive with $F)', description: 'Frame number to render within the loop; drive with $F.' },
    frames: { type: 'int', default: 125, label: 'Loop length (frames; 125 = 5 s at 25)', description: 'Loop length in frames (125 = 5 s at 25 fps).' },
    inflate: { type: 'float', default: -1, label: 'Inflation 0..1 (-1 = from the loop)', description: 'Fixed inflation 0..1; -1 takes it from the loop timing.' },
    fill: { type: 'float', default: -1, label: 'Fill the frame 0..1 (-1 = from the loop)', description: 'Fixed frame fill 0..1; -1 takes it from the loop timing.' },
    margin: { type: 'float', default: 0.12, label: 'Frame margin around the word (share of its width)', description: 'Margin round the word as a share of its width.' },
    stretch: { type: 'float', default: 2.1, label: 'Fill: most the letters stretch upward (x)', description: 'Maximum upward stretch of the letters when filling (multiplier).' },
    swell: { type: 'float', default: 0.06, label: 'Fill: how far each letter grows into its cell (units)', description: 'How far each letter grows into its own cell when filling, in scene units.' },
    push: { type: 'float', default: 2.2, label: 'Fill: most the camera pushes in (x) so the word fills the frame height (1 = camera still)', description: 'Maximum camera push-in when filling (multiplier, 1 = camera still).' },
    spread: { type: 'float', default: 0, label: 'Fill: how far the word widens toward the side edges (0 none, 1 touching)', description: 'How far the word widens toward the side edges when filling (0 none, 1 touching).' },
    fillEnd: { type: 'float', default: 0.78, label: 'Fill ends at (share of the loop; 1 = keeps inflating to the last frame)', description: 'Point in the loop (0..1 share) where filling is complete.' },
    vary: { type: 'float', default: 0, label: 'Letters differ: each gets its own pressure and pop time (0 = all alike)', description: 'How much letters differ in pressure and pop time (0 = all alike).' },
    compete: { type: 'float', default: 0.05, label: 'Competing: how far a strong letter pushes into its neighbours (units, x its pressure)', description: 'How far a stronger letter pushes into its neighbours, in units times its pressure.' },
    jostle: { type: 'float', default: 0.3, label: 'Jostle: pressures swing against each other while held (0..1)', description: 'How much letter pressures swing against each other while held (0..1).' },
    pressure: { type: 'float', default: 1.35, label: 'Walls: how far it keeps growing after it meets the side walls (x)', description: 'How far the word keeps growing after meeting the side walls (multiplier).' },
    walls: { type: 'bool', default: false, label: 'The frame edges are solid walls: the letters press flat against them', description: 'When on, the frame edges are solid and the letters press flat against them.' },
    minLetter: { type: 'float', default: 0.035, label: 'Drop shapes smaller than this share of the largest (sub-lines, phone numbers)', description: 'Shapes smaller than this share of the largest letter are dropped.' },
    bulge: { type: 'float', default: 1.25, label: 'Depth (x stroke width)', description: 'Inflated depth as a multiple of stroke width.' },
    puff: { type: 'float', default: 0.45, label: 'Puff radius (x stroke width)', description: 'Rounding radius of the solid as a multiple of stroke width.' },
    crumple: { type: 'float', default: 0.3, label: 'Wrinkles when slack', description: 'Wrinkle strength while the fabric is still slack; fades as it inflates.' },
    yaw: { type: 'float', default: 0, label: 'Yaw (deg)', description: 'Sign yaw in degrees.' },
    pitch: { type: 'float', default: 0, label: 'Pitch (deg)', description: 'Sign pitch in degrees.' },
    roll: { type: 'float', default: 0, label: 'Roll (deg)', description: 'Sign roll in degrees.' },
    sway: { type: 'float', default: 5, label: 'Sway over the loop (deg)', description: 'Amplitude in degrees of the yaw/pitch sway over the loop.' },
    zoom: { type: 'float', default: 1, label: 'Zoom (1 = the frame box fills the view)', description: 'Camera zoom; 1 makes the frame box fill the view.' },
    ink: { type: 'string', default: '#5a0f2e', label: 'Flat type colour (before it inflates)', description: 'Hex colour of the flat type before the print appears.' },
    palette: { type: 'string', default: '#ffc93c, #e8432e, #f4b6d2, #2f1b8c, #19a974, #7a1238', label: 'Print colours, hard-edged bands (one colour = plain vinyl)', description: 'Comma-separated hex colours for the hard-edged printed bands; one colour gives plain vinyl.' },
    pattern: { type: 'float', default: 0.42, label: 'Print scale (bigger = larger bands)', description: 'Scale of the printed pattern; bigger means larger bands.' },
    seed: { type: 'int', default: 3, label: 'Print seed', description: 'Seed for the print pattern and per-letter variation.' },
    backdrop: { type: 'string', default: '#000000', label: 'Backdrop colour', description: 'Hex colour of the background.' },
    gloss: { type: 'float', default: 0.45, label: 'Gloss (0 matte fabric, 1 wet vinyl)', description: 'Surface gloss from 0 matte fabric to 1 wet vinyl.' },
    wall: { type: 'float', default: 0, label: 'Backdrop wall behind the sign (0 = none)', description: 'Distance of a shadow-catching wall behind the sign; 0 means no wall.' },
    hdri: { type: 'string', default: 'assets/hdri/canary_wharf_8k.hdr', label: 'HDRI lighting the sign (Radiance .hdr, equirectangular; cached at 512x256)', description: 'Equirectangular Radiance .hdr that lights the sign; cached at 512x256.' },
    turn: { type: 'float', default: 0, label: 'Turn the HDRI (deg)', description: 'Rotation of the HDRI in degrees.' },
    exposure: { type: 'float', default: 1, label: 'Exposure (1 = a white face toward the camera reads white)', description: 'Exposure multiplier; 1 makes a white face toward the camera read white.' },
    out: { type: 'string', default: 'renders/nike-ntl-inflate', label: 'Output folder', description: 'Folder the PNG frames are written to, relative to the project.' },
  },
} as const satisfies NodeDefinition;

type V3 = [number, number, number];

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const W = P.width * P.ss, H = P.height * P.ss, aspect = W / H;
  const S = await scene(P, aspect);
  const { t, a, fl, sX, sY, zoom, F, hw, hh, cw, ch, rc, depth, pr, wr, lip, sq } = S;
  const map = (x: number, y: number, z: number) => {
    const gy = y / sY;
    const d = sample(F, x / sX, gy);
    let h = depth * sampleH(F, x / sX, gy) * sq; // same stretch as the outline, or a flat rim shows round each letter
    if (wr > 0) h *= 1 + wr * crumple(x * 9, gy * 9);
    h = Math.max(h, rc * 0.06);
    const qx = d, qy = Math.abs(z) - h;
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
    const s = (Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - pr) * lip;
    return P.walls ? Math.max(s, Math.abs(x) - hw, Math.abs(y) - hh) : s;
  };

  const deg = Math.PI / 180;
  const yaw = (P.yaw + P.sway * Math.sin(2 * Math.PI * t)) * deg;
  const pitch = (P.pitch + 0.5 * P.sway * Math.sin(2 * Math.PI * t + 1.1)) * deg;
  const R = rot(yaw, pitch, P.roll * deg); // object -> world
  const toObj = (v: V3): V3 => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];

  const fov = 30 * deg, tanF = Math.tan(fov / 2);
  const dist = ch / 2 / tanF / zoom;
  const cam: V3 = [0, 0, dist];
  const camO = toObj(cam);
  const toW = (v: V3): V3 => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
  const env = loadEnv(P.hdri, P.turn * deg, P.exposure);
  const Lo = toObj(env.key);
  const zMax = S.zMax;
  const bx = cw / 2 + pr + 0.03, by = ch / 2 + pr + 0.03;

  const pal = String(P.palette).split(',').map((c) => lin(c.trim())).filter((c) => c.every(Number.isFinite));
  const ink = lin(P.ink), bg = lin(P.backdrop);
  const printed = smooth(0.04, 0.3, a);
  const colourAt = (x: number, y: number): V3 => {
    if (pal.length < 2) return mix(ink, pal[0] ?? ink, printed);
    return mix(ink, print(x / sX, y / sY, pal, P.pattern, P.seed), printed);
  };

  const { cv, g } = canvas(W, H);
  const img = g.createImageData(W, H);
  const D = img.data as Uint8ClampedArray;
  const wallZ = -(zMax + P.wall);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const u = ((2 * (i + 0.5)) / W - 1) * tanF * aspect;
      const v = (1 - (2 * (j + 0.5)) / H) * tanF;
      const rdW = norm([u, v, -1]);
      const rd = toObj(rdW);
      let col: V3;
      const hit = march(camO, rd, bx, by, zMax, map);
      if (hit >= 0) {
        const p: V3 = [camO[0] + rd[0] * hit, camO[1] + rd[1] * hit, camO[2] + rd[2] * hit];
        col = shade(p, rd, Lo, map, colourAt(p[0], p[1]), P.gloss, pr, rc, bx, by, zMax, env, toW);
      } else {
        col = backdrop(cam, rdW, wallZ, P.wall > 0 && a > 0.05, bg, (pw) => soft(toObj(pw), Lo, map, bx + 0.8, by + 0.8, zMax, 7), j / H);
      }
      const k = (j * W + i) * 4;
      D[k] = enc(col[0]); D[k + 1] = enc(col[1]); D[k + 2] = enc(col[2]); D[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  let outCv = cv;
  if (P.ss > 1) {
    const s = canvas(P.width, P.height);
    s.g.imageSmoothingQuality = 'high';
    s.g.drawImage(cv, 0, 0, P.width, P.height);
    outCv = s.cv;
  }
  const f = String(P.frame).padStart(4, '0');
  context.outputs.image.set(savePng(outCv, `${P.out}/${P.slug}/${P.slug}.${f}.png`));
}

// --- the print: warped contour bands, hard edges, colours kept distinct (no blending) --------------
function print(x: number, y: number, pal: V3[], scale: number, seed: number): V3 {
  const sc = 1.7 / scale, ph = seed * 1.37;
  const X = x * sc, Y = y * sc;
  const wx = X + 0.55 * Math.sin(Y * 1.9 + ph) + 0.3 * Math.sin(Y * 3.7 - X * 1.3 + ph * 2);
  const wy = Y + 0.55 * Math.sin(X * 1.7 - ph) + 0.3 * Math.sin(X * 3.1 + Y * 2.1 + ph);
  const v = Math.sin(wx * 1.4 + 1.7 * Math.sin(wy * 1.2 + ph)) + Math.sin(wy * 1.3 + 1.5 * Math.sin(wx * 0.9 - ph));
  const b = Math.floor((v + 2.2) * 1.9);
  return pal[((b % pal.length) + pal.length) % pal.length];
}

// --- marching and light ----------------------------------------------------------------------------
type Map3 = (x: number, y: number, z: number) => number;
function box(o: V3, d: V3, bx: number, by: number, bz: number): [number, number] {
  let t0 = 0, t1 = 1e9;
  const b = [bx, by, bz];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) { if (Math.abs(o[a]) > b[a]) return [1, 0]; continue; }
    let ta = (-b[a] - o[a]) / d[a], tb = (b[a] - o[a]) / d[a];
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
  }
  return [t0, t1];
}
function march(o: V3, d: V3, bx: number, by: number, bz: number, map: Map3) {
  const [t0, t1] = box(o, d, bx, by, bz);
  if (t0 > t1) return -1;
  let t = t0;
  for (let i = 0; i < 200 && t <= t1; i++) {
    const h = map(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t);
    if (h < 0.0006) return t;
    t += Math.max(h, 0.0012);
  }
  return -1;
}
function soft(p: V3, L: V3, map: Map3, bx: number, by: number, bz: number, k: number) {
  const [t0, t1] = box(p, L, bx, by, bz);
  if (t0 > t1) return 1;
  let res = 1, t = Math.max(0.01, t0);
  for (let i = 0; i < 40 && t < t1; i++) {
    const h = map(p[0] + L[0] * t, p[1] + L[1] * t, p[2] + L[2] * t);
    if (h < 0.0004) return 0;
    res = Math.min(res, (k * h) / t);
    t += Math.max(h, 0.008);
  }
  return Math.max(0, Math.min(1, res));
}
// image-based light: diffuse from the HDRI's spherical harmonics (its key light taken out and cast as
// a shadowing light of its own), reflections looked up in the HDRI blurred to the surface's roughness
function shade(p: V3, rd: V3, L: V3, map: Map3, base: V3, gloss: number, pr: number, rc: number, bx: number, by: number, bz: number, E: Env, toW: (v: V3) => V3): V3 {
  const e = 0.0025;
  const n = norm([
    map(p[0] + e, p[1], p[2]) - map(p[0] - e, p[1], p[2]),
    map(p[0], p[1] + e, p[2]) - map(p[0], p[1] - e, p[2]),
    map(p[0], p[1], p[2] + e) - map(p[0], p[1], p[2] - e),
  ]);
  const ndl = dot(n, L), ndv = Math.max(0, -dot(n, rd));
  const sh = ndl > 0 ? soft([p[0] + n[0] * 0.004, p[1] + n[1] * 0.004, p[2] + n[2] * 0.004], L, map, bx, by, bz, 10) : 0;
  // occlusion: how fast the field closes in along the normal (the creases between letters go dark)
  let ao = 0;
  for (let i = 1; i <= 4; i++) { const h = 0.014 * i; ao += (h - map(p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h) / 0.5) / (i * 1.4); }
  ao = Math.max(0, Math.min(1, 1 - 8 * ao));
  const nW = toW(n), rW = toW(refl(rd, n));
  const seam = Math.exp(-Math.pow(p[2] / (0.003 + 0.05 * (pr + rc * 0.2)), 2)) * smooth(-0.5, 0.2, -Math.abs(n[2]) + 0.4);
  const amb = irradiance(E, nW);
  const kd = Math.max(0, ndl) * sh;
  const occ = (0.25 + 0.75 * ao) * (1 - 0.4 * seam);
  const rough = 1 - 0.9 * gloss;
  const refl0 = envAt(E, rW, rough * 2);
  // reflections toward the key go dark where the sign shadows itself
  const rk = smooth(0.6, 0.95, dot(rW, E.key));
  const fres = 0.04 + 0.96 * Math.pow(1 - ndv, 5) * (1 - 0.6 * rough);
  const sheen = Math.pow(1 - ndv, 3) * 0.25 * (1 - gloss) * ao;
  const glow = envAt(E, nW, 2);
  const c: V3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const diff = (base[i] / Math.PI) * (amb[i] * occ + E.keyCol[i] * kd * (0.6 + 0.4 * ao));
    const spec = refl0[i] * (1 - rk * (1 - sh)) * ao;
    c[i] = diff * (1 - fres) + spec * fres + sheen * glow[i] * (0.5 + base[i]);
  }
  return c;
}

// --- the HDRI: Radiance .hdr read once, area-averaged to 512x256 and cached as raw floats --------------
interface Env { lv: Float32Array[]; w: number[]; h: number[]; sh: Float64Array; key: V3; keyCol: V3; turn: number }
function loadEnv(path: string, turn: number, exposure: number): Env {
  const W0 = 512, H0 = 256;
  const cache = abs(`renders/nike-ntl-inflate/_hdri/${basename(path)}.${W0}x${H0}.f32`);
  let L0: Float32Array;
  if (existsSync(cache)) {
    const b = readFileSync(cache);
    L0 = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  } else {
    L0 = readHdr(readFileSync(abs(path)), W0, H0);
    mkdirSync(dirname(cache), { recursive: true });
    writeFileSync(cache, Buffer.from(L0.buffer));
  }
  L0 = L0.slice();
  const L1 = blur(down(L0, W0, H0, 4), W0 / 4, H0 / 4, 2);
  const L2 = blur(down(L1, W0 / 4, H0 / 4, 4), W0 / 16, H0 / 16, 1);
  const w1 = W0 / 4, h1 = H0 / 4;
  // the key: the brightest region (sun, softbox) becomes a directional light that casts shadows
  let mx = 0;
  for (let i = 0; i < w1 * h1; i++) mx = Math.max(mx, lum(L1, i));
  const key: V3 = [0, 0, 0], keyCol: V3 = [0, 0, 0];
  const env = L1.slice();
  const sh = new Float64Array(27);
  for (let y = 0; y < h1; y++) {
    const th = ((y + 0.5) / h1) * Math.PI, dw = ((2 * Math.PI) / w1) * (Math.PI / h1) * Math.sin(th);
    for (let x = 0; x < w1; x++) {
      const i = y * w1 + x, d = pixDir(x, y, w1, h1, turn);
      if (lum(L1, i) > 0.5 * mx) {
        for (let c = 0; c < 3; c++) { keyCol[c] += L1[i * 3 + c] * dw; env[i * 3 + c] = 0; }
        const k = lum(L1, i) * dw;
        key[0] += d[0] * k; key[1] += d[1] * k; key[2] += d[2] * k;
      }
      const Y = shBasis(d);
      for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) sh[k * 3 + c] += env[i * 3 + c] * Y[k] * dw;
    }
  }
  const E: Env = { lv: [L0, L1, L2], w: [W0, w1, W0 / 16], h: [H0, h1, H0 / 16], sh, key: norm(key), keyCol, turn };
  // exposure: a white face turned toward the camera (and a little up) reads as white
  const nF = norm([0, 0.3, 1]);
  const a = irradiance(E, nF), kf = Math.max(0, dot(nF, E.key));
  const ref = (a[0] + a[1] + a[2] + (keyCol[0] + keyCol[1] + keyCol[2]) * kf) / 3 / Math.PI;
  const s = exposure / Math.max(1e-6, ref);
  for (const l of E.lv) for (let i = 0; i < l.length; i++) l[i] *= s;
  for (let i = 0; i < 27; i++) sh[i] *= s;
  for (let c = 0; c < 3; c++) keyCol[c] *= s;
  return E;
}
function readHdr(buf: Buffer, W0: number, H0: number): Float32Array {
  let o = 0;
  const line = () => { let s = ''; while (o < buf.length && buf[o] !== 10) s += String.fromCharCode(buf[o++]); o++; return s; };
  if (!line().startsWith('#?')) throw new Error('ntl-inflate: the HDRI is not a Radiance .hdr');
  while (line() !== '');
  const m = /-Y (\d+) \+X (\d+)/.exec(line());
  if (!m) throw new Error('ntl-inflate: only -Y H +X W HDRIs are read');
  const H = +m[1], W = +m[2];
  const acc = new Float64Array(W0 * H0 * 3), cnt = new Float64Array(W0 * H0);
  const row = new Uint8Array(W * 4);
  for (let y = 0; y < H; y++) {
    if (buf[o] === 2 && buf[o + 1] === 2 && ((buf[o + 2] << 8) | buf[o + 3]) === W) {
      o += 4;
      for (let c = 0; c < 4; c++) {
        let x = 0;
        while (x < W) {
          let n = buf[o++];
          if (n > 128) { n -= 128; const v = buf[o++]; while (n--) row[(x++) * 4 + c] = v; }
          else while (n--) row[(x++) * 4 + c] = buf[o++];
        }
      }
    } else {
      for (let x = 0; x < W * 4; x++) row[x] = buf[o++];
    }
    const dy = Math.min(H0 - 1, Math.floor((y * H0) / H));
    for (let x = 0; x < W; x++) {
      const e = row[x * 4 + 3];
      if (!e) continue;
      const f = Math.pow(2, e - 136), di = dy * W0 + Math.min(W0 - 1, Math.floor((x * W0) / W));
      acc[di * 3] += (row[x * 4] + 0.5) * f; acc[di * 3 + 1] += (row[x * 4 + 1] + 0.5) * f; acc[di * 3 + 2] += (row[x * 4 + 2] + 0.5) * f;
      cnt[di]++;
    }
    for (let x = 0; x < W; x++) if (!row[x * 4 + 3]) cnt[dy * W0 + Math.min(W0 - 1, Math.floor((x * W0) / W))]++;
  }
  const out = new Float32Array(W0 * H0 * 3);
  for (let i = 0; i < W0 * H0; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = cnt[i] ? acc[i * 3 + c] / cnt[i] : 0;
  return out;
}
function down(a: Float32Array, w: number, h: number, f: number) {
  const W = w / f, H = h / f, o = new Float32Array(W * H * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = (Math.floor(y / f) * W + Math.floor(x / f)) * 3, s = (y * w + x) * 3;
    o[d] += a[s] / (f * f); o[d + 1] += a[s + 1] / (f * f); o[d + 2] += a[s + 2] / (f * f);
  }
  return o;
}
function blur(a: Float32Array, w: number, h: number, r: number) {
  const t = new Float32Array(a.length), o = new Float32Array(a.length), n = 2 * r + 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += a[(y * w + (((x + k) % w) + w) % w) * 3 + c];
    t[(y * w + x) * 3 + c] = s / n;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += t[(Math.max(0, Math.min(h - 1, y + k)) * w + x) * 3 + c];
    o[(y * w + x) * 3 + c] = s / n;
  }
  return o;
}
function lum(a: Float32Array, i: number) { return 0.2126 * a[i * 3] + 0.7152 * a[i * 3 + 1] + 0.0722 * a[i * 3 + 2]; }
function pixDir(x: number, y: number, w: number, h: number, turn: number): V3 {
  const ph = ((x + 0.5) / w - 0.5) * 2 * Math.PI + turn, th = ((y + 0.5) / h) * Math.PI;
  return [Math.sin(th) * Math.sin(ph), Math.cos(th), -Math.sin(th) * Math.cos(ph)];
}
function shBasis(d: V3) {
  const [x, y, z] = d;
  return [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)];
}
function irradiance(E: Env, n: V3): V3 {
  const Y = shBasis(n), A = [Math.PI, (2 * Math.PI) / 3, (2 * Math.PI) / 3, (2 * Math.PI) / 3, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4];
  const o: V3 = [0, 0, 0];
  for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) o[c] += A[k] * E.sh[k * 3 + c] * Y[k];
  return [Math.max(0, o[0]), Math.max(0, o[1]), Math.max(0, o[2])];
}
function envAt(E: Env, d: V3, lod: number): V3 {
  const l = Math.max(0, Math.min(1.999, lod)), i = Math.floor(l), f = l - i;
  const a = bil(E, i, d), b = bil(E, i + 1, d);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
function bil(E: Env, l: number, d: V3): V3 {
  const w = E.w[l], h = E.h[l], a = E.lv[l];
  const u = (((Math.atan2(d[0], -d[2]) - E.turn) / (2 * Math.PI) + 0.5) % 1 + 1) % 1;
  const v = Math.acos(Math.max(-1, Math.min(1, d[1]))) / Math.PI;
  const fx = u * w - 0.5, fy = Math.max(0, Math.min(h - 1, v * h - 0.5));
  const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
  const xa = ((x0 % w) + w) % w, xb = (xa + 1) % w, y1 = Math.min(h - 1, y0 + 1);
  const o: V3 = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const p = a[(y0 * w + xa) * 3 + c] * (1 - tx) + a[(y0 * w + xb) * 3 + c] * tx;
    const q = a[(y1 * w + xa) * 3 + c] * (1 - tx) + a[(y1 * w + xb) * 3 + c] * tx;
    o[c] = p * (1 - ty) + q * ty;
  }
  return o;
}
function backdrop(cam: V3, rd: V3, wallZ: number, wall: boolean, bg: V3, shadow: (p: V3) => number, vy: number): V3 {
  const grad = 1.04 - 0.14 * vy;
  let s = 1;
  if (wall && rd[2] < 0) {
    const t = (wallZ - cam[2]) / rd[2];
    s = 0.7 + 0.3 * shadow([cam[0] + rd[0] * t, cam[1] + rd[1] * t, wallZ]);
  }
  return [bg[0] * grad * s, bg[1] * grad * s, bg[2] * grad * s];
}

// --- small maths -----------------------------------------------------------------------------------
function rot(y: number, x: number, z: number) {
  const cy = Math.cos(y), sy = Math.sin(y), cx = Math.cos(x), sx = Math.sin(x), cz = Math.cos(z), sz = Math.sin(z);
  const Rz = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
  const Rx = [1, 0, 0, 0, cx, -sx, 0, sx, cx];
  const Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  return mul(Ry, mul(Rx, Rz));
}
function mul(a: number[], b: number[]) {
  const o = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return o;
}
function dot(a: V3, b: V3) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function norm(a: V3): V3 { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function refl(d: V3, n: V3): V3 { const k = 2 * dot(d, n); return [d[0] - k * n[0], d[1] - k * n[1], d[2] - k * n[2]]; }
function mix(a: V3, b: V3, t: number): V3 { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
function smooth(e0: number, e1: number, x: number) { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }
function crumple(x: number, y: number) {
  return 0.5 * Math.sin(x * 1.7 + Math.sin(y * 2.3) * 1.9) * Math.sin(y * 1.3 + Math.sin(x * 1.1) * 2.2)
    + 0.3 * Math.sin(x * 4.1 - y * 3.3 + Math.sin(x * 2.7)) * Math.cos(y * 3.9 + x * 0.7);
}
function lin(hex: string): V3 {
  const v = parseInt(hex.replace('#', ''), 16);
  const c = (x: number) => { x /= 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
  return [c((v >> 16) & 255), c((v >> 8) & 255), c(v & 255)];
}
function enc(x: number) {
  const t = x / (1 + 0.12 * x);
  const s = t <= 0.0031308 ? 12.92 * t : 1.055 * Math.pow(Math.max(0, t), 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(s * 255)));
}
