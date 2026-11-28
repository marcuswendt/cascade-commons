// ntl-inflate-gpu GPU engine: the WebGPU (WGSL) port of engine.js, so the node renders headless in
// `cascade run` through Dawn as well as in Studio. Same split of work as the WebGL2 engine: the CPU builds
// the letters and their distance fields once per sign and works out the frame state; the GPU does the power
// diagram, depth blur and combine on the letter grid, then raymarches the extruded SDF with HDRI light.
// Coordinates: the grid passes read and write texel rows exactly as the GLSL did (row = gl_FragCoord.y), the
// screen pass rebuilds gl_FragCoord (origin bottom left) from the WebGPU position.
// Supersampling (`ss`) renders at ss times the size into an intermediate and box-averages down in a last pass
// (the WebGL2 node scaled the canvas down with the 2D context's smoothing).
import { BufferUsage, TextureUsage } from 'cascade/gpu';
import { MAXL, DEFAULTS, frameState, buildLetters, letterFields, envLevels, envLight } from './engine.js';

const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
function toHalf(x) {
  f32[0] = x;
  const b = u32[0], sign = (b >>> 16) & 0x8000, e = (b >>> 23) & 0xff, m = b & 0x7fffff;
  if (e === 0xff) return sign | 0x7c00 | (m ? 0x200 : 0);
  const ex = e - 127 + 15;
  if (ex >= 0x1f) return sign | 0x7c00;
  if (ex <= 0) {
    if (ex < -10) return sign;
    const mm = (m | 0x800000) >> (1 - ex);
    return sign | ((mm + 0xfff + ((mm >> 13) & 1)) >> 13);
  }
  const r = ((ex << 10) | (m >> 13)) + (((m & 0x1fff) + 0xfff + ((m >> 13) & 1)) >> 13);
  return sign | r;
}

function smooth(e0, e1, x) { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }
function mul(a, b) {
  const o = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return o;
}
function rot(y, x, z) {
  const cy = Math.cos(y), sy = Math.sin(y), cx = Math.cos(x), sx = Math.sin(x), cz = Math.cos(z), sz = Math.sin(z);
  return mul([cy, 0, sy, 0, 1, 0, -sy, 0, cy], mul([1, 0, 0, 0, cx, -sx, 0, sx, cx], [cz, -sz, 0, sz, cz, 0, 0, 0, 1]));
}
function toObj(R, v) { return [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]]; }
function lin(hex) {
  const v = parseInt(String(hex).trim().replace('#', ''), 16);
  function c(x) { x /= 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }
  return [c((v >> 16) & 255), c((v >> 8) & 255), c(v & 255)];
}

const VS = /* wgsl */ `
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  var P = array<vec2f, 3>(vec2f(-1., -1.), vec2f(3., -1.), vec2f(-1., 3.));
  return vec4f(P[i], 0., 1.);
}`;

// power diagram: each texel belongs to argmin(dist_k - g_k); the seam is kept between cells
const CELLS = /* wgsl */ `
struct Uni { c: vec2f, half: vec2f, s: f32, n: i32, p0: f32, p1: f32, g: array<vec4f, 8> };
@group(0) @binding(0) var<uniform> U: Uni;
@group(0) @binding(1) var uL: texture_2d_array<f32>;
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let p = vec2i(fc.xy);
  var v1 = 1e9; var v2 = 1e9; var l1 = 0;
  for (var k = 0; k < ${MAXL}; k++) {
    if (k >= U.n) { break; }
    let v = textureLoad(uL, p, k, 0).r - U.g[k / 4][k % 4];
    if (v < v1) { v2 = v1; v1 = v; l1 = k; } else if (v < v2) { v2 = v; }
  }
  let q = abs(fc.xy - U.c) - U.half; let bsd = (max(q.x, q.y) + 1.) * U.s;
  let sd = max(max(v1, .5 * (v1 - v2) + U.s), bsd);
  return vec4f(sd, sqrt(max(0., -sd)), f32(l1), 1.);
}`;

const BLUR = /* wgsl */ `
struct Uni { dir: vec2i, sigma: f32, ch: i32 };
@group(0) @binding(0) var<uniform> U: Uni;
@group(0) @binding(1) var uSrc: texture_2d<f32>;
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let p = vec2i(fc.xy); let sz = vec2i(textureDimensions(uSrc));
  let r = ceil(3. * U.sigma); let st = max(1., ceil(r / 24.));
  var acc = 0.; var ws = 0.;
  for (var i = -24; i <= 24; i++) {
    let d = f32(i) * st;
    if (abs(d) > r) { continue; }
    let q = clamp(p + U.dir * i32(d), vec2i(0), sz - vec2i(1));
    let t = textureLoad(uSrc, q, 0);
    let w = exp(-.5 * d * d / (U.sigma * U.sigma));
    acc += select(t.r, t.g, U.ch == 1) * w; ws += w;
  }
  return vec4f(acc / ws, 0., 0., 1.);
}`;

const COMBINE = /* wgsl */ `
struct Uni { k: f32, p0: f32, p1: f32, p2: f32, amp: array<vec4f, 8> };
@group(0) @binding(0) var<uniform> U: Uni;
@group(0) @binding(1) var uCells: texture_2d<f32>;
@group(0) @binding(2) var uBlur: texture_2d<f32>;
fn smin(a: f32, b: f32, k: f32) -> f32 { let h = clamp(.5 + .5 * (b - a) / k, 0., 1.); return b + (a - b) * h - k * h * (1. - h); }
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let p = vec2i(fc.xy); let c = textureLoad(uCells, p, 0); let b = textureLoad(uBlur, p, 0).r;
  var h = 0.;
  if (c.r < 0.) { let li = i32(c.b + .5); h = smin(c.g * 1.25, b * 1.1, U.k) * U.amp[li / 4][li % 4]; }
  return vec4f(c.r, h, 0., 1.);
}`;

const MAIN = /* wgsl */ `
struct Uni {
  res: vec2f, grid: vec2f,
  off: vec2f, s: f32, sx: f32,
  sy: f32, depth: f32, sq: f32, wr: f32,
  rc: f32, pr: f32, lip: f32, hw: f32,
  hh: f32, bx: f32, by: f32, zmax: f32,
  tanF: f32, gloss: f32, printed: f32, pattern: f32,
  seed: f32, turn: f32, envScale: f32, wallZ: f32,
  walls: i32, npal: i32, wall: i32, steps: i32,
  R: mat3x3f,
  camO: vec3f, p0: f32,
  cam: vec3f, p1: f32,
  lo: vec3f, p2: f32,
  key: vec3f, p3: f32,
  keyCol: vec3f, p4: f32,
  ink: vec3f, p5: f32,
  bg: vec3f, p6: f32,
  sh: array<vec4f, 9>,
  pal: array<vec4f, 8>,
};
@group(0) @binding(0) var<uniform> U: Uni;
@group(0) @binding(1) var uF: texture_2d<f32>;
@group(0) @binding(2) var uE0: texture_2d<f32>;
@group(0) @binding(3) var uE1: texture_2d<f32>;
@group(0) @binding(4) var uE2: texture_2d<f32>;
@group(0) @binding(5) var smp: sampler;
@group(0) @binding(6) var smpE: sampler;
const PI = 3.14159265;
fn ss(e0: f32, e1: f32, x: f32) -> f32 { let t = clamp((x - e0) / (e1 - e0), 0., 1.); return t * t * (3. - 2. * t); }
fn gxy(p: vec2f) -> vec2f { return vec2f((p.x + U.off.x) / U.s + U.grid.x * .5 - .5, U.grid.y * .5 - (p.y + U.off.y) / U.s - .5); }
fn tf(uv: vec2f) -> vec4f { return textureSampleLevel(uF, smp, uv, 0.); }
fn sampleSd(p: vec2f) -> f32 { let f = gxy(p); let c = clamp(f, vec2f(0.), U.grid - 1.001); return tf((c + .5) / U.grid).r + length(f - c) * U.s; }
fn sampleH(p: vec2f) -> f32 { let f = gxy(p); if (f.x < 0. || f.y < 0. || f.x > U.grid.x - 1.001 || f.y > U.grid.y - 1.001) { return 0.; } return tf((f + .5) / U.grid).g; }
fn crumple(x: f32, y: f32) -> f32 { return .5 * sin(x * 1.7 + sin(y * 2.3) * 1.9) * sin(y * 1.3 + sin(x * 1.1) * 2.2) + .3 * sin(x * 4.1 - y * 3.3 + sin(x * 2.7)) * cos(y * 3.9 + x * .7); }
fn map(p: vec3f) -> f32 {
  let gy = p.y / U.sy;
  let d = sampleSd(vec2f(p.x / U.sx, gy));
  var h = U.depth * sampleH(vec2f(p.x, gy)) * U.sq;
  if (U.wr > 0.) { h *= 1. + U.wr * crumple(p.x * 9., gy * 9.); }
  h = max(h, U.rc * .06);
  let qx = d; let qy = abs(p.z) - h;
  var s = (length(max(vec2f(qx, qy), vec2f(0.))) + min(max(qx, qy), 0.) - U.pr) * U.lip;
  if (U.walls == 1) { s = max(s, max(abs(p.x) - U.hw, abs(p.y) - U.hh)); }
  return s;
}
fn boxT(ro: vec3f, rd: vec3f, b: vec3f) -> vec2f {
  let inv = 1. / rd; let ta = (-b - ro) * inv; let tb = (b - ro) * inv; let mn = min(ta, tb); let mx = max(ta, tb);
  return vec2f(max(max(mn.x, mn.y), max(mn.z, 0.)), min(min(mx.x, mx.y), mx.z));
}
fn march(ro: vec3f, rd: vec3f) -> f32 {
  let tt = boxT(ro, rd, vec3f(U.bx, U.by, U.zmax)); if (tt.x > tt.y) { return -1.; }
  var t = tt.x;
  for (var i = 0; i < 400; i++) {
    if (i >= U.steps || t > tt.y) { break; }
    let h = map(ro + rd * t); if (h < .0006) { return t; } t += max(h, .0012);
  }
  return -1.;
}
fn soft(p: vec3f, L: vec3f, b: vec3f, k: f32) -> f32 {
  let tt = boxT(p, L, b); if (tt.x > tt.y) { return 1.; }
  var res = 1.; var t = max(.01, tt.x);
  for (var i = 0; i < 40; i++) {
    if (t >= tt.y) { break; }
    let h = map(p + L * t); if (h < .0004) { return 0.; } res = min(res, k * h / t); t += max(h, .008);
  }
  return clamp(res, 0., 1.);
}
fn sh3(i: i32) -> vec3f { return U.sh[i].xyz; }
fn irradiance(n: vec3f) -> vec3f {
  let x = n.x; let y = n.y; let z = n.z;
  let c = PI * .282095 * sh3(0) + (2. * PI / 3.) * (.488603 * y * sh3(1) + .488603 * z * sh3(2) + .488603 * x * sh3(3))
    + (PI / 4.) * (1.092548 * x * y * sh3(4) + 1.092548 * y * z * sh3(5) + .315392 * (3. * z * z - 1.) * sh3(6) + 1.092548 * x * z * sh3(7) + .546274 * (x * x - y * y) * sh3(8));
  return max(c, vec3f(0.));
}
fn envAt(d: vec3f, lod0: f32) -> vec3f {
  let u = fract((atan2(d.x, -d.z) - U.turn) / (2. * PI) + .5); let v = acos(clamp(d.y, -1., 1.)) / PI; let uv = vec2f(u, v);
  let lod = clamp(lod0, 0., 1.999);
  var c: vec3f;
  if (lod < 1.) { c = mix(textureSampleLevel(uE0, smpE, uv, 0.).rgb, textureSampleLevel(uE1, smpE, uv, 0.).rgb, lod); }
  else { c = mix(textureSampleLevel(uE1, smpE, uv, 0.).rgb, textureSampleLevel(uE2, smpE, uv, 0.).rgb, lod - 1.); }
  return c * U.envScale;
}
fn printCol(p: vec2f) -> vec3f {
  let sc = 1.7 / U.pattern; let ph = U.seed * 1.37; let X = p * sc;
  let wx = X.x + .55 * sin(X.y * 1.9 + ph) + .3 * sin(X.y * 3.7 - X.x * 1.3 + ph * 2.);
  let wy = X.y + .55 * sin(X.x * 1.7 - ph) + .3 * sin(X.x * 3.1 + X.y * 2.1 + ph);
  let v = sin(wx * 1.4 + 1.7 * sin(wy * 1.2 + ph)) + sin(wy * 1.3 + 1.5 * sin(wx * .9 - ph));
  let b = i32(floor((v + 2.2) * 1.9)); let i = ((b % U.npal) + U.npal) % U.npal;
  return U.pal[i].xyz;
}
fn colourAt(p: vec2f) -> vec3f {
  if (U.npal < 2) { var c = U.ink; if (U.npal == 1) { c = U.pal[0].xyz; } return mix(U.ink, c, U.printed); }
  return mix(U.ink, printCol(vec2f(p.x / U.sx, p.y / U.sy)), U.printed);
}
fn shade(p: vec3f, rd: vec3f, base: vec3f) -> vec3f {
  let b = vec3f(U.bx, U.by, U.zmax); let e = .0025;
  let n = normalize(vec3f(map(p + vec3f(e, 0., 0.)) - map(p - vec3f(e, 0., 0.)), map(p + vec3f(0., e, 0.)) - map(p - vec3f(0., e, 0.)), map(p + vec3f(0., 0., e)) - map(p - vec3f(0., 0., e))));
  let ndl = dot(n, U.lo); let ndv = max(0., -dot(n, rd));
  var sh = 0.; if (ndl > 0.) { sh = soft(p + n * .004, U.lo, b, 10.); }
  var ao = 0.;
  for (var i = 1; i <= 4; i++) { let h = .014 * f32(i); ao += (h - map(p + n * h) / .5) / (f32(i) * 1.4); }
  ao = clamp(1. - 8. * ao, 0., 1.);
  let toW = transpose(U.R); let nW = toW * n; let rW = toW * reflect(rd, n);
  let zz = p.z / (.003 + .05 * (U.pr + U.rc * .2));
  let seam = exp(-(zz * zz)) * ss(-.5, .2, -abs(n.z) + .4);
  let amb = irradiance(nW); let kd = max(0., ndl) * sh; let occ = (.25 + .75 * ao) * (1. - .4 * seam);
  let rough = 1. - .9 * U.gloss; let refl0 = envAt(rW, rough * 2.);
  let rk = ss(.6, .95, dot(rW, U.key));
  let fres = .04 + .96 * pow(max(1. - ndv, 0.), 5.) * (1. - .6 * rough);
  let sheen = pow(max(1. - ndv, 0.), 3.) * .25 * (1. - U.gloss) * ao;
  let glow = envAt(nW, 2.);
  let diff = (base / PI) * (amb * occ + U.keyCol * kd * (.6 + .4 * ao));
  let spec = refl0 * (1. - rk * (1. - sh)) * ao;
  return diff * (1. - fres) + spec * fres + sheen * glow * (.5 + base);
}
fn backdrop(rdW: vec3f, vy: f32) -> vec3f {
  let grad = 1.04 - .14 * vy; var s = 1.;
  if (U.wall == 1 && rdW.z < 0.) { let t = (U.wallZ - U.cam.z) / rdW.z; let pw = U.cam + rdW * t; s = .7 + .3 * soft(U.R * pw, U.lo, vec3f(U.bx + .8, U.by + .8, U.zmax), 7.); }
  return U.bg * grad * s;
}
fn enc(x: vec3f) -> vec3f {
  let t = max(x / (1. + .12 * x), vec3f(0.));
  return select(12.92 * t, 1.055 * pow(max(t, vec3f(1e-9)), vec3f(1. / 2.4)) - .055, t >= vec3f(.0031308));
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let fc = vec2f(pos.x, U.res.y - pos.y);   // gl_FragCoord: origin bottom left
  let aspect = U.res.x / U.res.y;
  let u = (2. * fc.x / U.res.x - 1.) * U.tanF * aspect; let v = (2. * fc.y / U.res.y - 1.) * U.tanF;
  let rdW = normalize(vec3f(u, v, -1.)); let rd = U.R * rdW;
  let hit = march(U.camO, rd);
  var col: vec3f;
  if (hit >= 0.) { let p = U.camO + rd * hit; col = shade(p, rd, colourAt(p.xy)); }
  else { col = backdrop(rdW, 1. - fc.y / U.res.y); }
  return vec4f(clamp(enc(col), vec3f(0.), vec3f(1.)), 1.);
}`;

// ss x ss box average down to the output size
const RESOLVE = /* wgsl */ `
struct Uni { ss: i32, p0: i32, p1: i32, p2: i32 };
@group(0) @binding(0) var<uniform> U: Uni;
@group(0) @binding(1) var uSrc: texture_2d<f32>;
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let p = vec2i(fc.xy) * U.ss; var acc = vec3f(0.);
  for (var y = 0; y < U.ss; y++) { for (var x = 0; x < U.ss; x++) { acc += textureLoad(uSrc, p + vec2i(x, y), 0).rgb; } }
  return vec4f(acc / f32(U.ss * U.ss), 1.);
}`;

async function pipeline(device, body, format, label) {
  const module = device.createShaderModule({ code: VS + body, label });
  try {
    return await device.createRenderPipelineAsync({
      label, layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    });
  } catch (err) {
    const info = module.getCompilationInfo ? await module.getCompilationInfo() : null;
    const msgs = info ? info.messages.map((m) => `${m.type} ${m.lineNum}:${m.linePos} ${m.message}`).join('\n') : '';
    throw new Error(`ntl-inflate-gpu ${label}: ${(err && err.message) || err}${msgs ? '\n' + msgs : ''}`);
  }
}

/**
 * createInflateGpuEngine(device) → Promise<{ setSign(mask, key), setEnv(env, key), render(props, tIn, target), destroy() }>.
 * mask: { w, h, bits } (decodeMask / maskFromRGBA). env: { w, h, data: Float32Array RGB linear } (decodeHdri).
 * key: when given and unchanged, the sign (or HDRI) is not rebuilt. target: an rgba8unorm texture, the output
 * size; the frame is rendered at ss times that size when props.ss > 1.
 */
export async function createInflateGpuEngine(device) {
  const [pCells, pBlur, pComb, pMain, pRes] = await Promise.all([
    pipeline(device, CELLS, 'rgba16float', 'cells'),
    pipeline(device, BLUR, 'rgba16float', 'blur'),
    pipeline(device, COMBINE, 'rgba16float', 'combine'),
    pipeline(device, MAIN, 'rgba8unorm', 'main'),
    pipeline(device, RESOLVE, 'rgba8unorm', 'resolve'),
  ]);
  const lin1 = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  const linEnv = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'clamp-to-edge' });
  const ubo = (size) => device.createBuffer({ size, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
  const U_CELLS = ubo(16 + 16 + 128), U_BLUR1 = ubo(16), U_BLUR2 = ubo(16), U_COMB = ubo(16 + 128), U_MAIN = ubo(560), U_RES = ubo(16);
  const RT = TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING;
  const bg = (pipe, entries) => device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries });
  const E = (binding, resource) => ({ binding, resource });
  const pass = (pipe, group, view) => {
    const enc = device.createCommandEncoder({ label: 'ntl-inflate-gpu' });
    const rp = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
    rp.setPipeline(pipe); rp.setBindGroup(0, group); rp.draw(3); rp.end();
    device.queue.submit([enc.finish()]);
  };
  const half = (arr) => { const h = new Uint16Array(arr.length); for (let i = 0; i < h.length; i++) h[i] = toHalf(arr[i]); return h; };

  let mask = null, maskKey = null, sign = null, signKey = '';
  let lettersTex = null, T_CELLS = null, T_BA = null, T_BB = null, T_FIELD = null, fieldKey = '', big = null;
  let envLv = null, envTex = null, envKey = null, light = null, lightKey = '';

  function setSign(m, key) {
    if (key !== undefined && key === maskKey && mask) return;
    mask = m; maskKey = key === undefined ? Symbol('mask') : key; signKey = '';
  }
  function setEnv(env, key) {
    if (key !== undefined && key === envKey && envLv) return;
    envKey = key; envLv = envLevels(env); lightKey = '';
    if (envTex) envTex.forEach((t) => t.destroy());
    envTex = envLv.lv.map((a, l) => {
      const w = envLv.w[l], h = envLv.h[l], rgba = new Float32Array(w * h * 4);
      for (let i = 0; i < w * h; i++) { rgba[i * 4] = a[i * 3]; rgba[i * 4 + 1] = a[i * 3 + 1]; rgba[i * 4 + 2] = a[i * 3 + 2]; rgba[i * 4 + 3] = 1; }
      const tex = device.createTexture({ size: [w, h], format: 'rgba16float', usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
      device.queue.writeTexture({ texture: tex }, half(rgba), { bytesPerRow: w * 8, rowsPerImage: h }, { width: w, height: h });
      return tex;
    });
  }
  function buildSign(P, aspect) {
    const cw = 2 * (1 + P.margin), ch = cw / aspect;
    const res = Math.max(64, Math.min(2000, Math.round(P.res)));
    const L = buildLetters(mask, res, cw, ch, P.minLetter);
    if (!L.layers.length) throw new Error('ntl-inflate-gpu: no letters found in the sign');
    const fields = letterFields(L);
    const N = L.W * L.H, nK = L.layers.length;
    // a coarse copy for the per-frame cell depth (rc)
    const cStep = Math.max(1, Math.ceil(Math.max(L.W, L.H) / 220)), cW = Math.ceil(L.W / cStep), cH = Math.ceil(L.H / cStep);
    const coarse = new Float32Array(cW * cH * nK);
    for (let j = 0; j < nK; j++) for (let y = 0; y < cH; y++) for (let x = 0; x < cW; x++) {
      coarse[j * cW * cH + y * cW + x] = fields[j * N + Math.min(L.H - 1, y * cStep) * L.W + Math.min(L.W - 1, x * cStep)];
    }
    [lettersTex, T_CELLS, T_BA, T_BB, T_FIELD].forEach((x) => x && x.destroy());
    lettersTex = device.createTexture({ size: [L.W, L.H, nK], format: 'r16float', usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: lettersTex }, half(fields), { bytesPerRow: L.W * 2, rowsPerImage: L.H }, { width: L.W, height: L.H, depthOrArrayLayers: nK });
    const grid = () => device.createTexture({ size: [L.W, L.H], format: 'rgba16float', usage: RT });
    T_CELLS = grid(); T_BA = grid(); T_BB = grid(); T_FIELD = grid();
    sign = { lab: null, W: L.W, H: L.H, s: L.s, layers: L.layers, layerOf: L.layerOf, nL: L.nL, wordH: L.wordH, ox: L.ox, oy: L.oy, cW, cH, cStep, coarse };
    fieldKey = '';
  }

  function render(params, tIn, target) {
    const P = Object.assign({}, DEFAULTS, params);
    if (!mask) throw new Error('ntl-inflate-gpu: no sign set');
    if (!envLv) throw new Error('ntl-inflate-gpu: no HDRI set');
    const ss = Math.max(1, P.ss | 0);
    const oW = Math.max(16, Math.round(P.width)), oH = Math.max(16, Math.round(P.height));
    const W = oW * ss, H = oH * ss;
    const aspect = P.width / P.height;
    const sk = [String(maskKey?.toString?.() ?? maskKey), P.res, P.margin, aspect.toFixed(5), P.minLetter].join('|');
    if (sk !== signKey) { buildSign(P, aspect); signKey = sk; }
    const deg = Math.PI / 180;
    const lk = [P.turn, P.exposure].join('|');
    if (lk !== lightKey) { light = envLight(envLv, P.turn * deg, P.exposure); lightKey = lk; }
    const F = frameState(P, sign, aspect, tIn);
    const s = sign.s;

    // the cells, their depth, blurred and scaled per letter (grid resolution; only when they change)
    const r = Math.max(1, Math.round((0.7 * F.rc) / s));
    const fk = [Array.from(F.grows.subarray(0, F.nK)).join(','), Array.from(F.amps.subarray(0, F.nK)).join(','), F.halfX, F.halfY, r, F.rc].join('|');
    if (fk !== fieldKey) {
      const cb = new ArrayBuffer(160), cf = new Float32Array(cb), ci = new Int32Array(cb);
      cf.set([sign.W / 2 + sign.ox / s, sign.H / 2 - sign.oy / s, F.halfX / s, F.halfY / s, s], 0); ci[5] = F.nK; cf.set(F.grows, 8);
      device.queue.writeBuffer(U_CELLS, 0, cb);
      pass(pCells, bg(pCells, [E(0, { buffer: U_CELLS }), E(1, lettersTex.createView({ dimension: '2d-array' }))]), T_CELLS.createView());
      const sigma = Math.sqrt(r * (r + 1));
      const bb = (dx, dy, ch) => { const b = new ArrayBuffer(16); new Int32Array(b).set([dx, dy], 0); new Float32Array(b)[2] = sigma; new Int32Array(b)[3] = ch; return b; };
      device.queue.writeBuffer(U_BLUR1, 0, bb(1, 0, 1)); device.queue.writeBuffer(U_BLUR2, 0, bb(0, 1, 0));
      pass(pBlur, bg(pBlur, [E(0, { buffer: U_BLUR1 }), E(1, T_CELLS.createView())]), T_BA.createView());
      pass(pBlur, bg(pBlur, [E(0, { buffer: U_BLUR2 }), E(1, T_BA.createView())]), T_BB.createView());
      const mb = new Float32Array(36); mb[0] = 0.25 * Math.sqrt(F.rc); mb.set(F.amps, 4);
      device.queue.writeBuffer(U_COMB, 0, mb);
      pass(pComb, bg(pComb, [E(0, { buffer: U_COMB }), E(1, T_CELLS.createView()), E(2, T_BB.createView())]), T_FIELD.createView());
      fieldKey = fk;
    }

    // the march
    const rc = F.rc, amt = Math.max(0.015, F.a), depth = P.bulge * 1.5;
    const pr = P.puff * rc * amt * (1 - 0.5 * F.fl);
    const wr = P.crumple * (1 - smooth(0, 0.8, F.a));
    const lip = 0.5 / Math.max(1, F.sY), sq = Math.sqrt(rc);
    const yaw = (P.yaw + P.sway * Math.sin(2 * Math.PI * F.t)) * deg;
    const pitch = (P.pitch + 0.5 * P.sway * Math.sin(2 * Math.PI * F.t + 1.1)) * deg;
    const R = rot(yaw, pitch, P.roll * deg);
    const tanF = Math.tan(15 * deg);
    const dist = F.ch / 2 / tanF / F.zoom;
    const cam = [0, 0, dist], camO = toObj(R, cam), Lo = toObj(R, light.key);
    const zMax = depth * F.hMax * sq + pr + 0.02;
    const pal = String(P.palette).split(',').map((c) => c.trim()).filter((c) => /^#?[0-9a-fA-F]{6}$/.test(c)).slice(0, 8).map(lin);
    const buf = new ArrayBuffer(560), MF = new Float32Array(buf), MI = new Int32Array(buf);
    MF.set([W, H, sign.W, sign.H, sign.ox, sign.oy, s, F.sX, F.sY, depth, sq, wr, rc, pr, lip, F.hw, F.hh, F.cw / 2 + pr + 0.03, F.ch / 2 + pr + 0.03, zMax,
      tanF, P.gloss, smooth(0.04, 0.3, F.a), Math.max(0.02, P.pattern), P.seed, P.turn * deg, light.scale, -(zMax + P.wall)].map(Number), 0);
    MI.set([P.walls && P.walls !== 'false' ? 1 : 0, pal.length, P.wall > 0 && F.a > 0.05 ? 1 : 0, 200], 28);
    MF.set([R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0], 32);
    const v3 = (at, v) => MF.set([v[0], v[1], v[2], 0], at);
    v3(44, camO); v3(48, cam); v3(52, Lo); v3(56, light.key); v3(60, light.keyCol); v3(64, lin(P.ink)); v3(68, lin(P.backdrop));
    for (let i = 0; i < 9; i++) v3(72 + i * 4, [light.sh[i * 3], light.sh[i * 3 + 1], light.sh[i * 3 + 2]]);
    pal.forEach((c, i) => v3(108 + i * 4, c));
    device.queue.writeBuffer(U_MAIN, 0, buf);
    const mainTarget = ss > 1 ? (big && big.width === W && big.height === H ? big : (big && big.destroy(), big = device.createTexture({ size: [W, H], format: 'rgba8unorm', usage: RT }))) : target;
    pass(pMain, bg(pMain, [E(0, { buffer: U_MAIN }), E(1, T_FIELD.createView()), E(2, envTex[0].createView()), E(3, envTex[1].createView()), E(4, envTex[2].createView()), E(5, lin1), E(6, linEnv)]), mainTarget.createView());
    if (ss > 1) {
      device.queue.writeBuffer(U_RES, 0, new Int32Array([ss, 0, 0, 0]));
      pass(pRes, bg(pRes, [E(0, { buffer: U_RES }), E(1, big.createView())]), target.createView());
    }
    return { W: oW, H: oH, grid: [sign.W, sign.H], letters: sign.layers.length, t: F.t, a: F.a, fill: F.fl, rc };
  }

  function destroy() {
    [lettersTex, T_CELLS, T_BA, T_BB, T_FIELD, big, ...(envTex || [])].forEach((x) => x && x.destroy());
    [U_CELLS, U_BLUR1, U_BLUR2, U_COMB, U_MAIN, U_RES].forEach((b) => b.destroy());
    lettersTex = T_CELLS = T_BA = T_BB = T_FIELD = big = null; envTex = null;
  }
  return { setSign, setEnv, render, destroy };
}
