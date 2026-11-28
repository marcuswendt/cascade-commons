// ntl-colour-flood GPU engine: the WebGPU (WGSL) port of engine.js, so the node renders headless in
// `cascade run` through Dawn as well as in Studio. Same two looks (contour, capsule), same maths, one
// full-screen pass per look, no textures. The palettes, states and defaults stay in engine.js (the
// WebGL2 engine there is what the live sketch artifact still shares).
// Coordinates follow GL: the fragment shaders rebuild gl_FragCoord (origin bottom left) from the WebGPU
// position so the WGSL reads like the GLSL it replaces.
import { BufferUsage } from 'cascade/gpu';
import { LOOKS, CONTOUR_FIELD, PALETTES, DEFAULTS } from './engine.js';

function oklab([L, C, h]) { const r = (h * Math.PI) / 180; return [L, C * Math.cos(r), C * Math.sin(r)]; }

const COMMON = /* wgsl */ `
struct Uni {
  res: vec2f, t: f32, period: f32,
  speed: f32, morph: f32, disp: f32, bloom: f32,
  flow: f32, rim: f32, seed: f32, palF: f32,
  fieldLab: array<vec4f, 7>,
  pal: array<vec4f, 40>,
};
@group(0) @binding(0) var<uniform> U: Uni;
const TAU = 6.2831853;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  var P = array<vec2f, 3>(vec2f(-1., -1.), vec2f(3., -1.), vec2f(-1., 3.));
  return vec4f(P[i], 0., 1.);
}

// GLSL smoothstep, reversed edges included
fn ss(e0: f32, e1: f32, x: f32) -> f32 { let t = clamp((x - e0) / (e1 - e0), 0., 1.); return t * t * (3. - 2. * t); }
fn h11(p0: f32) -> f32 { var p = fract(p0 * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
fn h21v(p: vec2f) -> vec2f {
  var q = fract(p.xyx * vec3f(.1031, .1030, .0973));
  q += vec3f(dot(q, q.yzx + 33.33));
  return fract((q.xx + q.yz) * q.zy);
}
fn vn(p: vec2f) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3. - 2. * f);
  let a = h21v(i).x; let b = h21v(i + vec2f(1., 0.)).x; let c = h21v(i + vec2f(0., 1.)).x; let d = h21v(i + vec2f(1., 1.)).x;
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
fn toSrgb(c0: vec3f) -> vec3f {
  let c = clamp(c0, vec3f(0.), vec3f(1.));
  return select(12.92 * c, 1.055 * pow(max(c, vec3f(1e-9)), vec3f(1. / 2.4)) - .055, c >= vec3f(.0031308));
}
// loop phase: u in [0,1) over the period, so every motion closes on itself
fn loopU() -> f32 { return fract(U.t / max(.001, U.period)); }
fn fld3(i: i32) -> vec3f { return U.fieldLab[i].xyz; }
`;

// CONTOUR: fourteen seeded beats around the loop, eased from one to the next
const CONTOUR = /* wgsl */ `
const NB = 14;
struct Beat { n: f32, ax: f32, ay: f32, r: f32, r2: f32, ox: f32, oy: f32, pol: f32, w2: f32 };
fn beat(i: i32) -> Beat {
  let s = U.seed * 7.31 + f32(i) * 13.17;
  var b: Beat;
  let e = h11(s + 1.);
  b.n = mix(2., mix(.7, 5., e), clamp(U.morph, 0., 1.));
  let asp = mix(1., mix(.45, 1.8, h11(s + 2.)), clamp(U.morph, 0., 1.));
  b.ax = sqrt(asp); b.ay = 1. / sqrt(asp);
  let r = h11(s + 3.);
  b.r = select(.13 + (r - .16) * .4, .05 + r * .4, r < .16);
  b.r2 = .1 + .2 * h11(s + 6.);
  let k = h11(s + 4.);
  b.ox = select(.5, 0., k < .6);
  b.oy = select(0., .5, k > .35 && k < .85);
  b.pol = select(0., 1., h11(s + 5.) < .8);
  var vis: f32;
  if (b.ox + b.oy < .1) { vis = ss(.06, .15, b.r); }
  else if (b.ox + b.oy < .9) { vis = ss(.1, .2, b.r); }
  else { vis = ss(.2, .32, b.r); }
  b.w2 = 1. - vis;
  return b;
}
fn sePow(q0: vec2f, n: f32) -> f32 { let q = abs(q0) + 1e-5; return pow(pow(q.x, n) + pow(q.y, n), 1. / n); }
fn fld(p: vec2f, a: Beat, b: Beat, k: f32, shift: vec2f) -> f32 {
  let n = mix(a.n, b.n, k); let ax = mix(a.ax, b.ax, k); let ay = mix(a.ay, b.ay, k);
  let off = mix(vec2f(a.ox, a.oy), vec2f(b.ox, b.oy), k) + shift;
  var q = p - off; let cell = floor(q + .5); q -= cell;
  var d = 1e9;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = q - vec2f(f32(i), f32(j));
      d = min(d, sePow(c / vec2f(ax, ay), n) * min(ax, ay));
    }
  }
  return d;
}
fn sc(x: f32, w: f32, bg: vec3f, lineAmt: f32) -> vec3f {
  let warm = lab2lin(mix(fld3(2), mix(fld3(0), fld3(1), .5), ss(0., .16, x)));
  let c = max(-x, 0.);
  let cool = lab2lin(mix(mix(fld3(3), fld3(4), ss(0., .035, c)), fld3(0), ss(.03, .17, c)));
  var col = mix(cool, warm, ss(-.6 * w, .6 * w, x));
  col = mix(col, bg, ss(.1, .24, abs(x)));
  let line = exp(-(x * x) / (w * w));
  return mix(col, vec3f(1.), line * lineAmt);
}
fn spl(x: f32, off: f32, w: f32, bg: vec3f, la: f32) -> vec3f {
  return vec3f(sc(x, w, bg, la).r, sc(x - .5 * off, w, bg, la).g, sc(x + off, w, bg, la).b);
}
// returns the family's colour in rgb and its signed distance in w
fn ring(p: vec2f, a: Beat, b: Beat, k: f32, shift: vec2f, r: f32, pol: f32, bg: vec3f, T: f32, m: f32) -> vec4f {
  let f = fld(p, a, b, k, shift);
  let e = 1.5 / m;
  let fx1 = fld(p + vec2f(e, 0.), a, b, k, shift); let fx0 = fld(p - vec2f(e, 0.), a, b, k, shift);
  let fy1 = fld(p + vec2f(0., e), a, b, k, shift); let fy0 = fld(p - vec2f(0., e), a, b, k, shift);
  let g = max(max(length(vec2f(fx1 - f, fy1 - f)), length(vec2f(f - fx0, f - fy0))) / e, .25);
  let curv = abs(fx1 + fx0 + fy1 + fy0 - 4. * f) / (e * e) / g;
  let d = (f - r) / g;
  let w = .0042 * U.rim;
  let la = ss(160., 70., curv);
  var q = p - mix(vec2f(a.ox, a.oy), vec2f(b.ox, b.oy), k) - shift; q -= floor(q + .5);
  let along = atan2(q.y, q.x);
  var off = U.disp * w * (1.3 + .6 * sin(3. * along + T) + .4 * sin(5. * along - 2. * T)) * (.7 + .8 * clamp(curv * .06, 0., 1.5));
  off = max(off, .4 * w * U.disp);
  return vec4f(mix(spl(d, off, w, bg, la), spl(-d, off, w, bg, la), pol), d);
}
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let frag = vec2f(fc.x, U.res.y - fc.y);   // gl_FragCoord: origin bottom left
  let m = min(U.res.x, U.res.y);
  let p = (frag - .5 * U.res) / m;
  let M = max(2., floor(f32(NB) * U.speed + .5));
  let u = loopU() * M;
  let fi = floor(u); var k = fract(u);
  k = ss(.1, .95, k); k = k * k * (3. - 2. * k);
  let i0 = i32(fi - M * floor(fi / M)); let i1 = i32((fi + 1.) - M * floor((fi + 1.) / M));
  let a = beat(i0); let b = beat(i1);
  let T = TAU * loopU();
  let bg = lab2lin(mix(fld3(0), fld3(1), .5 + .5 * sin(p.x * 2.3 + p.y * 1.7 + T)));
  let pol = mix(a.pol, b.pol, ss(.35, .65, k));
  let r = max(mix(a.r, b.r, k), .002); let r2 = mix(a.r2, b.r2, k);
  let o1 = ring(p, a, b, k, vec2f(0.), r, pol, bg, T, m);
  let o2 = ring(p, a, b, k, vec2f(.5), r2, pol, bg, T + 1.7, m);
  let d1 = o1.w;
  var col = bg + (o1.rgb - bg) + (o2.rgb - bg) * mix(a.w2, b.w2, k);
  let depth = clamp(-d1 / r, 0., 1.);
  let small = ss(.2, .06, r) * U.bloom;
  let core = lab2lin(mix(fld3(5), fld3(6), ss(.4, 1., depth)));
  col = mix(col, core, small * ss(.08, .5, depth) * select(0., 1., d1 <= 0.) * .9);
  return vec4f(toSrgb(col), 1.);
}`;

// CAPSULE: nested stadia, one flowing field, a gradient map that holds each palette then turns
const CAPSULE = /* wgsl */ `
fn sdCap(p0: vec2f, h: f32, r: f32) -> f32 { var p = p0; p.y -= clamp(p.y, -h, h); return length(p) - r; }
fn pl(i: i32) -> vec3f { return U.pal[i].xyz; }
fn gmap(v0: f32) -> vec3f {
  let i0 = i32(floor(U.palF)) % 8; let i1 = (i0 + 1) % 8; let k = ss(.55, 1., fract(U.palF));
  let v = clamp(v0, 0., 1.) * 4.; let j = min(i32(floor(v)), 3); let f = ss(0., 1., v - f32(j));
  let a = mix(pl(i0 * 5 + j), pl(i0 * 5 + j + 1), f); let b = mix(pl(i1 * 5 + j), pl(i1 * 5 + j + 1), f);
  return lab2lin(mix(a, b, k));
}
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let frag = vec2f(fc.x, U.res.y - fc.y);   // gl_FragCoord: origin bottom left
  let p = (frag - .5 * U.res) / U.res.y;    // height = 1
  let ar = U.res.x / U.res.y;
  let R0 = min(.25, .45 * ar); let H0 = .479 - R0; let R1 = R0 * .49; let H1 = .354 - R1;
  let dO = sdCap(p, H0, R0); let dI = sdCap(p, H1, R1);
  let px = 1. / U.res.y;
  let Uu = loopU(); let T = TAU * Uu * max(1., floor(U.speed + .5));
  let q = p / vec2f(R0, .48);
  let f1 = dot(q, vec2f(cos(T + 1.2), sin(T + 1.2)));
  let f2 = dot(q, vec2f(cos(-T * .5 + .7), sin(-T * .5 + .7)));
  let fl = vec2f(cos(T), sin(T)) * .35;
  let nz = vn(p * 3.2 + fl + U.seed) - .5;
  let base = .54 + .46 * U.flow * f1 + .12 * U.flow * f2 + .22 * nz * U.flow;
  let tRing = clamp(dI / (R0 - R1 + 1e-4), 0., 1.);
  let vRing = base + .10 * (tRing - .5);
  let ax = clamp(-dI / R1, 0., 1.);
  var vIn = base - .22 + .30 * ax - .14 * (1. - ax) * f1;
  let cx = p.x / .0045;
  let crease = exp(-(cx * cx)) * ss(-H1 - R1 * .4, -H1 + R1, p.y) * ss(H1 + R1 * .5, H1 - R1 * .6, p.y) * .07;
  vIn += crease;
  var cRing = gmap(vRing); var cIn = gmap(vIn);
  let occl = 1. - .35 * exp(-max(-dI, 0.) / .018);
  cIn *= occl;
  cRing *= 1. - .22 * exp(-max(dI, 0.) / .01);
  let n = normalize(vec2f(sdCap(p + vec2f(px, 0.), H0, R0) - dO, sdCap(p + vec2f(0., px), H0, R0) - dO) + 1e-6);
  let rim = ss(-.035, 0., dO) * max(0., dot(n, normalize(vec2f(.7, .7))));
  cRing += rim * .18 * gmap(1.);
  var col = mix(cRing, cIn, ss(px, -px, dI));
  let gr = (h21v(frag + fract(U.t) * 91.).x - .5) / 255. * 2.;
  col = mix(vec3f(0.), col, ss(px, -px, dO));
  return vec4f(toSrgb(col) + gr, 1.);
}`;

async function pipeline(device, code, label) {
  const module = device.createShaderModule({ code, label });
  try {
    return await device.createRenderPipelineAsync({
      label, layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] },
      primitive: { topology: 'triangle-list' },
    });
  } catch (err) {
    const info = module.getCompilationInfo ? await module.getCompilationInfo() : null;
    const msgs = info ? info.messages.map((m) => `${m.type} ${m.lineNum}:${m.linePos} ${m.message}`).join('\n') : '';
    throw new Error(`ntl-colour-flood ${label}: ${(err && err.message) || err}${msgs ? '\n' + msgs : ''}`);
  }
}

/**
 * createColourFloodGpuEngine(device) → Promise<{ render(params, tSeconds, target), destroy() }>.
 * target is an rgba8unorm texture of size W×H (render attachment).
 */
export async function createColourFloodGpuEngine(device) {
  const [pContour, pCapsule] = await Promise.all([
    pipeline(device, COMMON + CONTOUR, 'contour'),
    pipeline(device, COMMON + CAPSULE, 'capsule'),
  ]);
  const uniforms = device.createBuffer({ size: 800, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
  const mk = (pipe) => device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uniforms } }] });
  const bgs = { contour: mk(pContour), capsule: mk(pCapsule) };
  const pipes = { contour: pContour, capsule: pCapsule };
  const pad4 = (arr) => { const out = []; for (let i = 0; i < arr.length; i += 3) out.push(arr[i], arr[i + 1], arr[i + 2], 0); return out; };
  const fieldLab = pad4(CONTOUR_FIELD.flatMap(oklab));
  const palLab = pad4(PALETTES.flatMap((p) => p.c.flatMap(oklab)));

  function render(params, t, target) {
    const P = Object.assign({}, DEFAULTS, params);
    const W = Math.max(16, Math.round(P.W || target.width)), H = Math.max(16, Math.round(P.H || target.height));
    const look = LOOKS.includes(P.look) ? P.look : 'contour';
    const time = t || 0;
    const u = ((time / Math.max(0.001, P.period)) % 1 + 1) % 1;
    const palF = P.cycle ? (Number(P.palette) + u * PALETTES.length) % PALETTES.length : Number(P.palette) % PALETTES.length;
    const U = new Float32Array(200);
    U.set([W, H, time, P.period, P.speed, P.morph, P.dispersion, P.bloom, P.flow, P.rim, P.seed, palF], 0);
    U.set(fieldLab, 12);
    U.set(palLab, 40);
    device.queue.writeBuffer(uniforms, 0, U);
    const enc = device.createCommandEncoder({ label: 'ntl-colour-flood' });
    const rp = enc.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
    rp.setPipeline(pipes[look]); rp.setBindGroup(0, bgs[look]); rp.draw(3); rp.end();
    device.queue.submit([enc.finish()]);
    return { W, H, look };
  }

  function destroy() { uniforms.destroy(); }
  return { render, destroy };
}
