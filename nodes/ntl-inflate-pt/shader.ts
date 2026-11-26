// WGSL for ntl-inflate-pt: the path tracer (trace), the guided a-trous denoise (atrous) and the
// tonemap that packs the frame for readback (finish). Uniforms are one array of vec4 (see U_ in index.ts).

export function traceShader() {
  return /* wgsl */ `
@group(0) @binding(0) var<uniform> u: array<vec4f, 48>;
@group(0) @binding(1) var<storage, read> field: array<vec2f>;
@group(0) @binding(2) var<storage, read> hdri: array<f32>;
@group(0) @binding(3) var<storage, read_write> accum: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> gAlb: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> gNrm: array<vec4f>;

const PI = 3.14159265;
const MAT_NONE = 0; const MAT_VINYL = 1; const MAT_BOX = 2; const MAT_SET = 3; const MAT_LIGHT = 4;

var<private> rs: u32;
fn pcg(v: u32) -> u32 { let s = v * 747796405u + 2891336453u; let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
fn rnd() -> f32 { rs = rs * 747796405u + 2891336453u; return f32(pcg(rs) >> 8u) / 16777216.0; }

// --- the letter field (same sampling as ntl-inflate on the CPU) ---------------------------------------
fn fW() -> f32 { return u[0].z; }
fn fH() -> f32 { return u[0].w; }
fn gxy(x: f32, y: f32) -> vec2f { return vec2f((x + u[1].y) / u[1].x + fW() / 2. - .5, fH() / 2. - (y + u[1].z) / u[1].x - .5); }
fn fat(ix: i32, iy: i32) -> vec2f { return field[iy * i32(fW()) + ix]; }
fn bilin(fx: f32, fy: f32, c: i32) -> f32 {
  let ix = i32(floor(fx)); let iy = i32(floor(fy)); let tx = fx - f32(ix); let ty = fy - f32(iy);
  let a = fat(ix, iy); let b = fat(ix + 1, iy); let cc = fat(ix, iy + 1); let d = fat(ix + 1, iy + 1);
  let p = mix(a, b, tx); let q = mix(cc, d, tx); let r = mix(p, q, ty);
  return select(r.y, r.x, c == 0);
}
fn sampleSD(x: f32, y: f32) -> f32 {
  let f = gxy(x, y);
  let c = clamp(f, vec2f(0.), vec2f(fW() - 1.001, fH() - 1.001));
  return bilin(c.x, c.y, 0) + length(f - c) * u[1].x;
}
fn sampleH(x: f32, y: f32) -> f32 {
  let f = gxy(x, y);
  if (f.x < 0. || f.y < 0. || f.x > fW() - 1.001 || f.y > fH() - 1.001) { return 0.; }
  return bilin(f.x, f.y, 1);
}
fn crumple(x: f32, y: f32) -> f32 {
  return .5 * sin(x * 1.7 + sin(y * 2.3) * 1.9) * sin(y * 1.3 + sin(x * 1.1) * 2.2)
    + .3 * sin(x * 4.1 - y * 3.3 + sin(x * 2.7)) * cos(y * 3.9 + x * .7);
}
fn mapL(p: vec3f) -> f32 {
  let sX = u[1].w; let sY = u[2].x; let depth = u[2].y; let sq = u[2].z; let rc = u[2].w;
  let pr = u[3].x; let wr = u[3].y; let lip = u[3].z;
  let gy = p.y / sY;
  let d = sampleSD(p.x / sX, gy);
  var h = depth * sampleH(p.x / sX, gy) * sq;
  if (wr > 0.) { h *= 1. + wr * crumple(p.x * 9., gy * 9.); }
  h = max(h, rc * .06);
  let q = vec2f(d, abs(p.z) - h);
  var s = (length(max(q, vec2f(0.))) + min(max(q.x, q.y), 0.) - pr) * lip;
  if (u[4].z > .5) { s = max(s, max(abs(p.x) - u[3].w, abs(p.y) - u[4].x)); }
  if (u[20].w > .5) { s = max(s, u[21].z - p.z); }   // the box's back wall flattens the back
  return s;
}
fn nrmL(p: vec3f) -> vec3f {
  let e = u[47].x; let k = vec2f(1., -1.);
  return normalize(k.xyy * mapL(p + k.xyy * e) + k.yyx * mapL(p + k.yyx * e) + k.yxy * mapL(p + k.yxy * e) + k.xxx * mapL(p + k.xxx * e));
}
fn slab(o: vec3f, d: vec3f, lo: vec3f, hi: vec3f) -> vec2f {
  let inv = 1. / d; let a = (lo - o) * inv; let b = (hi - o) * inv;
  let t0 = min(a, b); let t1 = max(a, b);
  return vec2f(max(max(t0.x, t0.y), t0.z), min(min(t1.x, t1.y), t1.z));
}
fn lBounds() -> vec3f { return vec3f(u[46].z, u[46].w, u[4].y); }
fn marchL(o: vec3f, d: vec3f, tMax: f32) -> f32 {
  let b = lBounds();
  let r = slab(o, d, -b, b);
  if (r.x > r.y || r.y < 0.) { return -1.; }
  var t = max(r.x, 0.);
  let t1 = min(r.y, tMax);
  for (var i = 0; i < 700; i++) {
    if (t > t1) { break; }
    let h = mapL(o + d * t);
    if (h < .0005) { return t; }
    t += max(h, .0004);
  }
  return -1.;
}

// --- the set: an open box the letters press into, on a studio sweep (floor, cove, back wall) -------------
struct Hit { t: f32, n: vec3f, mat: i32, li: i32 };
fn faceN(o: vec3f, d: vec3f, lo: vec3f, hi: vec3f, t: f32) -> vec3f {
  let p = o + d * t; let c = (lo + hi) * .5; let h = (hi - lo) * .5;
  let q = (p - c) / h; let a = abs(q);
  if (a.x > a.y && a.x > a.z) { return vec3f(sign(q.x), 0., 0.); }
  if (a.y > a.z) { return vec3f(0., sign(q.y), 0.); }
  return vec3f(0., 0., sign(q.z));
}
// rounded edges by shading: within r of an edge the normal turns as it would on a radius-r fillet
fn bevelOut(p: vec3f, n: vec3f, lo: vec3f, hi: vec3f, iw: vec3f, th: f32) -> vec3f {
  let r = th * .35;
  // outer edges: the normal of a box rounded by r
  let q = p - clamp(p, lo + r, hi - r);
  var m = select(n, normalize(q), length(q) > 1e-5);
  // the front face's inner edge, around the opening: turns toward the opening
  if (n.z > .5) {
    let c = clamp(p.xy, -iw.xy, iw.xy); let dd = length(p.xy - c);
    if (dd < r) {
      let s = 1. - dd / r;
      let toward = select(vec2f(0.), (c - p.xy) / max(dd, 1e-5), dd > 1e-5);
      m = normalize(vec3f(toward * s, sqrt(max(0., 1. - s * s))));
    }
  }
  return m;
}
fn bevelIn(p: vec3f, n: vec3f, iw: vec3f, th: f32) -> vec3f {
  let r = th * .35;
  // the opening's edge, seen from inside: turns toward +z near the rim
  let zf = u[21].y; let dz = zf - p.z;
  if (dz < r && abs(n.z) < .5) { let s = 1. - dz / r; return normalize(n * sqrt(max(0., 1. - s * s)) + vec3f(0., 0., s)); }
  return n;
}
fn hitBox(o: vec3f, d: vec3f, hit: ptr<function, Hit>) {
  if (u[20].w < .5) { return; }
  let th = u[21].x; let e = u[22].z;
  let iw = vec3f(u[3].w + e, u[4].x + e, 0.);
  let olo = vec3f(-iw.x - th, -iw.y - th, u[21].z - th); let ohi = vec3f(iw.x + th, iw.y + th, u[21].y);
  let ilo = vec3f(-iw.x, -iw.y, u[21].z); let ihi = vec3f(iw.x, iw.y, u[21].y + 50.);
  let O = slab(o, d, olo, ohi);
  if (O.x > O.y || O.y < 1e-4) { return; }
  let I = slab(o, d, ilo, ihi);
  let iEmpty = I.x > I.y;
  if (O.x > 1e-4 && (iEmpty || O.x < I.x || O.x > I.y)) {
    if (O.x < (*hit).t) { (*hit).t = O.x; (*hit).n = bevelOut(o + d * O.x, faceN(o, d, olo, ohi, O.x), olo, ohi, iw, th); (*hit).mat = MAT_BOX; }
    return;
  }
  if (!iEmpty && I.y > 1e-4 && I.y < O.y && I.y < (*hit).t) {
    (*hit).t = I.y; (*hit).n = bevelIn(o + d * I.y, -faceN(o, d, ilo, ihi, I.y), iw, th); (*hit).mat = MAT_BOX;
  }
}
fn hitSet(o: vec3f, d: vec3f, hit: ptr<function, Hit>) {
  if (u[19].w < .5) { return; }
  let yF = u[21].w; let zW = u[22].x; let R = u[22].y;
  let yc = yF + R; let zc = zW + R;
  if (d.y < 0.) {
    let t = (yF - o.y) / d.y; let p = o + d * t;
    if (t > 1e-4 && p.z >= zc && t < (*hit).t) { (*hit).t = t; (*hit).n = vec3f(0., 1., 0.); (*hit).mat = MAT_SET; }
  }
  if (d.z < 0.) {
    let t = (zW - o.z) / d.z; let p = o + d * t;
    if (t > 1e-4 && p.y >= yc && t < (*hit).t) { (*hit).t = t; (*hit).n = vec3f(0., 0., 1.); (*hit).mat = MAT_SET; }
  }
  let oy = o.y - yc; let oz = o.z - zc;
  let a = d.y * d.y + d.z * d.z; let b = oy * d.y + oz * d.z; let c = oy * oy + oz * oz - R * R;
  let disc = b * b - a * c;
  if (a > 1e-9 && disc > 0.) {
    let sd = sqrt(disc);
    for (var k = 0; k < 2; k++) {
      let t = (-b + select(-sd, sd, k == 1)) / a; let p = o + d * t;
      if (t > 1e-4 && p.y <= yc && p.z <= zc && t < (*hit).t) {
        (*hit).t = t; (*hit).n = normalize(vec3f(0., yc - p.y, zc - p.z)); (*hit).mat = MAT_SET; break;
      }
    }
  }
}
fn L(i: i32, k: i32) -> vec4f { return u[26 + i * 5 + k]; }
fn hitLights(o: vec3f, d: vec3f, hit: ptr<function, Hit>) {
  for (var i = 0; i < 4; i++) {
    if (L(i, 0).w < .5) { continue; }
    let n = L(i, 3).xyz; let dn = dot(d, n);
    if (dn >= 0.) { continue; }
    let t = dot(L(i, 0).xyz - o, n) / dn;
    if (t < 1e-4 || t > (*hit).t) { continue; }
    let q = o + d * t - L(i, 0).xyz;
    let eu = L(i, 1).xyz; let ev = L(i, 2).xyz;
    let a = dot(q, eu) / dot(eu, eu); let b = dot(q, ev) / dot(ev, ev);
    if (a < 0. || a > 1. || b < 0. || b > 1.) { continue; }
    // a softbox: brighter in the middle, falling off toward the frame
    (*hit).t = t; (*hit).mat = MAT_LIGHT; (*hit).li = i; (*hit).n = vec3f(a, b, 0.);
  }
}
fn trace(o: vec3f, d: vec3f, lights: bool) -> Hit {
  var h = Hit(1e9, vec3f(0.), MAT_NONE, -1);
  hitSet(o, d, &h);
  hitBox(o, d, &h);
  let tl = marchL(o, d, h.t);
  if (tl >= 0.) { h.t = tl; h.mat = MAT_VINYL; h.n = nrmL(o + d * tl); }
  if (lights) { hitLights(o, d, &h); }
  return h;
}
fn visible(o: vec3f, d: vec3f, dist: f32) -> bool {
  var h = Hit(dist, vec3f(0.), MAT_NONE, -1);
  hitSet(o, d, &h);
  hitBox(o, d, &h);
  if (h.mat != MAT_NONE) { return false; }
  return marchL(o, d, dist) < 0.;
}
fn lightLe(i: i32, ab: vec2f) -> vec3f {
  let c = ab - .5;
  let fall = 1. - .35 * smoothstep(.2, .5, max(abs(c.x), abs(c.y)));
  return L(i, 4).xyz * fall;
}

// --- environment: studio gradient or the HDRI ---------------------------------------------------------
fn envAt(d: vec3f) -> vec3f {
  if (u[24].w > .5) {
    let uu = fract((atan2(d.x, -d.z) - u[25].x) / (2. * PI) + .5);
    let vv = acos(clamp(d.y, -1., 1.)) / PI;
    let x = min(511, i32(uu * 512.)); let y = min(255, i32(vv * 256.));
    let k = (y * 512 + x) * 3;
    return vec3f(hdri[k], hdri[k + 1], hdri[k + 2]) * u[23].w;
  }
  return mix(u[24].xyz, u[23].xyz, smoothstep(-.3, .8, d.y)) * u[23].w;
}

// --- the print on the vinyl (hard-edged warped contour bands, as on the CPU) -----------------------------
fn printAt(x: f32, y: f32) -> vec3f {
  let n = i32(u[5].z);
  if (n < 2) { return mix(u[10].xyz, u[11].xyz, u[4].w); }
  let sc = 1.7 / u[5].x; let ph = u[5].y * 1.37;
  let X = x * sc; let Y = y * sc;
  let wx = X + .55 * sin(Y * 1.9 + ph) + .3 * sin(Y * 3.7 - X * 1.3 + ph * 2.);
  let wy = Y + .55 * sin(X * 1.7 - ph) + .3 * sin(X * 3.1 + Y * 2.1 + ph);
  let v = sin(wx * 1.4 + 1.7 * sin(wy * 1.2 + ph)) + sin(wy * 1.3 + 1.5 * sin(wx * .9 - ph));
  let b = i32(floor((v + 2.2) * 1.9));
  let i = ((b % n) + n) % n;
  return mix(u[10].xyz, u[11 + i].xyz, u[4].w);
}

// --- sampling -----------------------------------------------------------------------------------------
fn onb(n: vec3f) -> mat3x3f {
  let s = select(-1., 1., n.z >= 0.); let a = -1. / (s + n.z); let b = n.x * n.y * a;
  return mat3x3f(vec3f(1. + s * n.x * n.x * a, s * b, -s * n.x), vec3f(b, s + n.y * n.y * a, -n.y), n);
}
fn cosDir(n: vec3f) -> vec3f {
  let r1 = rnd(); let r2 = rnd(); let r = sqrt(r1); let ph = 2. * PI * r2;
  return onb(n) * vec3f(r * cos(ph), r * sin(ph), sqrt(max(0., 1. - r1)));
}
// GGX visible-normal sample (Heitz 2018), in the frame of n
fn ggxVndf(vL: vec3f, a: f32) -> vec3f {
  let Vh = normalize(vec3f(a * vL.x, a * vL.y, vL.z));
  let lensq = Vh.x * Vh.x + Vh.y * Vh.y;
  let T1 = select(vec3f(1., 0., 0.), vec3f(-Vh.y, Vh.x, 0.) / sqrt(lensq), lensq > 0.);
  let T2 = cross(Vh, T1);
  let r = sqrt(rnd()); let phi = 2. * PI * rnd();
  let t1 = r * cos(phi); var t2 = r * sin(phi); let s = .5 * (1. + Vh.z);
  t2 = (1. - s) * sqrt(1. - t1 * t1) + s * t2;
  let Nh = t1 * T1 + t2 * T2 + sqrt(max(0., 1. - t1 * t1 - t2 * t2)) * Vh;
  return normalize(vec3f(a * Nh.x, a * Nh.y, max(0., Nh.z)));
}
fn G1(nv: f32, a: f32) -> f32 { let a2 = a * a; return 2. * nv / (nv + sqrt(a2 + (1. - a2) * nv * nv)); }
fn fres(c: f32, f0: f32) -> f32 { return f0 + (1. - f0) * pow(1. - clamp(c, 0., 1.), 5.); }

// next-event estimate toward one softbox, for a diffuse lobe of albedo alb (already / pi folded in)
fn nee(p: vec3f, n: vec3f, alb: vec3f) -> vec3f {
  let nL = i32(u[25].y);
  if (nL < 1) { return vec3f(0.); }
  let i = min(nL - 1, i32(rnd() * f32(nL)));
  let a = rnd(); let b = rnd();
  let y = L(i, 0).xyz + L(i, 1).xyz * a + L(i, 2).xyz * b;
  var w = y - p; let d2 = dot(w, w); let dist = sqrt(d2); w /= dist;
  let cs = dot(n, w); let cl = -dot(L(i, 3).xyz, w);
  if (cs <= 0. || cl <= 0.) { return vec3f(0.); }
  if (!visible(p + n * .003, w, dist - .01)) { return vec3f(0.); }
  let pdf = d2 / (cl * L(i, 3).w) / f32(nL);
  return alb / PI * lightLe(i, vec2f(a, b)) * cs / pdf;
}

@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let W = u32(u[0].x); let H = u32(u[0].y);
  if (id.x >= W || id.y >= H) { return; }
  let pix = id.y * W + id.x;
  let spp = i32(u[10].w); let pidx = u32(u[9].w);
  let cam = u[6].xyz; let tanF = u[6].w; let R = u[7].xyz; let Up = u[8].xyz; let Fw = u[9].xyz;
  let aspect = u[25].w; let maxB = i32(u[22].w);
  let rough = u[5].w; let alpha = max(.002, rough * rough);
  var sum = vec3f(0.); var good = 0.; var albS = vec4f(0.); var nrmS = vec4f(0.);
  for (var s = 0; s < spp; s++) {
    rs = pcg(pix * 9781u + (pidx * 64u + u32(s)) * 6271u + 17u);
    let px = (f32(id.x) + rnd()) / f32(W) * 2. - 1.;
    let py = 1. - (f32(id.y) + rnd()) / f32(H) * 2.;
    var d = normalize(Fw + R * px * tanF * aspect + Up * py * tanF);
    var o = cam;
    if (u[7].w > 0.) {
      let fp = cam + d * (u[8].w / dot(d, Fw));
      let r = sqrt(rnd()) * u[7].w; let ph = 2. * PI * rnd();
      o = cam + (R * cos(ph) + Up * sin(ph)) * r;
      d = normalize(fp - o);
    }
    var thr = vec3f(1.); var col = vec3f(0.); var countE = true;
    for (var b = 0; b <= maxB; b++) {
      let h = trace(o, d, countE);
      if (h.mat == MAT_NONE) {
        col += thr * envAt(d);
        if (b == 0) { albS += vec4f(1., 1., 1., 1.); nrmS += vec4f(0., 0., 0., 1e3); }
        break;
      }
      if (h.mat == MAT_LIGHT) {
        col += thr * lightLe(h.li, h.n.xy);
        if (b == 0) { albS += vec4f(1., 1., 1., 1.); nrmS += vec4f(0., 0., 0., h.t); }
        break;
      }
      let p = o + d * h.t;
      var n = h.n;
      if (dot(n, d) > 0. && h.mat != MAT_VINYL) { n = -n; }
      var alb: vec3f;
      if (h.mat == MAT_VINYL) { alb = printAt(p.x / u[1].w, p.y / u[2].x); }
      else if (h.mat == MAT_BOX) { alb = u[20].xyz; }
      else { alb = u[19].xyz; }
      if (b == 0) { albS += vec4f(alb, 1.); nrmS += vec4f(n, h.t); }
      let v = -d;
      let po = p + n * .0025;
      if (h.mat == MAT_VINYL) {
        // coated vinyl: a clear GGX coat over the printed diffuse body
        // foil (u[46].y): the coat turns metallic, tinted by the print, and the diffuse body goes away
        let m = u[46].y;
        let nv = max(dot(n, v), 1e-4);
        let Fv = fres(nv, u[46].x);
        let ps = mix(clamp(Fv * 2.5 + .15, .2, .9), 1., m);
        if (rnd() < ps) {
          let B = onb(n);
          let vL = transpose(B) * v;
          let hL = ggxVndf(vL, alpha);
          let lL = reflect(-vL, hL);
          if (lL.z <= 0.) { break; }
          let vh = clamp(dot(vL, hL), 0., 1.);
          let F = mix(vec3f(fres(vh, u[46].x)), alb + (1. - alb) * pow(1. - vh, 5.), m);
          thr *= F * G1(lL.z, alpha) / ps;
          d = B * lL; o = po; countE = true;
        } else {
          col += thr * nee(po, n, alb) * (1. - Fv) * (1. - m) / (1. - ps);
          thr *= alb * (1. - Fv) * (1. - m) / (1. - ps);
          d = cosDir(n); o = po; countE = false;
        }
      } else {
        col += thr * nee(po, n, alb);
        thr *= alb;
        d = cosDir(n); o = po; countE = false;
      }
      if (b >= 2) {
        let q = clamp(max(thr.x, max(thr.y, thr.z)), .05, .95);
        if (rnd() > q) { break; }
        thr /= q;
      }
    }
    let ok = all(col == col) && all(abs(col) < vec3f(1e6));
    sum += select(vec3f(0.), min(col, vec3f(6.)), ok); good += select(0., 1., ok);
  }
  accum[pix] += vec4f(sum, good);
  gAlb[pix] += albS;
  gNrm[pix] += nrmS;
}`;
}

// one a-trous step over the demodulated radiance, guided by normal, depth and albedo
export function atrousShader() {
  return /* wgsl */ `
@group(0) @binding(0) var<uniform> P: vec4f;   // W, H, step, sigma luminance
@group(0) @binding(1) var<storage, read> src: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> dst: array<vec4f>;
@group(0) @binding(3) var<storage, read> gAlb: array<vec4f>;
@group(0) @binding(4) var<storage, read> gNrm: array<vec4f>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let W = i32(P.x); let H = i32(P.y); let st = i32(P.z);
  let p = vec2i(id.xy);
  if (p.x >= W || p.y >= H) { return; }
  let i0 = p.y * W + p.x;
  let c0 = src[i0]; let n0 = gNrm[i0]; let a0 = gAlb[i0];
  let l0 = dot(c0.xyz, vec3f(.2126, .7152, .0722));
  var k = array<f32, 3>(.375, .25, .0625);
  var acc = vec4f(0.); var wsum = 0.;
  for (var dy = -2; dy <= 2; dy++) {
    for (var dx = -2; dx <= 2; dx++) {
      let q = clamp(p + vec2i(dx, dy) * st, vec2i(0), vec2i(W - 1, H - 1));
      let i = q.y * W + q.x;
      let c = src[i]; let n = gNrm[i]; let a = gAlb[i];
      let h = k[abs(dx)] * k[abs(dy)];
      let wn = pow(max(0., dot(n0.xyz, n.xyz)), 64.) * select(1., 0., (length(n0.xyz) < .5) != (length(n.xyz) < .5));
      let wz = exp(-abs(n0.w - n.w) / (.02 * f32(st) + .01 * n0.w));
      let wa = exp(-length(a0.xyz - a.xyz) * 12.);
      let wl = exp(-abs(l0 - dot(c.xyz, vec3f(.2126, .7152, .0722))) / (P.w * (l0 + .05)));
      let w = h * select(wn, 1., length(n0.xyz) < .5) * wz * wa * wl;
      acc += c * w; wsum += w;
    }
  }
  dst[i0] = acc / max(wsum, 1e-6);
}`;
}

// average, remodulate, mix with the raw image, expose, filmic shoulder, sRGB, pack
export function finishShader() {
  return /* wgsl */ `
@group(0) @binding(0) var<uniform> P: vec4f;   // W, H, exposure, denoise mix
@group(0) @binding(1) var<storage, read> raw: array<vec4f>;
@group(0) @binding(2) var<storage, read> den: array<vec4f>;
@group(0) @binding(3) var<storage, read> gAlb: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> outp: array<u32>;
fn aces(x: vec3f) -> vec3f { return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), vec3f(0.), vec3f(1.)); }
fn srgb(c: vec3f) -> vec3f { return select(12.92 * c, 1.055 * pow(max(c, vec3f(1e-9)), vec3f(1. / 2.4)) - .055, c > vec3f(.0031308)); }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let W = u32(P.x); let H = u32(P.y);
  if (id.x >= W || id.y >= H) { return; }
  let i = id.y * W + id.x;
  let a = max(gAlb[i].xyz, vec3f(.03));
  let c = mix(raw[i].xyz, den[i].xyz * a, P.w) * P.z;
  outp[i] = pack4x8unorm(vec4f(srgb(aces(c * .6)), 1.));
}`;
}

// average the accumulators into radiance / albedo (demodulated), normal and depth, ready for a-trous
export function prepShader() {
  return /* wgsl */ `
@group(0) @binding(0) var<uniform> P: vec4f;
@group(0) @binding(1) var<storage, read_write> accum: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> gAlb: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> gNrm: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> dem: array<vec4f>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let W = u32(P.x); let H = u32(P.y);
  if (id.x >= W || id.y >= H) { return; }
  let i = id.y * W + id.x;
  let n = max(accum[i].w, 1.);
  let c = accum[i].xyz / n;
  let na = max(gAlb[i].w, 1.);
  let a = gAlb[i].xyz / na;
  let g = gNrm[i];
  let nn = select(normalize(g.xyz), vec3f(0.), length(g.xyz) < 1e-3);
  accum[i] = vec4f(c, 1.);
  gAlb[i] = vec4f(a, 1.);
  gNrm[i] = vec4f(nn, g.w / na);
  dem[i] = vec4f(c / max(a, vec3f(.03)), 1.);
}`;
}
