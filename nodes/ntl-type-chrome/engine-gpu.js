// ntl-type-chrome GPU engine: the WebGPU (WGSL) port of engine.js, so the node renders headless in
// `cascade run` through Dawn as well as in Studio. Same pipeline, same look, word for word:
//   1. layout (Canvas 2D, layout() from engine.js): the glyph mask, uploaded with its rows flipped.
//   2. seed + jump flood (compute, rgba16float ping-pong): the nearest edge pixel for every pixel.
//   3. signed distance in px, inside positive (compute).
//   4. one shading pass (render): melt, drips, pillow normals, env-mapped chrome or black liquid,
//      thin-film iridescence, grain.
// Coordinates follow GL: every texture stores row 0 at the bottom and the shading pass rebuilds
// gl_FragCoord from the WebGPU position, so the WGSL reads like the GLSL it replaces.
// The palettes, fonts, motions, defaults and layout() stay in engine.js (the WebGL2 harness uses it).
import { TextureUsage, BufferUsage } from 'cascade/gpu';
import { PALETTES, METAL, DEFAULTS, layout } from './engine.js';

export { VARIANTS, PALETTES, METAL, FONTS, MOTIONS, DEFAULTS, layout } from './engine.js';

function oklab([L, C, h]) { const r = (h * Math.PI) / 180; return [L, C * Math.cos(r), C * Math.sin(r)]; }

const SEED = /* wgsl */ `
@group(0) @binding(0) var mask: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;
fn m(q: vec2i, sz: vec2i) -> f32 { return textureLoad(mask, clamp(q, vec2i(0), sz - 1), 0).r; }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let sz = vec2i(textureDimensions(mask));
  let p = vec2i(id.xy);
  if (p.x >= sz.x || p.y >= sz.y) { return; }
  let a = m(p, sz) >= .5;
  let b = (m(p + vec2i(1, 0), sz) >= .5) != a || (m(p - vec2i(1, 0), sz) >= .5) != a
       || (m(p + vec2i(0, 1), sz) >= .5) != a || (m(p - vec2i(0, 1), sz) >= .5) != a;
  textureStore(dst, p, select(vec4f(-1e4, -1e4, 0., 0.), vec4f(vec2f(p) + .5, 0., 1.), b));
}`;

const JFA = /* wgsl */ `
struct Step { step: i32, _a: i32, _b: i32, _c: i32 };
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var dst: texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var<uniform> S: Step;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let sz = vec2i(textureDimensions(src));
  let ip = vec2i(id.xy);
  if (ip.x >= sz.x || ip.y >= sz.y) { return; }
  let p = vec2f(ip) + .5;
  var best = vec2f(-1e4);
  var bd = 1e20;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let q = ip + vec2i(x, y) * S.step;
      if (any(q < vec2i(0)) || any(q >= sz)) { continue; }
      let s = textureLoad(src, q, 0).xy;
      if (s.x < -1e3) { continue; }
      let d = s - p;
      let dd = dot(d, d);
      if (dd < bd) { bd = dd; best = s; }
    }
  }
  textureStore(dst, ip, vec4f(best, 0., 1.));
}`;

const SDF = /* wgsl */ `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var mask: texture_2d<f32>;
@group(0) @binding(2) var dst: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let sz = vec2i(textureDimensions(src));
  let ip = vec2i(id.xy);
  if (ip.x >= sz.x || ip.y >= sz.y) { return; }
  let p = vec2f(ip) + .5;
  let s = textureLoad(src, ip, 0).xy;
  let m = textureLoad(mask, ip, 0).r;
  let d = select(length(s - p), 2000., s.x < -1e3);
  textureStore(dst, ip, vec4f(select(-(d + (.5 - m)), d + (m - .5), m >= .5), 0., 0., 1.));
}`;

const MAIN = /* wgsl */ `
struct Uni {
  lab: array<vec4f, 6>,
  res: vec2f, t: f32, u: f32,
  seed: f32, depth: f32, drip: f32, melt: f32,
  iri: f32, gloss: f32, grain: f32, fs: f32,
  metal: f32, _a: f32, _b: f32, _c: f32,
};
@group(0) @binding(0) var<uniform> U: Uni;
@group(0) @binding(1) var sdfT: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
const TAU = 6.2831853;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  var P = array<vec2f, 3>(vec2f(-1., -1.), vec2f(3., -1.), vec2f(-1., 3.));
  return vec4f(P[i], 0., 1.);
}

// GLSL smoothstep, reversed edges included
fn ss(e0: f32, e1: f32, x: f32) -> f32 { let t = clamp((x - e0) / (e1 - e0), 0., 1.); return t * t * (3. - 2. * t); }
fn h21(q: vec2f) -> f32 { var p = fract(q * vec2f(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
fn vn(p: vec2f) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3. - 2. * f);
  let a = h21(i); let b = h21(i + vec2f(1., 0.)); let c = h21(i + vec2f(0., 1.)); let d = h21(i + vec2f(1., 1.));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
fn lab2lin(c: vec3f) -> vec3f {
  var l = c.x + .3963377774 * c.y + .2158037573 * c.z;
  var m = c.x - .1055613458 * c.y - .0638541728 * c.z;
  var s = c.x - .0894841775 * c.y - 1.291485548 * c.z;
  l = l * l * l; m = m * m * m; s = s * s * s;
  return vec3f(4.0767416621 * l - 3.3077115913 * m + .2309699292 * s,
               -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s,
               -.0041960863 * l - .7034186147 * m + 1.707614701 * s);
}
fn okmix(i: i32, j: i32, t: f32) -> vec3f { return lab2lin(mix(U.lab[i].xyz, U.lab[j].xyz, clamp(t, 0., 1.))); }
fn pal(i: i32) -> vec3f { return lab2lin(U.lab[i].xyz); }
fn toSrgb(c0: vec3f) -> vec3f {
  let c = clamp(c0, vec3f(0.), vec3f(1.));
  return select(12.92 * c, 1.055 * pow(max(c, vec3f(1e-9)), vec3f(1. / 2.4)) - .055, c >= vec3f(.0031308));
}
fn sd(p: vec2f) -> f32 { return textureSampleLevel(sdfT, samp, p / U.res, 0.).r; }
fn smax(a: f32, b: f32, k: f32) -> f32 { let h = clamp(.5 + .5 * (a - b) / k, 0., 1.); return mix(b, a, h) + k * h * (1. - h); }

// MELT: a slow domain warp; every term is periodic in the loop phase U.u, so the loop closes
fn warp(p: vec2f) -> vec2f {
  let ph = TAU * U.u; let q = p / (U.fs * .35);
  return p + U.melt * U.fs * vec2f(.022 * sin(q.y * 2.1 + ph + vn(q + U.seed) * 5.), .026 * sin(q.x * 1.3 - ph + vn(q * .7 + 9.) * 4.));
}
// DRIPS: narrow columns where the field is smeared downward; each grows and recedes on its own phase
fn dripLen(x: f32) -> f32 {
  let q = x / (U.fs * .11);
  let pk = ss(.58, .97, vn(vec2f(q, U.seed * 3.1)));
  let ph = vn(vec2f(q * .5 + 20., U.seed));
  let grow = .5 - .5 * cos(TAU * (U.u + ph * 2.));
  return U.drip * U.fs * .95 * pk * (.15 + .85 * grow);
}
fn field(p0: vec2f) -> f32 {
  let p = warp(p0); var d = sd(p); let L = dripLen(p.x);
  if (L > 1.) {
    var dm = -1e4;
    for (var i = 1; i <= 32; i++) {
      let s = L * f32(i) / 32.;
      let tip = ss(.45 * L, L, s);
      dm = max(dm, sd(p + vec2f(0., s)) - s * .09 + tip * L * .07);   // a neck that thins, then a bulb at the tip
    }
    d = smax(d, dm, U.fs * .04);                                      // one fillet where the drip leaves the letter
  }
  return d;
}
// height: a pillow over the field, with a slow liquid ripple on the plateau
fn hgt(p: vec2f) -> f32 {
  let d = field(p); let x = clamp(d / U.depth, 0., 1.);
  let h = U.depth * sqrt(max(0., 1. - (1. - x) * (1. - x)));
  let rip = sin(dot(p, vec2f(.6, .8)) / (U.fs * .07) - TAU * U.u * 2. + vn(p / (U.fs * .3)) * 5.);
  return h + U.depth * .035 * U.melt * rip * ss(0., U.depth * 1.5, d);
}
// the environment as seen by the surface: bright sky, a hard horizon, dark ground getting lighter
// toward the floor, two softboxes. Returns a light value (above 1 = blown highlight).
fn envL(r: vec3f) -> f32 {
  let az = atan2(r.x, r.z) + .45 * sin(TAU * U.u);
  let y = r.y + .06 * U.melt * sin(az * 3. + TAU * U.u);
  var e = select(mix(.05, .34, ss(0., .85, -y)), mix(.62, 1., ss(0., .8, y)), y > 0.);
  e *= select(1., 1. - .55 * (1. - ss(0., .07, y)), y > 0.);
  let box = ss(.10, .05, abs(az - .75)) * ss(0., .12, y) + .8 * ss(.07, .035, abs(az + 1.25)) * ss(.25, .4, y);
  return e + box * 1.1;
}
fn ramp(e: f32) -> vec3f {
  var c: vec3f;
  if (e < .5) { c = okmix(5, 2, e * 2.); } else { c = okmix(2, 4, (e - .5) * 1.9); }
  return c + vec3f(max(0., e - 1.)) * .8;
}
fn background(p: vec2f) -> vec3f {
  let u = p / U.res; let c = okmix(1, 0, ss(0., 1., u.y) * .9 + .1);
  let k = (u - .5) * vec2f(1.2, .9);
  return c * (1. - select(.28, .12, U.lab[0].x > .6) * dot(k, k));
}

@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let p = vec2f(fc.x, U.res.y - fc.y);   // gl_FragCoord: origin bottom left
  var bg = background(p);
  let d = field(p);
  let sh = ss(U.depth * 2.4, -U.depth * .6, field(p + vec2f(.35, 1.) * U.depth * 1.5));
  bg *= 1. - select(.38, .25, U.metal > .5 && U.lab[0].x < .5) * sh;
  var col = bg;
  if (d > -1.5) {
    let e = 1.25;
    let hx = hgt(p + vec2f(e, 0.)) - hgt(p - vec2f(e, 0.));
    let hy = hgt(p + vec2f(0., e)) - hgt(p - vec2f(0., e));
    let n = normalize(vec3f(-hx / (2. * e), -hy / (2. * e), 1.));
    let V = vec3f(0., 0., 1.);
    var r = reflect(-V, n);
    r = vec3f(r.xy + (p / U.res - .5) * vec2f(.5, 1.1), r.z);   // flat faces still sweep the horizon across the screen
    r = normalize(r);
    let L = envL(r);
    let g = 1. - max(n.z, 0.);
    let fr = g * g;
    let Ld = normalize(vec3f(-.45, .6, .65)); let H = normalize(Ld + V);
    let sp = pow(max(dot(n, H), 1e-9), mix(60., 420., U.gloss)) * (.6 + 1.6 * U.gloss);
    let met = U.metal > .5;
    var c: vec3f;
    if (met) { c = ramp(L) + sp * pal(4); }
    else {
      let F = .05 + .95 * g * g * g * g * g;
      c = pal(2) * (.35 + .65 * max(dot(n, Ld), 0.)) + pal(4) * L * mix(.06, 1., F) * (.6 + .8 * U.gloss) + sp * pal(4);
    }
    // thin-film iridescence, strongest at the rims
    let hh = TAU * (fr * 1.4 + L * .3 + U.u) + U.seed;
    let iri = lab2lin(vec3f(select(.62, .82, met), .14 * cos(hh), .14 * sin(hh))) * select(.4 + .9 * min(L, 1.), .5 + .6 * min(L, 1.2), met);
    c = mix(c, iri, U.iri * (.12 + .88 * fr) * select(.8, 1., met));
    // contact rim: a thin dark line where the liquid meets the ground, so the edge holds from a distance
    c *= 1. - .45 * (1. - ss(0., 2.5, d)) * U.metal;
    col = mix(bg, c, ss(-1.5, .8, d));
  }
  col += vec3f((h21(p + fract(U.t * 7.13)) - .5) * U.grain * .06);
  return vec4f(toSrgb(col), 1.);
}`;

async function pipeline(device, code, label, make) {
  const module = device.createShaderModule({ code, label });
  try {
    return await make(module);
  } catch (err) {
    const info = module.getCompilationInfo ? await module.getCompilationInfo() : null;
    const msgs = info ? info.messages.map((m) => `${m.type} ${m.lineNum}:${m.linePos} ${m.message}`).join('\n') : '';
    throw new Error(`ntl-type-chrome ${label}: ${(err && err.message) || err}${msgs ? '\n' + msgs : ''}`);
  }
}

/**
 * createChromeGpuEngine(device, { makeCanvas }) → Promise<{ render(params, tSeconds, target), measure(target), resize(W, H), destroy() }>.
 * makeCanvas(w, h) returns a 2D canvas for the layout mask. target is an rgba8unorm texture of size W×H.
 */
export async function createChromeGpuEngine(device, opts) {
  const makeCanvas = opts.makeCanvas;
  const compute = (code, label) => pipeline(device, code, label, (module) =>
    device.createComputePipelineAsync({ label, layout: 'auto', compute: { module, entryPoint: 'main' } }));
  const [pSeed, pJfa, pSdf, pMain] = await Promise.all([
    compute(SEED, 'seed'), compute(JFA, 'jump flood'), compute(SDF, 'distance'),
    pipeline(device, MAIN, 'shading', (module) => device.createRenderPipelineAsync({
      label: 'shading', layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] },
      primitive: { topology: 'triangle-list' },
    })),
  ]);
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  const uniforms = device.createBuffer({ size: 160, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
  const MAX_STEPS = 16;
  const steps = device.createBuffer({ size: 256 * MAX_STEPS, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });

  let W = 0, H = 0, maskTex, A, B, S, maskCanvas, mg, seedBG, jfaBGs, sdfBG, mainBG, finalSrc, flipped;
  const tex = (format, usage) => device.createTexture({ size: [W, H], format, usage });

  function resize(w, h) {
    w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h));
    if (w === W && h === H) return;
    [maskTex, A, B, S].forEach((x) => x && x.destroy());
    W = w; H = h;
    maskTex = tex('rgba8unorm', TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST);
    A = tex('rgba16float', TextureUsage.STORAGE_BINDING | TextureUsage.TEXTURE_BINDING);
    B = tex('rgba16float', TextureUsage.STORAGE_BINDING | TextureUsage.TEXTURE_BINDING);
    S = tex('rgba16float', TextureUsage.STORAGE_BINDING | TextureUsage.TEXTURE_BINDING);
    maskCanvas = makeCanvas(W, H); maskCanvas.width = W; maskCanvas.height = H;
    mg = maskCanvas.getContext('2d', { willReadFrequently: true });
    flipped = new Uint8Array(W * H * 4);
    const bg = (pipe, entries) => device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: entries.map((resource, binding) => ({ binding, resource })) });
    seedBG = bg(pSeed, [maskTex.createView(), A.createView()]);
    // the jump flood: the largest power of two under the long side, halving down to 1, ping-pong A↔B
    let step = 1; while (step * 2 < Math.max(W, H)) step *= 2;
    const list = []; for (; step >= 1; step >>= 1) list.push(step);
    if (list.length > MAX_STEPS) throw new Error('ntl-type-chrome: frame too large');
    device.queue.writeBuffer(steps, 0, new Int32Array(list.flatMap((s) => [s, 0, 0, 0, ...new Array(60).fill(0)])));
    let src = A, dst = B;
    jfaBGs = list.map((s, i) => {
      const g = bg(pJfa, [src.createView(), dst.createView(), { buffer: steps, offset: 256 * i, size: 16 }]);
      const x = src; src = dst; dst = x;
      return g;
    });
    finalSrc = src;
    sdfBG = bg(pSdf, [finalSrc.createView(), maskTex.createView(), S.createView()]);
    mainBG = bg(pMain, [{ buffer: uniforms }, S.createView(), sampler]);
  }

  function render(params, t, target) {
    const P = Object.assign({}, DEFAULTS, params);
    resize(P.W || W, P.H || H);
    const { fs, u } = layout(mg, P, W, H, t || 0);
    // the mask with its rows flipped, so row 0 is the bottom of the frame as in GL
    const img = mg.getImageData(0, 0, W, H).data;
    const row = W * 4;
    for (let y = 0; y < H; y++) flipped.set(img.subarray((H - 1 - y) * row, (H - y) * row), y * row);
    device.queue.writeTexture({ texture: maskTex }, flipped, { bytesPerRow: row, rowsPerImage: H }, { width: W, height: H });

    const variant = PALETTES[P.variant] ? P.variant : 'pink';
    const still = P.motion === 'still';
    const U = new Float32Array(40);
    PALETTES[variant].forEach((c, i) => U.set(oklab(c), i * 4));
    U.set([W, H, t || 0, still ? 0.3 : u,
      (P.seed * 1.618) % 97, (0.03 + 0.14 * P.depth) * fs, P.drip, P.melt,
      P.iri, P.gloss, P.grain, fs,
      METAL[variant], 0, 0, 0], 24);
    device.queue.writeBuffer(uniforms, 0, U);

    const gx = Math.ceil(W / 8), gy = Math.ceil(H / 8);
    const enc = device.createCommandEncoder({ label: 'ntl-type-chrome' });
    const cp = enc.beginComputePass();
    cp.setPipeline(pSeed); cp.setBindGroup(0, seedBG); cp.dispatchWorkgroups(gx, gy);
    cp.setPipeline(pJfa);
    for (const g of jfaBGs) { cp.setBindGroup(0, g); cp.dispatchWorkgroups(gx, gy); }
    cp.setPipeline(pSdf); cp.setBindGroup(0, sdfBG); cp.dispatchWorkgroups(gx, gy);
    cp.end();
    const rp = enc.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
    rp.setPipeline(pMain); rp.setBindGroup(0, mainBG); rp.draw(3); rp.end();
    device.queue.submit([enc.finish()]);
    return { fs, u, W, H };
  }

  /**
   * The street test: mean relative luminance inside the letters and of the ground around them, and their
   * contrast ratio (WCAG formula). target needs COPY_SRC. The output is top-down, like the mask canvas.
   */
  async function measure(target) {
    const bpr = Math.ceil((W * 4) / 256) * 256;
    const buf = device.createBuffer({ size: bpr * H, usage: BufferUsage.COPY_DST | BufferUsage.MAP_READ });
    const enc = device.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: target }, { buffer: buf, bytesPerRow: bpr, rowsPerImage: H }, { width: W, height: H });
    device.queue.submit([enc.finish()]);
    await buf.mapAsync(1 /* GPUMapMode.READ */);
    const px = new Uint8Array(buf.getMappedRange().slice(0));
    buf.unmap(); buf.destroy();
    const m = mg.getImageData(0, 0, W, H).data;
    const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    let si = 0, ni = 0, so = 0, no = 0;
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
      const mi = (y * W + x) * 4, gi = y * bpr + x * 4;
      const Y = 0.2126 * lin(px[gi]) + 0.7152 * lin(px[gi + 1]) + 0.0722 * lin(px[gi + 2]);
      if (m[mi] > 200) { si += Y; ni++; } else if (m[mi] < 10) { so += Y; no++; }
    }
    const a = si / Math.max(1, ni), b = so / Math.max(1, no);
    return { letter: a, ground: b, contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
  }

  function destroy() {
    [maskTex, A, B, S, uniforms, steps].forEach((x) => x && x.destroy());
    maskTex = A = B = S = null; W = H = 0;
  }

  return { render, measure, resize, destroy };
}
