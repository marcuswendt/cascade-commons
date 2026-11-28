// ntl-type GPU engine: the WebGPU (WGSL) port of engine.js, so the node renders headless in `cascade run`
// through Dawn as well as in Studio. Same pipeline: the CPU lays the words out into a mask (layout in
// engine.js, run on a 2D canvas by the node), then seed, jump flood, signed distance and one shading pass
// on the GPU. Palettes, fonts, defaults and layout stay in engine.js (the WebGL2 engine there is what the
// live sketch artifact still shares).
// Coordinates follow GL: the shaders rebuild gl_FragCoord (origin bottom left) from the WebGPU position, and
// every texel read flips y, so the WGSL reads like the GLSL it replaces.
import { BufferUsage, TextureUsage } from 'cascade/gpu';
import { PALETTES, MODES, SURFACES, MATERIALS, DEFAULTS } from './engine.js';

function oklab([L, C, h]) { const r = (h * Math.PI) / 180; return [L, C * Math.cos(r), C * Math.sin(r)]; }
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (x) => x * x * (3 - 2 * x);

const COMMON = /* wgsl */ `
struct Uni {
  res: vec2f, t: f32, seed: f32,
  depth: f32, burst: f32, build: f32, trail: f32,
  curl: f32, angle: f32, gloss: f32, grain: f32,
  fsz: f32, mode: i32, surf: i32, matl: i32,
  step: i32,
  lab: array<vec4f, 6>,
};
@group(0) @binding(0) var<uniform> U: Uni;

@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  var P = array<vec2f, 3>(vec2f(-1., -1.), vec2f(3., -1.), vec2f(-1., 3.));
  return vec4f(P[i], 0., 1.);
}
// GL pixel index (origin bottom left) to a texel read
fn ld(tex: texture_2d<f32>, q: vec2i) -> vec4f { return textureLoad(tex, vec2i(q.x, i32(U.res.y) - 1 - q.y), 0); }
fn glFrag(fc: vec4f) -> vec2f { return vec2f(fc.x, U.res.y - fc.y); }
`;

const SEED = /* wgsl */ `
@group(0) @binding(1) var uMask: texture_2d<f32>;
fn m(q0: vec2i) -> f32 { let q = clamp(q0, vec2i(0), vec2i(U.res) - vec2i(1)); return ld(uMask, q).r; }
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let p = vec2i(glFrag(fc));
  let a = m(p) >= .5;
  let b = ((m(p + vec2i(1, 0)) >= .5) != a) || ((m(p - vec2i(1, 0)) >= .5) != a) || ((m(p + vec2i(0, 1)) >= .5) != a) || ((m(p - vec2i(0, 1)) >= .5) != a);
  if (b) { return vec4f(glFrag(fc), 0., 1.); }
  return vec4f(-1e4, -1e4, 0., 0.);
}`;

const JFA = /* wgsl */ `
@group(0) @binding(1) var uSrc: texture_2d<f32>;
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let p = glFrag(fc); let ip = vec2i(p); let sz = vec2i(U.res);
  var best = vec2f(-1e4); var bd = 1e20;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let q = ip + vec2i(x, y) * U.step;
      if (any(q < vec2i(0)) || any(q >= sz)) { continue; }
      let s = ld(uSrc, q).xy;
      if (s.x < -1e3) { continue; }
      let d = s - p; let dd = dot(d, d);
      if (dd < bd) { bd = dd; best = s; }
    }
  }
  return vec4f(best, 0., 1.);
}`;

const SDF = /* wgsl */ `
@group(0) @binding(1) var uSrc: texture_2d<f32>;
@group(0) @binding(2) var uMask: texture_2d<f32>;
@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let p = glFrag(fc); let ip = vec2i(p);
  let s = ld(uSrc, ip).xy; let m = ld(uMask, ip).r;
  var d = 2000.;
  if (s.x >= -1e3) { d = length(s - p); }
  return vec4f(select(-(d + (.5 - m)), d + (m - .5), m >= .5), 0., 0., 1.);
}`;

const MAIN = /* wgsl */ `
@group(0) @binding(1) var uSdf: texture_2d<f32>;
@group(0) @binding(2) var uMask: texture_2d<f32>;
@group(0) @binding(3) var smp: sampler;

fn ss(e0: f32, e1: f32, x: f32) -> f32 { let t = clamp((x - e0) / (e1 - e0), 0., 1.); return t * t * (3. - 2. * t); }
fn h21(p0: vec2f) -> f32 { var p = fract(p0 * vec2f(123.34, 456.21)); p += vec2f(dot(p, p + 45.32)); return fract(p.x * p.y); }
fn h22(p: vec2f) -> vec2f { let a = h21(p); return vec2f(a, h21(p + a * 17.13 + 3.1)); }
fn vn(p: vec2f) -> f32 {
  let i = floor(p); var f = fract(p); f = f * f * (3. - 2. * f);
  let a = h21(i); let b = h21(i + vec2f(1., 0.)); let c = h21(i + vec2f(0., 1.)); let d = h21(i + vec2f(1., 1.));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
fn fbm(p0: vec2f) -> f32 { var p = p0; var s = 0.; var a = .5; for (var i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + vec2f(1.7, 9.2); a *= .5; } return s; }
fn lab2lin(c: vec3f) -> vec3f {
  var l = c.x + .3963377774 * c.y + .2158037573 * c.z;
  var m = c.x - .1055613458 * c.y - .0638541728 * c.z;
  var s = c.x - .0894841775 * c.y - 1.291485548 * c.z;
  l = l * l * l; m = m * m * m; s = s * s * s;
  return vec3f(4.0767416621 * l - 3.3077115913 * m + .2309699292 * s,
               -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s,
               -.0041960863 * l - .7034186147 * m + 1.707614701 * s);
}
fn lab(i: i32) -> vec3f { return U.lab[i].xyz; }
fn okmix(i: i32, j: i32, t: f32) -> vec3f { return lab2lin(mix(lab(i), lab(j), clamp(t, 0., 1.))); }
fn pal(i: i32) -> vec3f { return lab2lin(lab(i)); }
fn toSrgb(c0: vec3f) -> vec3f {
  let c = clamp(c0, vec3f(0.), vec3f(1.));
  return select(12.92 * c, 1.055 * pow(max(c, vec3f(1e-9)), vec3f(1. / 2.4)) - .055, c >= vec3f(.0031308));
}
fn sd(p: vec2f) -> f32 { return textureSampleLevel(uSdf, smp, vec2f(p.x / U.res.x, 1. - p.y / U.res.y), 0.).r; }
fn gid(p: vec2f) -> i32 {
  let m = ld(uMask, vec2i(clamp(p, vec2f(0.), U.res - vec2f(1.))));
  if (m.r > .02) { return i32(floor(clamp(m.g / m.r, 0., .999) * 8.)) % 8; }
  return 0;
}
fn glyphLab(g: i32) -> vec3f { return lab(2 + g % 3); }
fn background(p: vec2f) -> vec3f { let u = p / U.res; let n = fbm(u * vec2f(2., 3.) + U.seed * .37 + U.t * .03); return okmix(0, 1, u.y * .9 + (n - .5) * .5); }
const LIGHT = vec3f(-.45, .55, .7);

// INFLATED: a balloon profile over the distance field, glossy, with a cast shadow
fn hgt(p: vec2f) -> f32 { let x = clamp(sd(p) / U.depth, 0., 1.); return U.depth * sqrt(max(0., 1. - (1. - x) * (1. - x))); }
fn inflated(p: vec2f) -> vec3f {
  var bg = background(p); let d = sd(p);
  let sh = ss(U.depth * 1.1, -U.depth * .4, sd(p + vec2f(-.45, .6) * U.depth)); bg *= 1. - .5 * sh;
  if (d <= -1.) { return bg; }
  let hx = hgt(p + vec2f(1., 0.)) - hgt(p - vec2f(1., 0.)); let hy = hgt(p + vec2f(0., 1.)) - hgt(p - vec2f(0., 1.));
  let n = normalize(vec3f(-hx * .5, -hy * .5, 1.)); let L = normalize(LIGHT); let V = vec3f(0., 0., 1.); let H = normalize(L + V);
  let base = lab2lin(glyphLab(gid(p)));
  let df = max(dot(n, L), 0.);
  let sp = pow(max(dot(n, H), 0.), mix(14., 160., U.gloss)) * (.2 + 1.4 * U.gloss);
  let r = reflect(-V, n); let fr = pow(1. - max(n.z, 0.), 2.2);
  let bx = ss(.08, .0, abs(r.x + .35)) * ss(-.1, .3, r.y);
  let env = okmix(0, 1, r.y * .5 + .5);
  let col = base * (.24 + .82 * df) + env * fr * .55 + vec3f(sp) + vec3f(bx) * U.gloss * .5;
  return mix(bg, col, ss(-1., 1., d));
}

// EXTRUDED: stepped 2.5D extrusion, the front cut into shards that fly along the motion path
fn shard(p: vec2f) -> vec2f {
  let cs = U.fsz * .32; let g = floor(p / cs); let f = fract(p / cs); var md = 1e9; var mc = g;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let o = vec2f(f32(x), f32(y)); let c = o + h22(g + o + U.seed); let dd = dot(c - f, c - f);
      if (dd < md) { md = dd; mc = g + o; }
    }
  }
  let h = h22(mc * 1.7 + U.seed * 2.3);
  let dir = normalize(vec2f(1., .3) + (h - .5) * 1.5);
  return dir * U.burst * U.fsz * (.3 + 1.7 * h.x * h.x) * (.4 + (mc.x * cs) / U.res.x);
}
fn extruded(p: vec2f) -> vec3f {
  let bg = background(p);
  var q = p; if (U.burst > .001) { q = p - shard(p); }
  let a = U.angle; let e = vec2f(cos(a), sin(a));
  let len = U.depth * U.build; let N = 72; let st = len / f32(N);
  let d0 = sd(q);
  var col = bg; var hit = false;
  for (var k = N; k >= 1; k--) { // back to front, nearest wins
    let qk = q - e * st * f32(k); let dk = sd(qk);
    if (dk > 0.) {
      let t = f32(k) / f32(N); let tb = floor(t * 6.) / 6.;
      let gr = vec2f(sd(qk + vec2f(1., 0.)) - sd(qk - vec2f(1., 0.)), sd(qk + vec2f(0., 1.)) - sd(qk - vec2f(0., 1.)));
      let lit = .62 + .38 * dot(normalize(gr + vec2f(1e-5)), normalize(vec2f(.6, -.8)));
      col = okmix(3, 5, tb) * lit; hit = true;
    }
  }
  if (!hit) { let sh = ss(U.fsz * .2, -U.fsz * .05, sd(q - e * len * .6)); col = bg * (1. - .35 * sh); }
  var front = lab2lin(glyphLab(gid(q))) * (.92 + .12 * (q.y / U.res.y));
  front = mix(front, vec3f(1.), .35 * ss(1.8, .4, d0) * step(0., d0));
  return mix(col, front, ss(-.8, .8, d0));
}

// ENERGY: trace back along a flow field; the letters leave light trails behind them
fn flow(p: vec2f) -> vec2f { let a = U.angle + 3.14159 + (vn(p / (U.fsz * 1.1) + vec2f(U.t * .25, U.seed)) - .5) * 3. * U.curl; return vec2f(cos(a), sin(a)); }
fn energy(p: vec2f) -> vec3f {
  let bg = pal(5) * (.55 + .5 * fbm(p / U.res * 3. + U.seed));
  var acc = vec3f(0.); var q = p; let st = U.trail / 48.;
  for (var i = 0; i < 48; i++) {
    q += flow(q) * st; let m = ss(-1.5, 1.5, sd(q)); let t = f32(i) / 47.; let w = (1. - t) * (1. - t);
    var c: vec3f;
    if (t < .5) { c = okmix(2, 3, t * 2.); } else { c = okmix(3, 4, (t - .5) * 2.); }
    acc += c * m * w;
  }
  acc *= 3. / 48. * 1.3;
  let d = sd(p); let core = ss(-1., 1., d);
  let glow = exp(-max(-d, 0.) / (U.fsz * .025)) * (1. - core);
  var col = bg + acc + pal(2) * glow * .3;
  col = 1. - exp(-col * 1.2);
  let hot = mix(pal(2), vec3f(1.), .12 + .25 * ss(U.fsz * .02, 0., abs(d - U.fsz * .03)));
  return mix(col, hot, core);
}

// HANDMADE surfaces
fn tiles(p: vec2f) -> vec3f {
  let cs = max(5., U.depth); let g = floor(p / cs); let f = fract(p / cs);
  let inT = sd((g + .5) * cs) > 0.; let gi = gid((g + .5) * cs);
  var lb = lab(0); if (inT) { lb = glyphLab(gi); } lb.x += (h21(g + U.seed) - .5) * .05;
  let e = min(f, 1. - f); let gw = .055;
  if (min(e.x, e.y) < gw) { return okmix(0, 5, .4) * (.8 + .25 * vn(p * .4)); }
  let b = smoothstep(vec2f(gw), vec2f(gw + .14), e);
  let n = normalize(vec3f(select(1., -1., f.x < .5) * (1. - b.x) * .9, select(1., -1., f.y < .5) * (1. - b.y) * .9, 1.));
  let L = normalize(LIGHT); let df = max(dot(n, L), 0.);
  let sp = pow(max(dot(n, normalize(L + vec3f(0., 0., 1.))), 0.), 70.) * (.15 + .9 * U.gloss);
  let dirt = fbm(p / cs * .6 + U.seed) * .16;
  return lab2lin(lb) * (.5 + .55 * df) * (1. - dirt) + sp;
}
fn poster(p: vec2f) -> vec3f {
  let sz = U.fsz * vec2f(1.7, 2.3); let c = floor((p + h21(vec2f(floor(p.y / sz.y), U.seed)) * sz.x) / sz);
  let hh = h21(c + U.seed); let paper = okmix(0, 1, hh * .5);
  let wp = p / (U.fsz * .3) + U.seed * 2.; let w0 = fbm(wp); let wg = vec2f(fbm(wp + vec2f(.08, 0.)) - w0, fbm(wp + vec2f(0., .08)) - w0);
  let lit = 1. + dot(wg, vec2f(-.6, .8)) * 6.;
  let rough = (fbm(p / (U.fsz * .07) + 11.) - .5) * U.fsz * .06;
  let d = sd(p) + rough;
  let d2 = sd(p + vec2f(U.fsz * .035, -U.fsz * .022)) + rough;
  let ang = .26; let R = mat2x2f(cos(ang), -sin(ang), sin(ang), cos(ang)); let ds = max(4., U.fsz * .045);
  let hc = fract(R * p / ds) - .5; let tone = .35 + .55 * (1. - p.y / U.res.y); let dot1 = step(length(hc), sqrt(tone) * .6);
  var col = paper;
  col *= mix(vec3f(1.), pal(3), step(0., d2) * .92);
  col *= mix(vec3f(1.), pal(5), step(0., d) * dot1);
  return col * lit;
}
fn signw(p: vec2f) -> vec3f {
  let wob = (vec2f(vn(p / (U.fsz * .5) + U.seed), vn(p / (U.fsz * .5) + U.seed + 5.)) - .5) * U.fsz * .025;
  let d = sd(p + wob); let ow = U.fsz * .05; let so = U.fsz * .075;
  var col = pal(5) * (.8 + .35 * fbm(vec2f(p.x / (U.fsz * 3.), p.y / (U.fsz * .04)) + U.seed));
  let dsh = sd(p + wob + vec2f(-so, so));
  col = mix(col, pal(3) * .6, ss(-.7, .7, dsh + ow));
  col = mix(col, pal(0), ss(-.7, .7, d + ow));
  let s = fbm(vec2f(p.x * .015, p.y * .003) + U.seed); let sheen = .5 + .5 * sin((p.x + p.y) / (U.fsz * .7) - U.t * .8);
  var leaf = lab(4); leaf.x = clamp(leaf.x + (s * sheen - .3) * .4, 0., 1.);
  col = mix(col, lab2lin(leaf), ss(-.7, .7, d));
  let pn = ss(.9, 0., abs(d - U.fsz * .07) - U.fsz * .006);
  return mix(col, pal(2), pn * step(U.fsz * .04, d));
}
fn chalk(p: vec2f) -> vec3f {
  var board = okmix(5, 1, .12) * (.85 + .25 * fbm(p / U.fsz * 2. + U.seed));
  let d = sd(p + (vec2f(vn(p * .05), vn(p * .05 + 3.)) - .5) * U.fsz * .03);
  let grain = vn(p * .9 + U.seed * 13.) * .6 + vn(p * .23) * .4;
  let stroke = ss(-U.fsz * .02, U.fsz * .02, d);
  let streak = vn(vec2f(p.x * .6, p.y * .04) + U.seed * 7.) * .5 + grain * .5;
  let cov = step(1. - stroke * .7, streak);
  let c = pal(2 + gid(p) % 3) * .9;
  board += c * .03 * ss(-U.fsz * .2, 0., d);
  return mix(board, c, cov * stroke);
}

// MATERIAL: tactile objects under a soft studio key. 0 chocolate, 1 terry towel, 2 clay, 3 ribbed chrome, 4 crunch
fn vor(p: vec2f) -> f32 {
  let g = floor(p); let f = fract(p); var md = 8.;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { let o = vec2f(f32(x), f32(y)); let r = o + h22(g + o + U.seed) - f; md = min(md, dot(r, r)); } }
  return sqrt(md);
}
fn fuzz(p: vec2f) -> f32 { if (U.matl == 1) { return (vn(p / (U.fsz * .006)) * .7 + vn(p / (U.fsz * .02)) * .3 - .5) * U.fsz * .035; } return 0.; }
fn mh(p: vec2f) -> f32 {
  let d = sd(p) + fuzz(p); let D = U.depth; let x = clamp(d / D, 0., 1.);
  var h = D * sqrt(max(0., 1. - (1. - x) * (1. - x)));
  if (U.matl == 0) { let y = clamp(d / (D * .55), 0., 1.); h = D * .55 * y * y * (3. - 2. * y); h -= D * .07 * ss(U.fsz * .014, 0., abs(d - D * .9)); h += (vn(p / (U.fsz * .25)) - .5) * D * .03; }
  else if (U.matl == 1) { h += (vn(p / (U.fsz * .005)) * .6 + vn(p / (U.fsz * .013) + 3.) * .4) * D * .22 * ss(-D * .1, D * .2, d); }
  else if (U.matl == 2) { let f = fbm(p / (U.fsz * .18) + U.seed); h += (f - .5) * D * .35 + sin(f * 90.) * D * .012; }
  else if (U.matl == 3) { h += sin(d / (U.fsz * .032) * 6.2832) * D * .06 * ss(0., D * .25, d); }
  else { let v = vor(p / (U.fsz * .04)); h -= ss(.32, .05, v) * D * .16 * step(0., d); h += (vn(p / (U.fsz * .008)) - .5) * D * .06; }
  return h;
}
fn matBase(g: i32) -> vec3f {
  if (U.matl == 0) {
    var c = array<vec3f, 3>(vec3f(.36, .045, 45.), vec3f(.27, .035, 40.), vec3f(.88, .035, 85.));
    let k = c[g % 3]; let r = radians(k.z);
    return lab2lin(vec3f(k.x, k.y * cos(r), k.y * sin(r)));
  }
  if (U.matl == 4) { let k = mix(glyphLab(g), vec3f(.84, .02, .06), .55); return lab2lin(k); }
  return lab2lin(glyphLab(g));
}
fn studioEnv(r: vec3f) -> vec3f {
  let bx = ss(.16, .02, abs(r.x + .4)) * ss(-.3, .3, r.y) + .8 * ss(.1, .0, abs(r.x - .5)) * ss(-.1, .4, r.y);
  let sweep = mix(.02, .45, ss(-.6, .9, r.y)) + .25 * ss(.2, .9, r.x * r.x + r.y * r.y);
  return mix(vec3f(sweep), okmix(0, 1, r.y * .5 + .5), .35) + vec3f(bx) * 1.8;
}
fn material(p: vec2f) -> vec3f {
  let u = p / U.res; var bg = background(p) * (1. - .45 * length((u - vec2f(.5, .55)) * vec2f(1., 1.3)));
  let d = sd(p) + fuzz(p); let D = U.depth;
  let sh = ss(D * 2.2, -D * .6, sd(p + vec2f(-.3, .75) * D * 1.4)); let ao = ss(D * .7, -D * .1, sd(p));
  bg *= 1. - .6 * sh - .25 * ao;
  if (d <= -1.5) { return bg; }
  let e = 1.5; let hx = mh(p + vec2f(e, 0.)) - mh(p - vec2f(e, 0.)); let hy = mh(p + vec2f(0., e)) - mh(p - vec2f(0., e));
  let n = normalize(vec3f(-hx / (2. * e), -hy / (2. * e), 1.)); let L = normalize(vec3f(-.5, .6, .65)); let V = vec3f(0., 0., 1.); let H = normalize(L + V);
  let g = gid(p); let base = matBase(g);
  let ndl = dot(n, L); let fr = pow(1. - max(n.z, 0.), 3.);
  let occ = .55 + .45 * clamp(sd(p) / (D * .5), 0., 1.);
  var col: vec3f;
  if (U.matl == 3) {
    var r = reflect(-V, n); r = vec3f(r.xy + n.xy * 1.5, r.z);
    col = studioEnv(normalize(r)) * mix(vec3f(1.), base, .3) * (.4 + .6 * occ) + vec3f(pow(max(dot(n, H), 0.), 200.) * 2.);
  } else {
    var w = .4; if (U.matl == 0) { w = .1; } else if (U.matl == 1) { w = .6; }
    let df = clamp((ndl + w) / (1. + w), 0., 1.);
    var ex = 4.; if (U.matl == 0) { ex = mix(40., 180., U.gloss); } else if (U.matl == 2) { ex = mix(6., 30., U.gloss); } else if (U.matl == 4) { ex = 20.; }
    var ks = 0.; if (U.matl == 0) { ks = .5 + 1.2 * U.gloss; } else if (U.matl == 2) { ks = .06 + .25 * U.gloss; } else if (U.matl == 4) { ks = .12; }
    col = base * (.18 + .95 * df) * occ + vec3f(pow(max(dot(n, H), 0.), ex) * ks);
    if (U.matl == 0) { col = col * 1.35 + studioEnv(normalize(reflect(-V, n) + vec3f(n.xy, 0.))) * base * 1.2 * (.3 + .7 * fr) * U.gloss; }
    if (U.matl == 1) { col += base * fr * .9 + mix(base, vec3f(1.), .4) * .25 * ss(.3, .9, vn(p / (U.fsz * .005))); }
    if (U.matl == 2) { col += base * vec3f(1., .55, .4) * .18 * (1. - df); }
    if (U.matl == 4) { let v = vor(p / (U.fsz * .04)); col *= .55 + .45 * ss(.05, .3, v); col += step(.985, h21(floor(p / 2.) + U.seed)) * .8 * df; }
  }
  return mix(bg, col, ss(-1.5, 1., d));
}

@fragment fn fs(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let p = glFrag(fc); var col: vec3f;
  if (U.mode == 0) { col = inflated(p); }
  else if (U.mode == 1) { col = extruded(p); }
  else if (U.mode == 2) { col = energy(p); }
  else if (U.mode == 4) { col = material(p); }
  else if (U.surf == 0) { col = tiles(p); }
  else if (U.surf == 1) { col = poster(p); }
  else if (U.surf == 2) { col = signw(p); }
  else { col = chalk(p); }
  col += (h21(p + fract(U.t * 7.13)) - .5) * U.grain * .07;
  return vec4f(toSrgb(col), 1.);
}`;

async function pipeline(device, body, format, label) {
  const code = COMMON + body;
  const module = device.createShaderModule({ code, label });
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
    throw new Error(`ntl-type ${label}: ${(err && err.message) || err}${msgs ? '\n' + msgs : ''}`);
  }
}

/**
 * createTypeGpuEngine(device) → Promise<{ render(params, tSeconds, target, mask), destroy() }>.
 * mask is the layout canvas's RGBA bytes (W*H*4, top row first), params carry W and H and the layout's
 * { fs, u } is passed as `lay`. target is an rgba8unorm texture of size W×H (render attachment).
 */
export async function createTypeGpuEngine(device) {
  const [pSeed, pJfa, pSdf, pMain] = await Promise.all([
    pipeline(device, SEED, 'rgba32float', 'seed'),
    pipeline(device, JFA, 'rgba32float', 'jfa'),
    pipeline(device, SDF, 'rgba16float', 'sdf'),
    pipeline(device, MAIN, 'rgba8unorm', 'main'),
  ]);
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  const uniforms = device.createBuffer({ size: 176, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
  const RT = TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING;
  let W = 0, H = 0, A = null, B = null, S = null, M = null;

  function resize(w, h) {
    if (w === W && h === H) return;
    [A, B, S, M].forEach((x) => x && x.destroy());
    W = w; H = h;
    A = device.createTexture({ size: [W, H], format: 'rgba32float', usage: RT });
    B = device.createTexture({ size: [W, H], format: 'rgba32float', usage: RT });
    S = device.createTexture({ size: [W, H], format: 'rgba16float', usage: RT });
    M = device.createTexture({ size: [W, H], format: 'rgba8unorm', usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
  }
  const bg = (pipe, res) => device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uniforms } }, ...res] });
  function pass(pipe, group, view) {
    const enc = device.createCommandEncoder({ label: 'ntl-type' });
    const rp = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
    rp.setPipeline(pipe); rp.setBindGroup(0, group); rp.draw(3); rp.end();
    device.queue.submit([enc.finish()]);
  }

  function render(params, t, target, mask, lay) {
    const P = Object.assign({}, DEFAULTS, params);
    const w = Math.max(16, Math.round(P.W || target.width)), h = Math.max(16, Math.round(P.H || target.height));
    resize(w, h);
    const { fs, u } = lay;
    device.queue.writeTexture({ texture: M }, mask, { bytesPerRow: W * 4, rowsPerImage: H }, { width: W, height: H });
    const buf = new ArrayBuffer(176), F = new Float32Array(buf), I = new Int32Array(buf);
    const mode = Math.max(0, MODES.indexOf(P.mode));
    const animated = P.motion !== 'still';
    const build = animated ? smooth(clamp01(u / 0.3)) : 1;
    const burst = P.burst * (animated ? smooth(clamp01((u - 0.5) / 0.3)) : 1);
    const depth = mode === 0 ? (0.02 + 0.16 * P.depth) * fs : mode === 1 ? P.depth * 1.2 * fs : mode === 4 ? (0.04 + 0.2 * P.depth) * fs : (0.05 + 0.22 * P.depth) * fs;
    F.set([W, H, t || 0, (P.seed * 1.618) % 97, depth, burst, build, P.trail * 3 * fs, P.curl, (P.angle * Math.PI) / 180, P.gloss, P.grain, fs].map(Number), 0);
    I.set([mode, Math.max(0, SURFACES.indexOf(P.surface)), Math.max(0, MATERIALS.indexOf(P.material)), 0], 13);
    const pal = (PALETTES[P.palette] || PALETTES[0]).c.flatMap(oklab);
    for (let i = 0; i < 6; i++) F.set([pal[i * 3], pal[i * 3 + 1], pal[i * 3 + 2], 0], 20 + i * 4);

    const writeU = (step) => { I[16] = step; device.queue.writeBuffer(uniforms, 0, buf); };
    writeU(0);
    pass(pSeed, bg(pSeed, [{ binding: 1, resource: M.createView() }]), A.createView());
    let src = A, dst = B;
    let step = 1; while (step * 2 < Math.max(W, H)) step *= 2;
    for (; step >= 1; step = step >> 1) {
      writeU(step);
      pass(pJfa, bg(pJfa, [{ binding: 1, resource: src.createView() }]), dst.createView());
      const x = src; src = dst; dst = x;
    }
    writeU(0);
    pass(pSdf, bg(pSdf, [{ binding: 1, resource: src.createView() }, { binding: 2, resource: M.createView() }]), S.createView());
    pass(pMain, bg(pMain, [{ binding: 1, resource: S.createView() }, { binding: 2, resource: M.createView() }, { binding: 3, resource: sampler }]), target.createView());
    return { fs, u, W, H };
  }

  function destroy() { [A, B, S, M].forEach((x) => x && x.destroy()); uniforms.destroy(); A = B = S = M = null; }
  return { render, destroy };
}
