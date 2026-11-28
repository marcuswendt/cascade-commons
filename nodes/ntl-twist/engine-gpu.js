// ntl-twist GPU engine: the WebGPU (WGSL) port of engine.js, so the node renders headless in `cascade run`
// through Dawn as well as in Studio. Same raymarcher, same look, word for word. The sign's distance field is
// still built on the CPU by buildField() in engine.js (it is plain JS and does not touch a GPU); here it is
// uploaded as an rg16float texture (signed distance in sign units, luminance), rows already flipped so v
// runs up. The fragment shader rebuilds gl_FragCoord (origin bottom left) from the WebGPU position so the
// WGSL reads like the GLSL it replaces. Palettes, materials, motions and defaults stay in engine.js.
import { BufferUsage, TextureUsage } from 'cascade/gpu';
import { MATERIALS, MOTIONS, PALETTES, DEFAULTS } from './engine.js';

export { buildField, MATERIALS, MOTIONS, PALETTES, DEFAULTS } from './engine.js';

function oklab([L, C, h]) { const r = (h * Math.PI) / 180; return [L, C * Math.cos(r), C * Math.sin(r)]; }

// float32 -> float16 bits (round to nearest even), for the rg16float upload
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

const WGSL = /* wgsl */ `
struct Uni {
  res: vec2f, ext: vec2f, hf: vec2f,
  u: f32, n: f32, freq: f32, gap: f32,
  stagger: f32, turns: f32, amp: f32, depth: f32,
  bevel: f32, weight: f32, flow: f32, scale: f32,
  gloss: f32, sway: f32, tilt: f32, fov: f32,
  grain: f32, seed: f32,
  mt: i32, motion: i32, portrait: i32, bg: i32,
  samples: i32, _a: i32, _b: i32, _c: i32,
  pal: array<vec4f, 4>,
};
@group(0) @binding(0) var<uniform> U: Uni;
@group(0) @binding(1) var sdfT: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
const TAU = 6.2831853;
const PI = 3.14159265;
var<private> gLoc: vec3f;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  var P = array<vec2f, 3>(vec2f(-1., -1.), vec2f(3., -1.), vec2f(-1., 3.));
  return vec4f(P[i], 0., 1.);
}

// GLSL smoothstep, reversed edges included
fn ss(e0: f32, e1: f32, x: f32) -> f32 { let t = clamp((x - e0) / (e1 - e0), 0., 1.); return t * t * (3. - 2. * t); }
fn lab2lin(c: vec3f) -> vec3f {
  var l = c.x + .3963377774 * c.y + .2158037573 * c.z;
  var m = c.x - .1055613458 * c.y - .0638541728 * c.z;
  var s = c.x - .0894841775 * c.y - 1.291485548 * c.z;
  l = l * l * l; m = m * m * m; s = s * s * s;
  return vec3f(4.0767416621 * l - 3.3077115913 * m + .2309699292 * s,
               -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s,
               -.0041960863 * l - .7034186147 * m + 1.707614701 * s);
}
fn toSrgb(c0: vec3f) -> vec3f {
  let c = clamp(c0, vec3f(0.), vec3f(1.));
  return select(12.92 * c, 1.055 * pow(max(c, vec3f(1e-9)), vec3f(1. / 2.4)) - .055, c >= vec3f(.0031308));
}
// cyclic OKLab ramp over the four palette stops
fn palLab(t0: f32) -> vec3f {
  let t = fract(t0) * 4.; let i = i32(floor(t)); let f = ss(0., 1., fract(t));
  return mix(U.pal[i % 4].xyz, U.pal[(i + 1) % 4].xyz, f);
}
fn pal(t: f32) -> vec3f { return max(lab2lin(palLab(t)), vec3f(0.)); }
fn h22(p: vec2f) -> vec2f {
  var q = fract(p.xyx * vec3f(.1031, .1030, .0973));
  q += vec3f(dot(q, q.yzx + 33.33));
  return fract((q.xx + q.yz) * q.zy);
}
fn vn(p: vec2f) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h22(i).x, h22(i + vec2f(1., 0.)).x, f.x), mix(h22(i + vec2f(0., 1.)).x, h22(i + vec2f(1., 1.)).x, f.x), f.y);
}
fn fbm(p0: vec2f) -> f32 {
  var p = p0; var a = .5; var s = 0.;
  for (var i = 0; i < 4; i++) { s += a * vn(p); p = mat2x2f(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; }
  return s;
}
fn ease(x0: f32) -> f32 { let x = clamp(x0, 0., 1.); return x * x * x * (x * (x * 6. - 15.) + 10.); }

// ---- the sign as a solid ----
fn sd2(q: vec2f) -> f32 {
  let uv = q / U.ext * .5 + .5;
  let out2 = max(abs(q) - U.ext + .002, vec2f(0.));
  return textureSampleLevel(sdfT, samp, clamp(uv, vec2f(0.), vec2f(1.)), 0.).r + length(out2) - U.weight;
}
fn extrude(q: vec2f, z: f32) -> f32 {
  let d = sd2(q) + U.bevel;
  let w = vec2f(d, abs(z) - U.depth + U.bevel);
  return min(max(w.x, w.y), 0.) + length(max(w, vec2f(0.))) - U.bevel;
}
// turn of a band at s in [0,1] along the long axis
fn halfTurn(u0: f32, s: f32) -> f32 { let st = U.stagger * .5; return ease((U.u - u0 - st * s) / max(.02, .5 - st)); }
fn theta(s: f32) -> f32 {
  if (U.motion == 0) { let st = U.stagger; return TAU * U.turns * ease((U.u - st * s) / max(.02, 1. - st)); }
  if (U.motion == 1) { return PI * (halfTurn(0., s) + halfTurn(.5, s)); }
  if (U.motion == 2) { return U.amp * PI * sin(TAU * U.u) * (2. * s - 1.); }
  if (U.motion == 3) { return U.amp * .5 * PI * sin(TAU * (U.u - s * U.stagger * 2.)); }
  // sine: a twist wave travelling along the sign, freq waves over its length, +-90 degrees at amount 1
  if (U.motion == 5) { return U.amp * .5 * PI * sin(TAU * (U.freq * s - U.u)); }
  return 0.;
}
fn rotX(q: vec3f, a: f32) -> vec3f { let c = cos(a); let s = sin(a); return vec3f(q.x, c * q.y + s * q.z, -s * q.y + c * q.z); }
// world -> sign space (long axis on x), with the whole object's sway
fn toSign(p0: vec3f) -> vec3f {
  var p = p0;
  let a = U.sway * sin(TAU * U.u); let b = U.tilt + .4 * U.sway * sin(TAU * U.u + 1.3) * .3;
  var c = cos(a); var s = sin(a);
  p = vec3f(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
  c = cos(b); s = sin(b);
  p = vec3f(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
  return select(p, vec3f(p.y, -p.x, p.z), U.portrait == 1);
}
// band-local point (for surface patterns that ride with the twist) comes back in gLoc
fn scene(p: vec3f) -> f32 {
  let q = toSign(p);
  if (U.n < .5) { // one continuous solid: the turn varies smoothly along the length, no cuts
    let s = clamp((q.x + U.hf.x) / (2. * U.hf.x), 0., 1.);
    let r = rotX(q, -theta(s)); gLoc = r;
    // a twisted field stretches distances by sqrt(1+(dtheta/dx*radius)^2): divide it out so the march stays exact
    let e = .004; let k = (theta(s + e) - theta(s - e)) / (2. * e) / (2. * U.hf.x);
    return extrude(r.xy, r.z) * .92 / sqrt(1. + k * k * dot(q.yz, q.yz));
  }
  let bw = 2. * U.hf.x / U.n;
  let k = clamp(floor((q.x + U.hf.x) / bw), 0., U.n - 1.);
  var d = 1e9; gLoc = q;
  for (var j = -1; j <= 1; j++) {
    let kk = k + f32(j);
    if (kk < 0. || kk > U.n - 1.) { continue; }
    let xc = -U.hf.x + (kk + .5) * bw;
    let r = rotX(q, -theta((kk + .5) / U.n));
    let db = max(extrude(r.xy, r.z), abs(q.x - xc) - .5 * bw + .5 * U.gap);
    if (db < d) { d = db; gLoc = r + vec3f(0., 0., kk * .37); }
  }
  return d * .85;
}
fn map(p: vec3f) -> f32 { return scene(p); }
fn calcN(p: vec3f, e: f32) -> vec3f {
  let k = vec2f(1., -1.);
  return normalize(k.xyy * map(p + k.xyy * e) + k.yyx * map(p + k.yyx * e) + k.yxy * map(p + k.yxy * e) + k.xxx * map(p + k.xxx * e));
}
fn ao(p: vec3f, n: vec3f) -> f32 {
  var a = 0.; var w = 1.;
  for (var i = 1; i <= 4; i++) { let h = .025 * f32(i); a += w * (h - map(p + n * h)); w *= .6; }
  return clamp(1. - 3. * a, 0., 1.);
}

// ---- light ----
fn env(d: vec3f) -> vec3f {
  var c = vec3f(.012);
  c += 1.6 * ss(.55, .8, d.y) * ss(.9, .3, abs(d.x));          // key softbox overhead
  c += .9 * pal(.62) * ss(.6, .85, d.x) * ss(.7, .2, abs(d.y));   // coloured strip, right
  c += .9 * pal(.12) * ss(.6, .85, -d.x) * ss(.7, .2, abs(d.y));  // coloured strip, left
  c += .25 * pal(.4) * ss(.2, -.3, d.y);                          // floor bounce
  return c;
}
fn fieldF(l: vec3f) -> vec3f {
  let lo = vec2f(cos(TAU * U.u), sin(TAU * U.u)) * .55 * U.flow;
  let p = l.xy * U.scale + l.z * vec2f(.9, -.6) + lo;
  let f = fbm(p + .6 * vec2f(fbm(p * 1.3 + lo.yx + 3.1), fbm(p * 1.3 - lo + 1.7)));
  return vec3f(f, fbm(p * 2.2 - lo * 1.3 + 5.), 0.);
}

fn shade(p: vec3f, rd: vec3f, n: vec3f, l: vec3f) -> vec3f {
  let L = normalize(vec3f(.35, .75, .6));
  let ndv = clamp(dot(n, -rd), 0., 1.); let dif = max(dot(n, L), 0.); let fre = pow(1. - ndv, 5.);
  let rf = reflect(rd, n); let h = normalize(L - rd);
  let spec = pow(max(dot(n, h), 1e-9), 90.) * U.gloss;
  let occ = ao(p, n);
  let F = fieldF(l); let f = F.x;
  var col: vec3f;
  if (U.mt == 0) { // glass: a liquid of colour inside, a second layer seen through the refraction, a clear skin
    let rr = refract(rd, n, .67);
    let F2 = fieldF(l + rr * .35);
    var inner = mix(pal(f * 1.3 + .05), pal(F2.x * 1.3 + .4), .45);
    inner *= mix(.3, 1.35, ss(.3, .72, F2.y));
    col = inner * (.45 + .55 * dif) + pal(.85) * pow(1. - ndv, 2.5) * .5;
    col += env(rf) * (.06 + .94 * fre) * U.gloss + spec * 1.2;
  } else if (U.mt == 1) { // liquid chrome: the room in palette bands, warped by the field
    let r = normalize(rf + (F - .5) * .35);
    let v = r.y * 1.4 + r.x * .4 + f * .8;
    let lit = ss(-.15, .25, r.y + .18 * sin(r.x * 4. + f * 6.));
    col = pal(v * .4) * mix(.015, 1.7, lit) + env(r) * .7 + spec * 2.5;
  } else if (U.mt == 2) { // jelly: gummy, light gathering in the thick middle, wet skin
    let th = clamp(-map(p - n * .12) / .12, 0., 1.);
    let deep = pal(.02 + f * .25) * .35; let glow = pal(.3 + f * .3) * 1.25;
    col = mix(deep, glow, th * (.5 + .5 * ndv)) * (.6 + .5 * dif);
    col += pal(.3) * pow(max(dot(rd, L), 1e-9), 3.) * .4 * (1. - th);
    col += env(rf) * (.04 + .9 * fre) * U.gloss + spec * 1.6;
  } else if (U.mt == 3) { // holographic foil: hue turns with angle and ripple, a fine grating
    let t = ndv * 1.4 + f * .9 + dot(n, vec3f(.3, .6, 0.)) + .02 * sin(l.x * 260.);
    let hh = TAU * t;
    let holo = max(lab2lin(vec3f(.82, .17 * cos(hh), .17 * sin(hh))), vec3f(0.));
    col = mix(holo, pal(t * .5), .3) * (.35 + .7 * dif) + env(rf) * .6 * U.gloss + spec * 2.;
  } else { // flock: velvet, sheen at the grazing edge, matte face
    let fz = vn(l.xy * 480.) * .25;
    col = pal(f * .8 + .1) * (.18 + .35 * dif) + pal(.75) * pow(1. - ndv, 2.2) * 1.1;
    col *= .85 + fz;
  }
  return col * mix(.45, 1., occ);
}

fn background(uv: vec2f) -> vec3f {
  if (U.bg == 0) { return vec3f(0.); }
  let a = pal(.5) * .06; let b = vec3f(.16, .16, .17);
  return mix(a, b, ss(-.6, .8, uv.y)) * (1. - .35 * dot(uv, uv));
}

fn renderPx(fc: vec2f) -> vec3f {
  let uv = (fc - .5 * U.res) / U.res.y;
  let ro = vec3f(0., 0., 4.5); let rd = normalize(vec3f(uv * U.fov, -1.));
  let R = length(vec3f(U.hf, U.depth)) + .1;
  let b = dot(ro, rd); let c = dot(ro, ro) - R * R; let h = b * b - c;
  if (h < 0.) { return background(uv); }
  var t = max(0., -b - sqrt(h)); let tf = -b + sqrt(h);
  for (var i = 0; i < 160; i++) {
    let p = ro + rd * t; let d = map(p);
    if (d < .0006 * t) { _ = scene(p); let l = gLoc; let n = calcN(p, .0035); return shade(p, rd, n, l); }
    t += max(d, .0008);
    if (t > tf) { break; }
  }
  return background(uv);
}

@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let fc = vec2f(pos.x, U.res.y - pos.y);   // gl_FragCoord: origin bottom left
  var col = vec3f(0.);
  if (U.samples > 1) {
    for (var i = 0; i < 4; i++) { let j = vec2f(f32(i & 1), f32(i >> 1)) * .5 - .25; col += renderPx(fc + j); }
    col *= .25;
  } else { col = renderPx(fc); }
  col = 1. - exp(-col * 1.25);
  let s = toSrgb(col) + (h22(fc + U.seed + U.u * 97.).x - .5) * U.grain * .06;
  return vec4f(s, 1.);
}`;

async function pipeline(device) {
  const module = device.createShaderModule({ code: WGSL, label: 'twist' });
  try {
    return await device.createRenderPipelineAsync({
      label: 'twist', layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] },
      primitive: { topology: 'triangle-list' },
    });
  } catch (err) {
    const info = module.getCompilationInfo ? await module.getCompilationInfo() : null;
    const msgs = info ? info.messages.map((m) => `${m.type} ${m.lineNum}:${m.linePos} ${m.message}`).join('\n') : '';
    throw new Error(`ntl-twist shader: ${(err && err.message) || err}${msgs ? '\n' + msgs : ''}`);
  }
}

/**
 * createTwistGpuEngine(device) → Promise<{ setField(field), render(params, tSeconds, target), destroy() }>.
 * setField takes the sign from buildField(); render draws one frame into an rgba8unorm target of size W×H.
 */
export async function createTwistGpuEngine(device) {
  const pipe = await pipeline(device);
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  const uniforms = device.createBuffer({ size: 192, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
  let tex = null, bindGroup = null, fieldInfo = null;

  function setField(f) {
    if (tex) tex.destroy();
    tex = device.createTexture({ size: [f.W, f.H], format: 'rg16float', usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
    const half = new Uint16Array(f.data.length);
    for (let i = 0; i < half.length; i++) half[i] = toHalf(f.data[i]);
    device.queue.writeTexture({ texture: tex }, half, { bytesPerRow: f.W * 4, rowsPerImage: f.H }, { width: f.W, height: f.H });
    bindGroup = device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: uniforms } }, { binding: 1, resource: tex.createView() }, { binding: 2, resource: sampler }] });
    fieldInfo = f;
  }

  function render(params, t, target) {
    if (!fieldInfo) throw new Error('ntl-twist: no sign loaded (setField first)');
    const P = Object.assign({}, DEFAULTS, params);
    const W = Math.max(16, Math.round(P.W || target.width)), H = Math.max(16, Math.round(P.H || target.height));
    const u = (((t || 0) / Math.max(0.001, P.period)) % 1 + 1) % 1;
    // framing: the sign's long side (and its turning thickness) fills `fill` of the frame
    const [hx, hy] = fieldInfo.half, cross = Math.max(hy, P.depth) * 1.05;
    const portrait = !!P.portrait && P.portrait !== 'false';
    const sx = portrait ? cross : hx, sy = portrait ? hx : cross, aspect = W / H;
    const halfH = Math.max(sy, sx / aspect) / Math.max(0.1, P.fill);
    const fov = (2 * halfH) / 4.5;
    const buf = new ArrayBuffer(192), F = new Float32Array(buf), I = new Int32Array(buf);
    F.set([W, H, fieldInfo.ext[0], fieldInfo.ext[1], hx, hy], 0);
    F.set([u, Math.max(0, Math.round(P.slices)), P.freq, P.gap, Math.min(0.95, Math.max(0, P.stagger)),
      Math.max(1, Math.round(P.turns)), P.amp, P.depth, Math.min(P.bevel, P.depth * 0.9), P.weight, P.flow, P.scale,
      P.gloss, P.sway, P.tilt, fov, P.grain, P.seed || 0].map(Number), 6);
    I.set([Math.max(0, MATERIALS.indexOf(P.material)), Math.max(0, MOTIONS.indexOf(P.motion)), portrait ? 1 : 0,
      P.bg === 'studio' ? 1 : 0, Number(P.samples) > 1 ? 4 : 1], 24);
    const pal = PALETTES[((Number(P.palette) % PALETTES.length) + PALETTES.length) % PALETTES.length].c.flatMap(oklab);
    for (let i = 0; i < 4; i++) F.set([pal[i * 3], pal[i * 3 + 1], pal[i * 3 + 2], 0], 32 + i * 4);
    device.queue.writeBuffer(uniforms, 0, buf);
    const enc = device.createCommandEncoder({ label: 'ntl-twist' });
    const rp = enc.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
    rp.setPipeline(pipe); rp.setBindGroup(0, bindGroup); rp.draw(3); rp.end();
    device.queue.submit([enc.finish()]);
    return { W, H, u };
  }

  function destroy() { if (tex) tex.destroy(); uniforms.destroy(); tex = null; }
  return { setField, render, destroy };
}
