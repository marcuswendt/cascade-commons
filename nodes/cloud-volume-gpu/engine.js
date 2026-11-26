// Cloud volume engine, round 5: a cube of landscape made of particles.
//
// DOM-free and self-contained (no imports, no document/window), so the same file can sit in a
// Cascade node next to an editor artifact. The host owns video decode and UI: it hands over
// <video>-like elements (anything texImage2D accepts) and calls
//
//   const eng = createCloudEngine(canvas, { clips, gds, spec });
//   eng.setParams({ supernatural: 1.2 });     // one flat object of named params, see DEFAULTS
//   eng.setOrientation([x, y, z, w]);         // quaternion, cube -> world
//   eng.step(dt);                              // advance the particle swarm (and read video frames)
//   eng.render();                              // draw into the canvas
//   eng.info();                                // angle, layer mix, view weights (for labels)
//
// clips[i] / gds[i] are the as-shot-or-view video and its gradient-domain video for spec.views[i].
// spec = { motion: <motion-spec.json>, views: [{ id, label, standIn, heading, pitch, horizon }] }.
//
// Look rules (Marcus, 25 Nov): one medium made of particles, grain is the particles, normalised
// weighted-average accumulation, density feathers to zero at every bound, soft volume with dots
// and grain, processed but neither painterly nor fully photographic.

// ---------------------------------------------------------------- params (one flat object)
export const DEFAULTS = {
  mode: 'poses',           // 'poses' (round 7: one sharp rest pose per view, dissolve between) | 'cube' (round 5/6 turning object) | 'flat' (round 4 picture)
  // poses: poseFrom/poseTo are view indexes in the manifest, poseAmt 0..1 is the dissolve from -> to (render.mjs passes these as plain params)
  poseFrom: 0, poseTo: 1, poseAmt: 0,
  poseWindow: 0.5,        // how much of the dissolve each particle spends in flight (1 = all of it, 0.2 = a quick hop at a staggered moment)
  flight: 0.14, curl: 0.05, flightDrift: 0.14, flightDust: 1.0, flightChroma: 1.1, flightLens: 1.2, flightHue: 1.0,   // scattered state: random spread, curl-noise drift, drift along the sun (screen), dot size, chroma, CoC
  detailSuper: 0.5, shadowLift: 1.0,   // poses: how much less high-pass detail the supernatural picture takes (halo control), and the indigo shadow lift
  detailGD: 0.0,         // poses: high-pass detail of the nearest view's own GD picture, fades out through the dissolve
  parallax: 12,           // largest rotation (degrees) away from a rest pose: small turns give depth parallax, never a smear
  // per-view layer flavours are params view_<id>_layer: 0 real, 1 supernatural (GD colour), 2 supernatural + dust
  count: 2,                // million particles per view
  decay: 0.45, flowGain: 1.5, driftGain: 1.6,
  lens: 0.12, lensReal: 0.8, focus: 0.5, focusSweep: 0.2,
  exposure: 1.0, grainAmt: 0.32, painterly: 0.05, detail: 1.1, fill: 0.7,
  match: 0.9, lowMatch: 0.85, hueMatch: 1.0,   // how closely the real state follows the photograph's statistics, lightness and local hue
  volume: 0.3,            // baseline density through the volume
  // depth model: every particle is placed by ray-marching the baked heightfield from its view's camera
  depth: 1.6,             // depth spread of the layers (0 = one sheet, 1 = as estimated, 2 = exaggerated)
  fogTop: 0.2, fogThick: 0.5,   // fog sea: top height (world units, ridges reach 0.9) and how deep it reaches (exponential scale)
  terrain: 0.55,          // weight of ridge/terrain particles (low density, soft, never solid)
  overscan: 2.2, outDensity: 1.0, haze: 0.75, fadeIn: 0.7, fadeOut: 2.2, hazeWarm: 0.6,   // the medium continues past the frame, fading into the scene's own fog and sky colour
  dustSize: 1.0, dofDepth: 0.3, gdSmooth: 1.4, satLimit: 0.2,   // dust speck size, depth compression for focus, GD blur before the chroma push, soft chroma ceiling
  sway: 1.0,              // flat mode parallax sway
  yaw: 0, pitch: 0, roll: 0,   // orientation in degrees, used by hosts through eng.setEuler()
  // cube
  boxAspect: 1.78, boxDepth: 1.4, faceFill: 1.14, faceFillFar: 0.95, feather: 0.3, bgL: 0.075,
  // layers: weights multiply what orientation decides (1 = as decided); layer >= 0 forces the mix
  wPhoto: 1, wSuper: 1, wGrain: 1, wRays: 1,
  layer: -1,               // -1 auto, 0 real, 1 supernatural, 2 dust, 3 dust + rays
  supernatural: 0.4,       // OKLab chroma push of the supernatural state
  tColour: 16, tSpread: 50, tRays: 62, tWidth: 14,   // degrees from the as-shot angle
  dust: 1.0, rayGain: 0.9, rayLen: 2.2, rayFrac: 0.14, rayWidth: 0.012,
  // views: weights are pow(max(dot, 0), viewPow), normalised; view_<id> multiplies each
  viewPow: 3,
};

export const DEFAULT_VIEWS = [
  { id: 'front', label: 'as shot', heading: 80, pitch: 0, horizon: 0.57 },
  { id: 'side', label: 'side (stand-in)', standIn: true, heading: 170, pitch: 0, horizon: 0.57 },
  { id: 'top', label: 'top (stand-in)', standIn: true, heading: 80, pitch: -90, horizon: -0.2 },
];

const LOOP = 12, TANF = Math.tan(16 * Math.PI / 180), D2R = Math.PI / 180;

// ---------------------------------------------------------------- math (pure)
export const qMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qAxis = (x, y, z, ang) => { const l = Math.hypot(x, y, z) || 1, s = Math.sin(ang / 2) / l; return [x * s, y * s, z * s, Math.cos(ang / 2)]; };
export const qNorm = (q) => { const l = Math.hypot(...q) || 1; return q.map((v) => v / l); };
export const qEuler = (yawDeg, pitchDeg) => qNorm(qMul(qAxis(1, 0, 0, pitchDeg * D2R), qAxis(0, 1, 0, yawDeg * D2R)));
export function qSlerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1; d *= s;
  if (d > 0.9995) return qNorm(a.map((v, i) => v + (s * b[i] - v) * t));
  const th = Math.acos(d), k0 = Math.sin((1 - t) * th) / Math.sin(th), k1 = Math.sin(t * th) / Math.sin(th) * s;
  return a.map((v, i) => v * k0 + b[i] * k1);
}
export const qAngleDeg = (q) => 2 * Math.acos(Math.min(1, Math.abs(q[3]))) / D2R;
export function qMat(q) {   // column-major 3x3
  const [x, y, z, w] = q;
  return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)];
}
export function qFromMat(m) {   // column-major 3x3 rotation -> quaternion [x, y, z, w]
  const t = m[0] + m[4] + m[8];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return [(m[5] - m[7]) / s, (m[6] - m[2]) / s, (m[1] - m[3]) / s, s / 4]; }
  if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; return [s / 4, (m[3] + m[1]) / s, (m[6] + m[2]) / s, (m[5] - m[7]) / s]; }
  if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; return [(m[3] + m[1]) / s, s / 4, (m[7] + m[5]) / s, (m[6] - m[2]) / s]; }
  const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; return [(m[6] + m[2]) / s, (m[7] + m[5]) / s, s / 4, (m[1] - m[3]) / s];
}
const tr3 = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
// soft limit on the angle of a rotation: parallax turns stay small whatever the host feeds in
export function qLimit(q, maxDeg) {
  const w = Math.min(1, Math.abs(q[3])), a = 2 * Math.acos(w), s = Math.sin(a / 2) || 1;
  const lim = maxDeg * D2R, a2 = lim * Math.tanh(a / lim), k = Math.sin(a2 / 2) / s * (q[3] < 0 ? -1 : 1);
  return a < 1e-5 ? [0, 0, 0, 1] : qNorm([q[0] * k, q[1] * k, q[2] * k, Math.cos(a2 / 2)]);
}
// A looping tour of the poses: hold on each, dissolve to the next. t in seconds -> { from, to, amt, k } (amt eased)
export function poseSchedule(t, n, hold = 3.2, dissolve = 3.4) {
  const per = hold + dissolve, T = per * n, u = ((t % T) + T) % T, k = Math.floor(u / per), r = u - k * per;
  const x = Math.min(1, Math.max(0, (r - hold) / dissolve));
  return { from: k % n, to: (k + 1) % n, amt: x * x * x * (x * (6 * x - 15) + 10), k };
}
function mul3(a, b) {
  const o = new Array(9).fill(0);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) o[c * 3 + r] += a[k * 3 + r] * b[c * 3 + k];
  return o;
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a || 1e-6))); return t * t * (3 - 2 * t); };

// camera direction (from the cube centre) and image axes of a view, in cube space, as columns [right, up, toward camera]
export function viewBasis(v, heading0) {
  const dl = (v.heading - heading0) * D2R, e = -(v.pitch || 0) * D2R;
  const d = [Math.sin(dl), 0, -Math.cos(dl)];                              // horizontal look direction
  const c = [-Math.cos(e) * Math.sin(dl), Math.sin(e), Math.cos(e) * Math.cos(dl)];
  const right = unit(cross([0, 1, 0], [-d[0], -d[1], -d[2]]));
  const up = cross(c, right);
  return { B: [...right, ...up, ...c], c };
}

// Orientation of the cube from its two-angle tour (yaw, pitch in degrees), Hermite through keys,
// held at the true angle at both ends so the path closes.
const TOUR = [
  [0.00, 0, 0], [0.09, 0, 0], [0.17, 24, 3], [0.25, 46, 5], [0.33, 88, 4], [0.40, 92, 6], [0.47, 60, -2],
  [0.54, 30, 25], [0.62, 18, 62], [0.69, 6, 88], [0.75, 14, 84], [0.82, 26, 40], [0.90, 6, 6], [0.96, 0, 0], [1.00, 0, 0],
];
export function tourPose(u) {   // u in 0..1 (periodic) -> [yaw, pitch] degrees
  u = ((u % 1) + 1) % 1;
  let i = 0; while (i < TOUR.length - 2 && u > TOUR[i + 1][0]) i++;
  const k0 = TOUR[i], k1 = TOUR[i + 1];
  const km = TOUR[Math.max(i - 1, 0)], kp = TOUR[Math.min(i + 2, TOUR.length - 1)];
  const dt = k1[0] - k0[0], s = (u - k0[0]) / dt;
  const h = (a) => {
    const m0 = (k1[a] - km[a]) / ((k1[0] - km[0]) || 1) * dt * (i === 0 ? 0 : 1), m1 = (kp[a] - k0[a]) / ((kp[0] - k0[0]) || 1) * dt * (i >= TOUR.length - 2 ? 0 : 1);
    const s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * k0[a] + (s3 - 2 * s2 + s) * m0 + (-2 * s3 + 3 * s2) * k1[a] + (s3 - s2) * m1;
  };
  return [h(1), h(2)];
}
export const qEuler3 = (yawDeg, pitchDeg, rollDeg = 0) => qNorm(qMul(qAxis(0, 0, 1, rollDeg * D2R), qEuler(yawDeg, pitchDeg)));
export const tourQuat =(u) => { const [y, p] = tourPose(u); return qEuler(y, p); };

// Trackball with inertia, ease-back to the true angle, or slow drift. DOM-free: the host feeds drags.
export class Orientation {
  constructor() { this.q = [0, 0, 0, 1]; this.w = [0, 0, 0]; this.dragging = false; this.drift = false; this.t = 0; this.home = 1.1; this.dq = [0, 0, 0, 1]; }
  drag(dx, dy) {   // dx, dy in turns of the cube per full canvas (about half a turn per width)
    const a = Math.hypot(dx, dy) * Math.PI; if (!a) return;
    this.q = qNorm(qMul(qAxis(dy, dx, 0, a), this.q)); this.dragging = true; this.w = [dy, dx, a];
  }
  release() { this.dragging = false; }
  update(dt) {
    this.t += dt;
    if (this.dragging) { this.w[2] *= 0.0; return this.q; }
    if (this.w[2] > 0.0005) {   // inertia, decays in ~0.8 s
      this.q = qNorm(qMul(qAxis(this.w[0], this.w[1], 0, this.w[2]), this.q));
      this.w[2] *= Math.exp(-dt * 4);
    }
    if (this.drift) {
      const u = this.t;
      const tq = qEuler(100 * Math.sin(2 * Math.PI * u / 46), 55 * Math.sin(2 * Math.PI * u / 29 + 1.2) * 0.9);
      this.q = qSlerp(this.q, tq, 1 - Math.exp(-dt * 1.2));
    } else if (this.w[2] < 0.004) this.q = qSlerp(this.q, [0, 0, 0, 1], 1 - Math.exp(-dt * this.home));
    return this.q;
  }
}

// layer mix (colour, spread, rays) from the angle in degrees
export function layerMix(P, deg) {
  let c, s, r;
  if (P.layer >= 0) { c = Math.min(1, P.layer); s = Math.min(1, Math.max(0, P.layer - 1)); r = Math.min(1, Math.max(0, P.layer - 2)); }
  else {
    const w = P.tWidth;
    c = ss(P.tColour - w, P.tColour + w, deg); s = ss(P.tSpread - w, P.tSpread + w, deg); r = ss(P.tRays - w * 0.85, P.tRays + w * 0.85, deg);
  }
  return { colour: c * P.wSuper, spread: s * P.wGrain, rays: r * P.wRays };
}

// ---------------------------------------------------------------- GL helpers
const VS = `#version 300 es
in vec2 aPos; out vec2 vUv;
void main(){ vUv = aPos*0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

function compile(gl, type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n'));
  return s;
}
function link(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs)); gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.bindAttribLocation(p, 0, 'aPos'); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}
function setU(gl, prog, uniforms) {
  gl.useProgram(prog.p);
  let unit = 0;
  for (const [k, v] of Object.entries(uniforms)) {
    const loc = prog.u[k]; if (loc === undefined || loc === null) continue;
    if (v && v.tex !== undefined) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v.tex); gl.uniform1i(loc, unit); unit++; }
    else if (typeof v === 'number') gl.uniform1f(loc, v);
    else if (v.length === 2) gl.uniform2fv(loc, v);
    else if (v.length === 3) gl.uniform3fv(loc, v);
    else if (v.length === 9) gl.uniformMatrix3fv(loc, false, v);
  }
}
function texture2D(gl, w, h, { internal, type, filter, mips = false } = {}) {
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal ?? gl.RGBA16F, w, h, 0, gl.RGBA, type ?? gl.HALF_FLOAT, null);
  const f = filter ?? gl.LINEAR;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}
function target(gl, w, h, opts = {}) {
  const tex = texture2D(gl, w, h, opts), fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('framebuffer incomplete');
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fb, w, h };
}
const pingpong = (gl, w, h, o) => ({ read: target(gl, w, h, o), write: target(gl, w, h, o), swap() { const t = this.read; this.read = this.write; this.write = t; } });
function fsDraw(gl, prog, tgt, uniforms) {
  setU(gl, prog, uniforms);
  if (tgt) { gl.bindFramebuffer(gl.FRAMEBUFFER, tgt.fb); gl.viewport(0, 0, tgt.w, tgt.h); }
  else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight); }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.__tri); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
const mips = (gl, t) => { gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D); };
function mrt(gl, w, h) {
  const mk = () => { const t = texture2D(gl, w, h, { mips: true }); gl.generateMipmap(gl.TEXTURE_2D); return t; };
  const t0 = mk(), t1 = mk(), fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t0, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, t1, 0);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fb, w, h, t0, t1 };
}

// ---------------------------------------------------------------- shaders
const LAB = `
vec3 toLab(vec3 s){
  vec3 c = mix(s/12.92, pow((s + 0.055)/1.055, vec3(2.4)), step(0.04045, s));
  float l = 0.4122214708*c.r + 0.5363325363*c.g + 0.0514459929*c.b;
  float m = 0.2119034982*c.r + 0.6806995451*c.g + 0.1073969566*c.b;
  float n = 0.0883024619*c.r + 0.2817188376*c.g + 0.6299787005*c.b;
  l = pow(max(l, 0.0), 1.0/3.0); m = pow(max(m, 0.0), 1.0/3.0); n = pow(max(n, 0.0), 1.0/3.0);
  return vec3(0.2104542553*l + 0.7936177850*m - 0.0040720468*n, 1.9779984951*l - 2.4285922050*m + 0.4505937099*n, 0.0259040371*l + 0.7827717662*m - 0.8086757660*n);
}
vec3 toRGBlin(vec3 L){
  float l = L.x + 0.3963377774*L.y + 0.2158037573*L.z;
  float m = L.x - 0.1055613458*L.y - 0.0638541728*L.z;
  float n = L.x - 0.0894841775*L.y - 1.2914855480*L.z;
  l = l*l*l; m = m*m*m; n = n*n*n;
  return vec3(4.0767416621*l - 3.3077115913*m + 0.2309699292*n, -1.2684380046*l + 2.6097574011*m - 0.3413193965*n, -0.0041960863*l - 0.7034186147*m + 1.7076147010*n);
}
vec3 toSRGB(vec3 c){ c = clamp(c, 0.0, 1.0); return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
`;
const COMMON = `
float hash(uint x){ x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return float(x) / 4294967295.0; }
float lifeOf(uint id){ return 4.0 + 8.0*hash(id ^ 0x9e3779b9u); }
`;

const FLOW_SAMPLE_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
uniform sampler2D uVid; uniform float uCrop; uniform vec2 uTexel; uniform float uBlur;
float lin(float c){ return c <= 0.04045 ? c/12.92 : pow((c + 0.055)/1.055, 2.4); }
void main(){
  vec2 uv = vec2(0.5 + (vUv.x - 0.5)*uCrop, vUv.y);
  float s = 0.0, w = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++){
    float k = exp(-float(x*x + y*y)/4.0);
    vec3 c = texture(uVid, uv + vec2(x, y)*uTexel*uBlur).rgb;
    s += dot(vec3(lin(c.r), lin(c.g), lin(c.b)), vec3(0.2126, 0.7152, 0.0722))*k; w += k;
  }
  s = pow(max(s/w, 0.0), 1.0/3.0);
  o = vec4(s, s, s, s);
}`;
const FLOW_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
uniform sampler2D uCur, uPrev, uOld; uniform vec2 uTexel; uniform float uValid, uSmooth;
float L(sampler2D s, vec2 uv){ return texture(s, uv).w; }
void main(){
  float a = 0.0, b = 0.0, c = 0.0, d = 0.0, e = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++){
    vec2 uv = vUv + vec2(x, y)*uTexel;
    float ix = (L(uCur, uv + vec2(uTexel.x, 0)) - L(uCur, uv - vec2(uTexel.x, 0)))*0.5;
    float iy = (L(uCur, uv + vec2(0, uTexel.y)) - L(uCur, uv - vec2(0, uTexel.y)))*0.5;
    float it = L(uCur, uv) - L(uPrev, uv);
    float k = exp(-float(x*x + y*y)/6.0);
    a += ix*ix*k; b += ix*iy*k; c += iy*iy*k; d += ix*it*k; e += iy*it*k;
  }
  float det = a*c - b*b + 1e-6, reg = 2e-4;
  vec2 f = -vec2((c + reg)*d - b*e, (a + reg)*e - b*d)/(det + reg*(a + c) + reg*reg);
  f = clamp(f, vec2(-1.5), vec2(1.5))*uTexel;
  vec2 old = texture(uOld, vUv).xy;
  o = vec4(mix(old, f, uValid*uSmooth), 0.0, 1.0);
}`;
const COPY_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uS; void main(){ o = texture(uS, vUv); }`;

const UPDATE_FS = `#version 300 es
precision highp float; precision highp int;
${COMMON}
out vec4 o;
uniform sampler2D uState, uGD, uFlow, uHF;
uniform vec2 uSize, uHalf, uFeather;
uniform float uCrop, uDt, uFrame, uInit, uHz, uZ, uVol;
uniform vec2 uMeanSky, uMeanFog, uSkyV, uSkyV2, uFogV;
uniform float uFlowGain, uCap, uPar;
uniform float uOvs, uOutD, uDepth, uFogTop, uFogThick, uTop, uHasHF;
uniform vec3 uCamPos, uCamF, uCamR, uCamU;
uniform vec2 uTan;

vec2 toUV(vec2 xy){ return vec2(0.5 + xy.x/(2.0*uHalf.x), 0.5 - xy.y/(2.0*uHalf.y)); }
vec3 gd(vec2 u, float lod){ return textureLod(uGD, vec2(0.5 + (u.x - 0.5)*uCrop, u.y), lod).rgb; }
float lum(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }

// density of the medium at a view-local point: luminance-weighted, full inside the frame, fading to zero at the overscan bound
float density(vec3 p){
  vec2 u = toUV(p.xy);
  float d = smoothstep(0.06, 0.85, lum(gd(clamp(u, 0.0, 1.0), 1.5)));
  vec2 e = abs(p.xy)/uHalf; float m = max(e.x, e.y);
  float inside = 1.0 - smoothstep(0.92, 1.06, m);
  float edge = mix(uOutD, 1.0, inside)*(1.0 - smoothstep(uOvs*(1.0 - uFeather.x*2.0), uOvs, m));
  edge *= 1.0 - smoothstep(0.88, 1.0, abs(p.z)/uZ);
  return (uVol + d)*edge;
}

// ---- the baked ground (vikos-bake height.png: R,G = 16-bit height, world units), x,z in [-1.2, 1.2]
float hfTexel(ivec2 i){ vec4 c = texelFetch(uHF, clamp(i, ivec2(0), textureSize(uHF, 0) - 1), 0); return (c.r*255.0*256.0 + c.g*255.0)/65535.0; }
float hfAt(vec2 xz){
  vec2 o = max(abs(xz) - 1.2, 0.0);
  vec2 g = clamp(xz/2.4 + 0.5, 0.0, 1.0)*vec2(textureSize(uHF, 0) - 1); ivec2 i0 = ivec2(floor(g)); vec2 f = g - vec2(i0);
  float h = mix(mix(hfTexel(i0), hfTexel(i0 + ivec2(1, 0)), f.x), mix(hfTexel(i0 + ivec2(0, 1)), hfTexel(i0 + ivec2(1, 1)), f.x), f.y);
  if (uHasHF < 0.5) h = 0.1;
  return h + 0.18*length(o) + 0.02;                                  // a rising rim keeps a horizon outside the bake
}
float march(vec3 O, vec3 D){
  float t = 0.5, prev = t;
  for (int i = 0; i < 56; i++){
    vec3 p = O + D*t;
    if (p.y < hfAt(p.xz)){
      float a = prev, b = t;
      for (int k = 0; k < 5; k++){ float m = 0.5*(a + b); vec3 q = O + D*m; if (q.y < hfAt(q.xz)) b = m; else a = m; }
      return 0.5*(a + b);
    }
    prev = t; t += max(0.04, 0.06*t);
  }
  return -1.0;
}
// where along its camera ray a particle at view position u lives: sky = far curved dome, fog = a thick layer under uFogTop,
// terrain = soft, thin-density particles on the heightfield. Returns (z in view space, type 0 sky | 1 fog | 2 terrain)
vec2 place(vec2 u, float r1, float r2){
  float dx = (u.x - 0.5)*2.0, dy = mix((uHz - u.y)*2.0, (0.5 - u.y)*2.0, uTop);
  vec3 D = normalize(uCamF + uCamR*(dx*uTan.x) + uCamU*(dy*uTan.y)), O = uCamPos;
  float tH = march(O, D);
  float tf = D.y < -0.002 ? (uFogTop - O.y)/D.y : 1e3;
  float typ, t;
  if (tH < 0.0 && tf > 14.0){
    typ = 0.0; t = mix(13.0, 6.0, smoothstep(0.0, 0.6, D.y))*(1.0 + 0.3*(r1 - 0.5)*uDepth);
  } else if (tH >= 0.0 && tH < tf){
    typ = 2.0; t = tH + (r1 - 0.5)*0.7*uDepth;
  } else {
    typ = 1.0; float tEnd = tH >= 0.0 ? tH : 14.0;
    t = min(tf + (-log(1.0 - 0.985*r1))*uFogThick*uDepth, tEnd - 0.02);
  }
  t = max(t, 0.5);
  float ta = t*dot(D, uCamF);
  float zFront = 0.62 - 1.6*clamp((log(max(ta, 0.3)) - 0.693)/1.872, 0.0, 1.0);
  float zTop = 0.75*clamp((O.y + D.y*t - 0.25)/0.7, -0.5, 1.0);
  float zm = mix(zFront, zTop, uTop);
  float z = uZ*clamp(-0.15 + (zm + 0.15)*uDepth, -0.97, 0.97);
  return vec2(z, typ);
}

void main(){
  ivec2 tc = ivec2(gl_FragCoord.xy);
  uint id = uint(tc.y)*uint(uSize.x) + uint(tc.x);
  vec4 s = texelFetch(uState, tc, 0);
  uint sd = id*747796405u + uint(uFrame)*2891336453u + 12345u;
  bool respawn = uInit > 0.5;
  float life = lifeOf(id);
  float typ = floor(s.w/100.0 + 0.001);
  vec3 p = s.xyz; float age = s.w - typ*100.0 + uDt;
  if (!respawn){
    vec2 u = toUV(p.xy);
    float d = density(p);
    sd += 17u;
    if (age > life || abs(p.x) > uHalf.x*uOvs || abs(p.y) > uHalf.y*uOvs || hash(sd) < uDt*1.1*(1.0 - clamp(d/0.45, 0.0, 1.0))) respawn = true;
    else {
      vec2 f = vec2(0.0); vec2 tx = vec2(0.012);
      f += texture(uFlow, u).xy*0.4;
      f += texture(uFlow, u + vec2(tx.x, 0.0)).xy*0.15 + texture(uFlow, u - vec2(tx.x, 0.0)).xy*0.15;
      f += texture(uFlow, u + vec2(0.0, tx.y)).xy*0.15 + texture(uFlow, u - vec2(0.0, tx.y)).xy*0.15;
      float sky = (1.0 - smoothstep(uHz - 0.05, uHz + 0.05, u.y));
      f -= mix(uMeanFog, uMeanSky, sky);
      vec2 q2 = abs(u - 0.5)*2.0; f *= 1.0 - smoothstep(0.75, 0.95, max(q2.x, q2.y));
      vec2 uvs = f*24.0*uFlowGain*mix(1.0, 0.8, sky) + mix(uFogV, mix(uSkyV, uSkyV2, smoothstep(0.35, 0.9, p.z/(2.0*uZ) + 0.5)), sky);
      float zf = clamp(p.z/(2.0*uZ) + 0.5, 0.0, 1.0);
      uvs *= mix(1.0 - uPar, 1.0 + uPar, zf);
      vec2 w = uvs*vec2(2.0*uHalf.x, -2.0*uHalf.y);
      float l = length(w); if (l > uCap) w *= uCap/l;
      w *= mix(smoothstep(0.30, 0.55, lum(gd(u, 2.0))), 1.0, sky);
      p.xy += w*uDt;
    }
  }
  if (respawn){
    sd += 101u;
    vec3 best = vec3(0.0);
    for (int i = 0; i < 8; i++){
      sd = sd*1664525u + 1013904223u;
      vec3 c = vec3((hash(sd)*2.0 - 1.0)*uHalf.x*uOvs, (hash(sd ^ 0x68bc21ebu)*2.0 - 1.0)*uHalf.y*uOvs, 0.0);
      best = c;
      if (hash(sd ^ 0x967a889bu) < density(c)*0.8) break;
    }
    // depth: from the ray through this point, marched over the baked ground (sky dome, fog layer, soft terrain)
    vec2 pl = place(toUV(best.xy), hash(sd ^ 0x1b873593u), hash(sd ^ 0xcc9e2d51u));
    best.z = pl.x; typ = pl.y;
    p = best;
    age = uInit > 0.5 ? hash(id ^ 0x51ed270bu)*life : 0.0;
  }
  o = vec4(p, age + typ*100.0);
}`;

// Shared by the point and the ray vertex shaders: one particle -> position, colour in the three
// layer states (mixed by a per-particle threshold: the dissolve goes through the particles), weight.
const SHADE = `#version 300 es
precision highp float; precision highp int;
${COMMON}
${LAB}
uniform sampler2D uState, uGD, uOrig;
uniform vec2 uSize, uHalf;
uniform mat3 uRot;
uniform float uCrop, uTanF, uCamD, uFocalD, uLens, uAspect, uFrame, uWScale, uZ, uPaint, uH;
uniform float uColor, uSpread, uRays, uPush, uVW, uScatter, uRayGain, uRayLen, uRayFrac, uRayWidth;
uniform float uHz, uTerr, uSatLim, uGdLod, uDofK, uDustSize, uHaze, uTurn, uFadeIn, uFadeOut, uHW;
uniform vec3 uSunW, uSunLab;
out vec4 vA; out vec2 vB; out float vSize;
float lumv(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
vec2 rot2(vec2 v, float a){ float c = cos(a), s = sin(a); return vec2(c*v.x - s*v.y, s*v.x + c*v.y); }
float dissolve(float amt, float r){ return smoothstep(r - 0.12, r + 0.12, amt*1.24 - 0.12); }

struct Pt { vec3 P; vec2 ndc; vec2 jit; vec3 lab; vec3 sup; float w; float cocPx; float Ld; float sa; };

Pt shade(uint id){
  Pt o;
  ivec2 tc = ivec2(int(id) % int(uSize.x), int(id) / int(uSize.x));
  vec4 s = texelFetch(uState, tc, 0);
  float typ = floor(s.w/100.0 + 0.001), age = s.w - typ*100.0;
  s.w = age;
  vec3 pv = vec3(s.xy*(uCamD - s.z)/uCamD, s.z);
  vec3 P = uRot*pv;
  float dz = uCamD - P.z;
  vec2 ndc = P.xy/(dz*uTanF); ndc.x /= uAspect;
  uint sd = id*2654435761u + uint(uFrame)*40503u + 7u;
  vec2 u = vec2(0.5 + s.x/(2.0*uHalf.x), 0.5 - s.y/(2.0*uHalf.y));
  vec2 uc = clamp(u, 0.0, 1.0);
  vec2 cu = vec2(0.5 + (uc.x - 0.5)*uCrop, uc.y);
  vec3 lo = toLab(textureLod(uOrig, cu, 0.0).rgb), lg0 = toLab(textureLod(uGD, cu, 0.0).rgb);
  vec3 lgs = toLab(textureLod(uGD, cu, uGdLod).rgb);          // the GD colour smoothed before any push: no posterised bands
  vec3 lg = lg0;
  // outside the frame the colour fades into the scene's own haze: sky above the horizon, fog below
  vec2 ea = abs(u - 0.5)*2.0; float fm = mix(max(ea.x, ea.y), pow(pow(ea.x, 2.5) + pow(ea.y, 2.5), 0.4), uTurn);   // turned: a rounded, wide fade, never a rectangle
  float fr = 1.0 - uHaze*smoothstep(mix(0.97, uFadeIn, uTurn), mix(1.16, uFadeOut, uTurn), fm);
  float skyAmt = 1.0 - smoothstep(uHz - 0.12, uHz + 0.12, u.y);
  vec3 hzO = mix(mix(toLab(textureLod(uOrig, vec2(0.5, 0.85), 8.0).rgb), toLab(textureLod(uOrig, vec2(0.5, 0.53), 8.0).rgb), uHW), toLab(textureLod(uOrig, vec2(0.5, 0.1), 8.0).rgb), skyAmt);
  vec3 hzG = mix(mix(toLab(textureLod(uGD, vec2(0.5, 0.85), 8.0).rgb), toLab(textureLod(uGD, vec2(0.5, 0.53), 8.0).rgb), uHW), toLab(textureLod(uGD, vec2(0.5, 0.1), 8.0).rgb), skyAmt);
  float Co = length(lo.yz), Cg = length(lg.yz);
  vec2 ho = lo.yz/max(Co, 1e-4), hg = lg.yz/max(Cg, 1e-4);
  // real: 70/30 original/GD, hue held by the original so forest stays green
  float wg = max(uPaint*0.3, 1.0 - smoothstep(0.004, 0.03, Co));
  vec2 hr = normalize(mix(ho, hg, wg) + vec2(1e-5));
  vec3 real = vec3(mix(lo.x, lg.x, uPaint), hr*mix(Co, Cg, uPaint));
  // supernatural: the GD colour pushed in chroma, hue turned a little with lightness
  // (smoothed GD: chroma and hue from the blurred field, then a soft tanh chroma ceiling instead of a hard clamp)
  float Cgs = length(lgs.yz); vec2 hgs = lgs.yz/max(Cgs, 1e-4);
  float Lg = mix(lg0.x, lgs.x, 0.6);
  float Ls = 0.5 + (Lg - 0.5)*(1.0 + 0.15*uPush);
  vec2 hs = rot2(hgs, uPush*0.4*(lgs.x - 0.6));
  float Cs = uSatLim*tanh((Cgs*(1.0 + 1.2*uPush) + 0.025*uPush)/uSatLim);
  vec3 sup = vec3(Ls, hs*Cs);
  real = mix(hzO, real, fr); sup = mix(vec3(hzG.x, hzG.yz*(1.0 + 0.6*uPush)), sup, fr);
  float h1 = hash(id ^ 0x2545f491u);
  float n = 0.5 + 0.25*sin(6.0*u.x + 2.5*sin(4.0*u.y + s.z)) + 0.25*sin(8.0*u.y + 2.0*sin(3.0*u.x - s.z*1.5));
  float mc = dissolve(uColor, 0.35*h1 + 0.65*n);
  float sa = dissolve(uSpread, 0.5*hash(id ^ 0x3c6ef372u) + 0.5*(1.0 - n));
  float dzc = uCamD - P.z*uDofK;                       // focus sees a compressed depth range: the deep layers stay readable
  float coc = uLens*abs(dzc - uFocalD)/(dzc*uFocalD*uTanF);
  coc *= mix(1.0, 1.8, sa);
  float h3 = hash(sd ^ 0x7f4a7c15u);
  float scat = uScatter*sa*(0.2 + 1.6*h3*h3);
  float r = sqrt(hash(sd ^ 0x5bd1e995u))*coc + scat;
  float a = 6.2831853*hash(sd*1664525u + 1013904223u + 0xa511e9b3u);
  vec2 jit = vec2(cos(a)*r/uAspect, sin(a)*r);
  float Ld = lumv(textureLod(uGD, cu, 1.5).rgb);
  float op = 0.25 + 0.75*smoothstep(0.04, 0.5, Ld);
  float life = lifeOf(id);
  float fade = smoothstep(0.0, 0.8, s.w)*(1.0 - smoothstep(life - 1.2, life, s.w));
  float zf = clamp(s.z/(2.0*uZ) + 0.5, 0.0, 1.0);
  float cocPx = (coc + scat)*uH*0.5;
  o.P = P; o.ndc = ndc; o.jit = jit; o.lab = mix(real, sup, mc); o.sup = sup;
  float tw = typ > 1.5 ? uTerr : 1.0;                  // terrain: low-density, soft, never solid
  o.w = op*fade*(0.7 + 0.6*zf)*tw/(1.0 + 0.5*cocPx)*uWScale*uVW*mix(1.0, 0.75, sa);
  o.cocPx = cocPx; o.Ld = Ld; o.sa = sa;
  return o;
}
`;
const POINT_VS = `${SHADE}
void main(){
  uint id = uint(gl_VertexID);
  Pt p = shade(id);
  // dust: round coloured specks of varied size (most small, a few large), with a little more chroma so they read as dots
  float h = hash(id ^ 0x6a09e667u);
  float size = 1.0 + p.sa*uDustSize*(0.4 + 4.6*h*h*h);
  float wb = 1.0 + 0.6*p.sa*(size - 1.0);
  vec3 lab = p.lab; lab.yz *= 1.0 + 0.35*p.sa;
  vA = vec4(lab*p.w*wb, p.w*wb); vB = vec2(p.w*wb*p.cocPx, 0.0);
  gl_Position = vec4(p.ndc + p.jit, 0.0, 1.0); gl_PointSize = size;
}`;
// rays: a line from the particle along the light direction, weight falling to zero at the tail
const RAY_VS = `${SHADE}
void main(){
  // rays are trails of dots along the light direction: three specks per ray particle at varied distances, sun-warmed
  uint id = uint(gl_VertexID/3); uint k = uint(gl_VertexID%3);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = vec4(0.0); vB = vec2(0.0); gl_PointSize = 1.0;
  if (hash(id ^ 0x9e3779b1u) > uRayFrac*uRays) return;
  Pt p = shade(id);
  if (hash(id ^ 0x85ebca6bu) > smoothstep(0.22, 0.6, p.Ld)) return;
  float hl = hash(id ^ 0xc2b2ae35u);
  float len = uRayLen*(0.6 + 1.8*hl*hl);
  float sf = (float(k) + hash(id*3u + k + 77u))/3.0;
  vec3 Q = p.P + uSunW*len*sf;
  float dz2 = max(uCamD - Q.z, 0.35);
  vec2 n2 = Q.xy/(dz2*uTanF); n2.x /= uAspect;
  vec2 dir = n2 - p.ndc; vec2 perp = normalize(vec2(-dir.y*uAspect, dir.x/uAspect) + vec2(1e-6))*(hash(id*3u + k ^ 0x27d4eb2fu) - 0.5)*2.0*uRayWidth;
  vec3 lab = mix(p.sup, uSunLab, 0.3 + 0.35*sf); lab.x = min(lab.x*1.08, 0.97); lab.yz *= 1.25;
  float hs = hash(id*3u + k ^ 0x1234567u);
  float size = 1.0 + uDustSize*(0.5 + 3.5*hs*hs);
  float w = p.w*uRayGain*uRays*3.0*(1.0 - 0.5*sf)*(1.0 + 0.5*(size - 1.0));
  vA = vec4(lab*w, w); vB = vec2(w*p.cocPx*0.3, 0.0);
  gl_Position = vec4(n2 + p.jit*0.4 + perp, 0.0, 1.0); gl_PointSize = size;
}`;
const POINT_FS = `#version 300 es
precision highp float; in vec4 vA; in vec2 vB; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
void main(){
  float a = 1.0 - smoothstep(0.55, 1.0, length(gl_PointCoord*2.0 - 1.0));   // round specks, never squares
  o0 = vA*a; o1 = vec4(vB*a, 0.0, 0.0);
}`;

// ---- round 7 poses: ONE particle set shared by two views. Particle id exists in view A's state and in view B's state;
// at rest it sits in A's picture; in the dissolve its position and colour travel A -> B through a scattered state.
const POSE_HEAD = `#version 300 es
precision highp float; precision highp int;
${COMMON}
${LAB}
uniform vec2 uSize;
uniform mat3 uRot;
uniform float uTanF, uCamD, uFocalD, uLens, uAspect, uFrame, uWScale, uPaint, uH, uPush, uScatter, uRayGain, uRayLen, uRayFrac, uRayWidth;
uniform float uRays, uTerr, uSatLim, uGdLod, uDofK, uDustSize, uHaze, uTurn, uFadeIn, uFadeOut, uHW, uAmt, uWin, uFlight, uCurl, uDrift, uFlightDust, uFlightChroma, uFlightLens, uFlightHue;
uniform vec3 uSunWA, uSunWB, uSunLab;
out vec4 vA; out vec2 vB;
float lumv(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
vec2 rot2(vec2 v, float a){ float c = cos(a), s = sin(a); return vec2(c*v.x - s*v.y, s*v.x + c*v.y); }
float dissolve(float amt, float r){ return smoothstep(r - 0.12, r + 0.12, amt*1.24 - 0.12); }
struct Pt { vec3 P; vec2 ndc; vec2 jit; vec3 lab; vec3 sup; float w; float cocPx; float Ld; float sa; };
`;
const poseShade = (S) => `
uniform sampler2D uState${S}, uGD${S}, uOrig${S};
uniform vec2 uHalf${S}; uniform float uCrop${S}, uHz${S}, uZ${S}, uMc${S}, uSp${S};
Pt shade${S}(uint id){
  Pt o;
  ivec2 tc = ivec2(int(id) % int(uSize.x), int(id) / int(uSize.x));
  vec4 s = texelFetch(uState${S}, tc, 0);
  float typ = floor(s.w/100.0 + 0.001), age = s.w - typ*100.0;
  s.w = age;
  vec3 pv = vec3(s.xy*(uCamD - s.z)/uCamD, s.z);
  vec3 P = uRot*pv;
  float dz = uCamD - P.z;
  vec2 ndc = P.xy/(dz*uTanF); ndc.x /= uAspect;
  uint sd = id*2654435761u + uint(uFrame)*40503u + 7u;
  vec2 u = vec2(0.5 + s.x/(2.0*uHalf${S}.x), 0.5 - s.y/(2.0*uHalf${S}.y));
  vec2 uc = clamp(u, 0.0, 1.0);
  vec2 cu = vec2(0.5 + (uc.x - 0.5)*uCrop${S}, uc.y);
  vec3 lo = toLab(textureLod(uOrig${S}, cu, 0.0).rgb), lg0 = toLab(textureLod(uGD${S}, cu, 0.0).rgb);
  vec3 lgs = toLab(textureLod(uGD${S}, cu, uGdLod).rgb);
  vec3 lg = lg0;
  vec2 ea = abs(u - 0.5)*2.0; float fm = mix(max(ea.x, ea.y), pow(pow(ea.x, 2.5) + pow(ea.y, 2.5), 0.4), uTurn);
  float fr = 1.0 - uHaze*smoothstep(mix(0.97, uFadeIn, uTurn), mix(1.16, uFadeOut, uTurn), fm);
  float skyAmt = 1.0 - smoothstep(uHz${S} - 0.12, uHz${S} + 0.12, u.y);
  vec3 hzO = mix(mix(toLab(textureLod(uOrig${S}, vec2(0.5, 0.85), 8.0).rgb), toLab(textureLod(uOrig${S}, vec2(0.5, 0.53), 8.0).rgb), uHW), toLab(textureLod(uOrig${S}, vec2(0.5, 0.1), 8.0).rgb), skyAmt);
  vec3 hzG = mix(mix(toLab(textureLod(uGD${S}, vec2(0.5, 0.85), 8.0).rgb), toLab(textureLod(uGD${S}, vec2(0.5, 0.53), 8.0).rgb), uHW), toLab(textureLod(uGD${S}, vec2(0.5, 0.1), 8.0).rgb), skyAmt);
  float Co = length(lo.yz), Cg = length(lg.yz);
  vec2 ho = lo.yz/max(Co, 1e-4), hg = lg.yz/max(Cg, 1e-4);
  float wg = max(uPaint*0.3, 1.0 - smoothstep(0.004, 0.03, Co));
  vec2 hr = normalize(mix(ho, hg, wg) + vec2(1e-5));
  vec3 real = vec3(mix(lo.x, lg.x, uPaint), hr*mix(Co, Cg, uPaint));
  float Cgs = length(lgs.yz); vec2 hgs = lgs.yz/max(Cgs, 1e-4);
  float Lg = mix(lg0.x, lgs.x, 0.6);
  float Ls = 0.5 + (Lg - 0.5)*(1.0 + 0.15*uPush);
  vec2 hs = rot2(hgs, uPush*0.4*(lgs.x - 0.6));
  float Cs = uSatLim*tanh((Cgs*(1.0 + 1.2*uPush) + 0.025*uPush)/uSatLim);
  vec3 sup = vec3(Ls, hs*Cs);
  float lift = 1.0 - smoothstep(0.12, 0.5, Ls);   // supernatural shadows are deep indigo with texture, never black slabs
  sup.x += lift*0.17; sup.yz += lift*vec2(0.018, -0.05);
  real = mix(hzO, real, fr); sup = mix(vec3(hzG.x, hzG.yz*(1.0 + 0.6*uPush)), sup, fr);
  float h1 = hash(id ^ 0x2545f491u);
  float n = 0.5 + 0.25*sin(6.0*u.x + 2.5*sin(4.0*u.y + s.z)) + 0.25*sin(8.0*u.y + 2.0*sin(3.0*u.x - s.z*1.5));
  float mc = dissolve(uMc${S}, 0.35*h1 + 0.65*n);
  float sa = dissolve(uSp${S}, 0.5*hash(id ^ 0x3c6ef372u) + 0.5*(1.0 - n));
  float dzc = uCamD - P.z*uDofK;
  float coc = uLens*abs(dzc - uFocalD)/(dzc*uFocalD*uTanF);
  coc *= mix(1.0, 1.8, sa);
  float h3 = hash(sd ^ 0x7f4a7c15u);
  float scat = uScatter*sa*(0.2 + 1.6*h3*h3);
  float r = sqrt(hash(sd ^ 0x5bd1e995u))*coc + scat;
  float a = 6.2831853*hash(sd*1664525u + 1013904223u + 0xa511e9b3u);
  vec2 jit = vec2(cos(a)*r/uAspect, sin(a)*r);
  float Ld = lumv(textureLod(uGD${S}, cu, 1.5).rgb);
  float op = 0.25 + 0.75*smoothstep(0.04, 0.5, Ld);
  float life = lifeOf(id);
  float fade = smoothstep(0.0, 0.8, s.w)*(1.0 - smoothstep(life - 1.2, life, s.w));
  float zf = clamp(s.z/(2.0*uZ${S}) + 0.5, 0.0, 1.0);
  float cocPx = (coc + scat)*uH*0.5;
  o.P = P; o.ndc = ndc; o.jit = jit; o.lab = mix(real, sup, mc); o.sup = sup;
  float tw = typ > 1.5 ? uTerr : 1.0;
  o.w = op*fade*(0.7 + 0.6*zf)*tw/(1.0 + 0.5*cocPx)*uWScale*mix(1.0, 0.75, sa);
  o.cocPx = cocPx; o.Ld = Ld; o.sa = sa;
  return o;
}`;
const POSE_PAIR = `
vec2 curl2(vec2 p, float ph){
  float a = 3.1*p.x + ph, b = 2.7*p.y - 0.7*ph, c = 6.3*p.y + 1.7*ph, d = 5.9*p.x - ph;
  float dx = 3.1*cos(a)*cos(b) - 2.95*sin(c)*sin(d);
  float dy = -2.7*sin(a)*sin(b) + 3.15*cos(c)*cos(d);
  return vec2(dy, -dx);
}
struct Mg { vec2 ndc; vec3 P; vec3 lab; vec3 sup; float w; float cocPx; float Ld; float sa; float b; float t; vec3 sunW; };
Mg mergePair(uint id){
  Pt a = shadeA(id); Mg m;
  if (uAmt < 0.0005){
    m.ndc = a.ndc + a.jit; m.P = a.P; m.lab = a.lab; m.sup = a.sup; m.w = a.w; m.cocPx = a.cocPx; m.Ld = a.Ld; m.sa = a.sa; m.b = 0.0; m.t = 0.0; m.sunW = uSunWA;
    return m;
  }
  Pt c = shadeB(id);
  vec2 q = a.ndc;
  float n = 0.5 + 0.25*sin(3.1*q.x + 2.0*sin(2.3*q.y)) + 0.25*sin(3.7*q.y + 1.7*sin(2.0*q.x));
  float r = 0.8*hash(id ^ 0x2f1d3a55u) + 0.2*n;
  float t = clamp((uAmt - r*(1.0 - uWin))/uWin, 0.0, 1.0);
  float e = t*t*(3.0 - 2.0*t), b = 4.0*t*(1.0 - t);
  b = pow(b, 0.8);
  vec3 sw = mix(uSunWA, uSunWB, e);
  vec2 ndc = mix(a.ndc, c.ndc, e);
  float ang = 6.2831853*hash(id ^ 0x7a3c91d5u), rr = hash(id ^ 0x1f83d9abu); rr = rr*rr*(0.35 + 0.65*hash(id ^ 0x5be0cd19u));
  vec2 rd = vec2(cos(ang)/uAspect, sin(ang))*rr;
  vec2 sunScr = vec2(sw.x/uAspect, sw.y)/(uCamD*uTanF);
  float stay = hash(id ^ 0x51ed270bu);                                 // round 7b: about a third of the dots barely leave, so each view's large shapes survive the middle of the dissolve
  vec2 off = (curl2(ndc*1.1, uFrame*0.012)*uCurl + rd*uFlight)*(0.18 + 0.82*smoothstep(0.3, 0.75, stay)) + sunScr*uDrift*(0.2 + hash(id ^ 0x3c6ef35fu));
  m.sa = max(mix(a.sa, c.sa, e), b*uFlightDust);
  vec3 lab = mix(a.lab, c.lab, e);
  lab = mix(lab, mix(a.sup, c.sup, e), 0.45*b);                        // in flight the dots lean to their supernatural colour but keep their own lightness structure
  lab.x = 0.5 + (lab.x - 0.5)*(1.0 + 1.0*b); lab.yz *= 1.0 + uFlightChroma*b;
  float hueN = sin(5.0*q.x + 2.0*sin(3.0*q.y + 1.3)) + sin(4.0*q.y - 2.2*sin(2.5*q.x));   // coherent hue patches across the picture
  lab.yz = rot2(lab.yz, ((hash(id ^ 0x4d2c6dd1u) - 0.5)*1.5 + 1.6*hueN)*uFlightHue*b);   // round 7b: hue variety, patchy and per dot
  m.ndc = ndc + off*b + mix(a.jit, c.jit, e)*(1.0 + uFlightLens*b);
  m.P = mix(a.P, c.P, e); m.lab = lab; m.sup = mix(a.sup, c.sup, e);
  m.w = mix(a.w, c.w, e)*(1.0 - 0.3*b); m.cocPx = mix(a.cocPx, c.cocPx, e); m.Ld = mix(a.Ld, c.Ld, e); m.b = b; m.t = t; m.sunW = sw;
  return m;
}`;
const POSE_COMMON = POSE_HEAD + poseShade('A') + poseShade('B') + POSE_PAIR;
const POSE_POINT_VS = `${POSE_COMMON}
void main(){
  uint id = uint(gl_VertexID);
  Mg p = mergePair(id);
  float h = hash(id ^ 0x6a09e667u);
  float size = 1.0 + p.sa*uDustSize*(0.4 + 4.6*h*h*h);
  float wb = 1.0 + 0.6*p.sa*(size - 1.0);
  vec3 lab = p.lab; lab.yz *= 1.0 + 0.35*p.sa;
  vA = vec4(lab*p.w*wb, p.w*wb); vB = vec2(p.w*wb*p.cocPx, 0.0);
  gl_Position = vec4(p.ndc, 0.0, 1.0); gl_PointSize = size;
}`;
const POSE_RAY_VS = `${POSE_COMMON}
void main(){
  uint id = uint(gl_VertexID/3); uint k = uint(gl_VertexID%3);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = vec4(0.0); vB = vec2(0.0); gl_PointSize = 1.0;
  if (hash(id ^ 0x9e3779b1u) > uRayFrac*uRays) return;
  Mg p = mergePair(id);
  if (p.b < 0.05) return;
  if (hash(id ^ 0x85ebca6bu) > smoothstep(0.1, 0.4, p.Ld)) return;
  float hl = hash(id ^ 0xc2b2ae35u);
  float len = uRayLen*(0.6 + 1.8*hl*hl);
  float sf = (float(k) + hash(id*3u + k + 77u))/3.0;
  float dz2 = max(uCamD - p.P.z, 0.35);
  vec2 sunScr = vec2(p.sunW.x/uAspect, p.sunW.y)/(dz2*uTanF);
  vec2 n2 = p.ndc + sunScr*len*sf;
  vec2 dir = n2 - p.ndc; vec2 perp = normalize(vec2(-dir.y*uAspect, dir.x/uAspect) + vec2(1e-6))*(hash(id*3u + k ^ 0x27d4eb2fu) - 0.5)*2.0*uRayWidth;
  vec3 lab = mix(p.sup, uSunLab, 0.3 + 0.35*sf); lab.x = min(lab.x*1.08, 0.97); lab.yz *= 1.7;
  float hs = hash(id*3u + k ^ 0x1234567u);
  float size = 1.0 + uDustSize*(0.5 + 3.5*hs*hs);
  float w = p.w*uRayGain*uRays*3.0*p.b*(1.0 - 0.5*sf)*(1.0 + 0.5*(size - 1.0));
  vA = vec4(lab*w, w); vB = vec2(w*p.cocPx*0.3, 0.0);
  gl_Position = vec4(n2 + perp, 0.0, 1.0); gl_PointSize = size;
}`;

const ORIG = `
uniform sampler2D uOrig; uniform float uCrop, uFF, uFe, uBgL;
vec3 origLab(vec2 uv, float lod){
  vec2 q = (uv - 0.5)/uFF + 0.5;
  float m = 1.0 - smoothstep(1.0 - uFe, 1.0, max(abs(q.x - 0.5), abs(q.y - 0.5))*2.0);
  return mix(vec3(uBgL, 0.0, 0.0), toLab(textureLod(uOrig, vec2(0.5 + (q.x - 0.5)*uCrop, 1.0 - q.y), lod).rgb), m);
}`;
const DECAY_FS = `#version 300 es
precision highp float; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
uniform sampler2D uP0, uP1; uniform float uDecay;
void main(){ ivec2 t = ivec2(gl_FragCoord.xy); o0 = texelFetch(uP0, t, 0)*uDecay; o1 = texelFetch(uP1, t, 0)*uDecay; }`;
const FILL_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
${LAB}${ORIG}
uniform sampler2D uA0, uA1;
uniform float uScale, uK, uGrain, uDetail, uBase, uColorMix, uHazeAmt, uTanF, uAspect, uSat, uTurn, uHW;
uniform mat3 uM; uniform sampler2D uGD, uOrigH, uGDN; uniform float uSeed, uAmbGrain, uDetailGD;
float h21(vec2 p){ p = fract(p*vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y)*p.x); }
// beyond the volume the medium continues as the scene's own fog and sky colour, by the direction you look in
vec3 hazeLab(vec2 uv){
  vec3 ray = vec3((uv.x*2.0 - 1.0)*uAspect*uTanF, (uv.y*2.0 - 1.0)*uTanF, -1.0);
  float el = normalize(ray*uM).y;                                  // elevation in the landscape own frame
  vec3 so = toLab(textureLod(uOrigH, vec2(0.5, 0.1), 8.0).rgb), fo = toLab(textureLod(uOrigH, vec2(0.5, 0.85), 8.0).rgb), ho = toLab(textureLod(uOrigH, vec2(0.5, 0.53), 8.0).rgb);
  vec3 sg = toLab(textureLod(uGD, vec2(0.5, 0.1), 8.0).rgb), fg = toLab(textureLod(uGD, vec2(0.5, 0.85), 8.0).rgb), hg = toLab(textureLod(uGD, vec2(0.5, 0.53), 8.0).rgb);
  sg.yz *= 1.0 + 0.6*uSat; fg.yz *= 1.0 + 0.6*uSat; hg.yz *= 1.0 + 0.6*uSat;
  float k = smoothstep(-0.12, 0.3, el), band = exp(-pow((el - 0.03)/0.11, 2.0))*uHW*1.3;   // fog below, warm horizon band, sky above
  vec3 o = mix(fo, so, k), g = mix(fg, sg, k);
  o = mix(o, ho, min(band, 0.85)); g = mix(g, hg, min(band, 0.85));
  return mix(o, g, uColorMix);
}
void main(){
  vec3 bg = mix(vec3(uBgL, 0.0, 0.0), hazeLab(vUv), uHazeAmt);
  bg = mix(origLab(vUv, 5.0), bg, uTurn);   // at the true angle the fill under the particles is the picture itself; haze takes over as the cube turns
  vec3 col = mix(origLab(vUv, 4.5), bg, uBase);
  for (int i = 8; i >= 0; i--){
    vec4 s = textureLod(uA0, vUv, float(i));
    float w = s.w*uScale;
    vec3 m = s.rgb/max(s.w, 1e-6);
    float cap = i == 0 ? 0.80 : (i == 1 ? 0.90 : 1.0);
    col = mix(col, m, (1.0 - exp(-uK*w))*cap);
  }
  // cube: outside the particle volume is the dark ground, softly (coverage of a few pixels)
  float cov = 1.0 - exp(-uK*0.9*textureLod(uA0, vUv, 2.0).w*uScale);
  col = mix(col, mix(bg, col, cov), uBase);
  // the haze beyond the volume carries grain too: unresolved particles, not a clean gradient
  col.x *= 1.0 + uBase*(1.0 - cov)*uAmbGrain*(h21(gl_FragCoord.xy + uSeed) - 0.5)*2.0;
  vec4 s0 = texelFetch(uA0, ivec2(gl_FragCoord.xy), 0);
  vec4 sm = textureLod(uA0, vUv, 3.0);
  float w0 = s0.w*uScale, wm = sm.w*uScale;
  float d = (w0 - wm)/(wm + 0.04);
  vec4 c2 = textureLod(uA0, vUv, 2.0), b2 = textureLod(uA1, vUv, 2.0);
  float coc = b2.x/max(c2.w, 1e-6);
  float oof = smoothstep(0.6, 6.0, coc);
  float g = tanh(d*0.9)*uGrain*0.34*(0.6 + 0.4*oof);       // lightness only, bounded, never a hole
  float dark = 1.0 - smoothstep(0.12, 0.5, col.x);
  g *= 1.0 + 2.2*dark;                                        // round 7b: the same particle grain, stronger where the lightness is low, so shadows are dotted not smooth
  col.x *= clamp(1.0 + g, 0.5, 1.5);
  col.x += dark*uGrain*0.5*(h21(gl_FragCoord.xy*1.37 + uSeed*3.1) - 0.5)*(0.5 + 0.5*oof);   // sub-pixel particles that stay unresolved in the deep shadows (same bounded, lightness-led grain as the haze)
  col.yz += dark*uGrain*0.05*vec2(h21(gl_FragCoord.xy + uSeed*1.7) - 0.5, h21(gl_FragCoord.yx + uSeed*2.3) - 0.5);
  col.yz *= 1.0 + dark*0.35*tanh(d*0.9)*uGrain;               // and a little chroma flicker from the same dots
  float hp = origLab(vUv, 0.0).x - origLab(vUv, 2.5).x;
  col.x += uDetail*1.1*hp*(1.0 - oof);
  if (uDetailGD > 0.0){   // poses: the supernatural rest pose is as crisp as its own GD picture, never softer
    vec2 qd = (vUv - 0.5)/uFF + 0.5;
    float md = 1.0 - smoothstep(1.0 - uFe, 1.0, max(abs(qd.x - 0.5), abs(qd.y - 0.5))*2.0);
    vec2 gu = vec2(0.5 + (qd.x - 0.5)*uCrop, 1.0 - qd.y);
    float hg = toLab(textureLod(uGDN, gu, 0.0).rgb).x - toLab(textureLod(uGDN, gu, 2.5).rgb).x;
    col.x += uDetailGD*1.1*hg*md*(1.0 - 0.5*oof);
  }
  o = vec4(col, coc);
}`;
const STATS_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
${LAB}${ORIG}
uniform sampler2D uRes; uniform float uMode;
void main(){
  vec3 c = mod(uMode, 2.0) < 0.5 ? texture(uRes, vUv).xyz : origLab(vUv, 2.0);
  float C = length(c.yz);
  o = uMode < 1.5 ? vec4(c.x, c.x*c.x, C, C*C) : vec4(c.y, c.z, 0.0, 1.0);
}`;
const FINAL_FS = `#version 300 es
precision highp float; in vec2 vUv; out vec4 o;
${LAB}
uniform sampler2D uRes, uSR, uSO, uSR2, uSO2;
uniform float uExp, uMatch, uLow, uHue, uLift;
void main(){
  vec3 c = texture(uRes, vUv).xyz;
  vec4 rl = textureLod(uSR, vUv, 4.0), ql = textureLod(uSO, vUv, 4.0);
  vec4 ra = textureLod(uSR2, vUv, 3.0), qa = textureLod(uSO2, vUv, 3.0);
  c.x += uLow*(ql.x - rl.x);
  c.yz += uHue*(qa.xy - ra.xy);                                   // hue and chroma follow the original's local colour (forest stays green)
  c.yz *= mix(1.0, clamp((ql.z + 0.01)/(rl.z + 0.01), 0.6, 1.7), uLow);
  vec4 r = textureLod(uSR, vec2(0.5), 7.0), q = textureLod(uSO, vec2(0.5), 7.0);
  float sdR = sqrt(max(r.y - r.x*r.x, 1e-5)), sdO = sqrt(max(q.y - q.x*q.x, 1e-5));
  float sdRC = sqrt(max(r.w - r.z*r.z, 1e-6)), sdOC = sqrt(max(q.w - q.z*q.z, 1e-6));
  float L = mix(c.x, q.x + (c.x - r.x)*clamp(sdO/sdR, 0.6, 1.8), uMatch);
  float C = length(c.yz);
  float Cn = mix(C, q.z + (C - r.z)*clamp(sdOC/sdRC, 0.6, 1.8), uMatch);
  vec2 ab = c.yz/max(C, 1e-4)*max(Cn, 0.0);
  L *= uExp;
  float s0 = 0.74;
  L = L < s0 ? L : s0 + (1.0 - s0)*tanh((L - s0)/(1.0 - s0));
  L += 0.028*pow(clamp(1.0 - L, 0.0, 1.0), 3.0);
  float lf = uLift*(1.0 - smoothstep(0.1, 0.46, L));   // supernatural shadows: deep indigo, never black slabs
  L += lf*0.2; ab += lf*vec2(0.02, -0.055);
  vec3 lab = vec3(L, ab);
  for (int i = 0; i < 5; i++){
    vec3 l = toRGBlin(lab);
    if (all(greaterThan(l, vec3(-0.002))) && all(lessThan(l, vec3(1.002)))) break;
    lab.yz *= 0.85;
  }
  o = vec4(toSRGB(toRGBlin(lab)), 1.0);
}`;

// ---------------------------------------------------------------- engine
function parseMotion(j) {
  const m = { fog: [-9 / 540, 0], sky: [16 / 540, 0], skyNear: null, fullFrame: false, heading: 80, az: 62.9, el: 0.6, raw: null };
  if (!j) return m;
  m.heading = j.camera?.heading_deg ?? 80;
  m.az = j.solar?.at_capture?.azimuth_deg ?? 62.9; m.el = j.solar?.at_capture?.elevation_deg ?? 0.6;
  if (Array.isArray(j.layers)) {
    const by = (re) => j.layers.find((l) => re.test(l.id || ''));
    const vec = (l) => l && l.screen_vector_px_per_s_1280x720 && (l.screen_vector_px_per_s_1280x720.at_timelapse_60x || l.screen_vector_px_per_s_1280x720.real_time);
    const fog = vec(by(/^fog/)), sky = vec(by(/alto/)); let near = vec(by(/near/));
    if (near) near = [near[0] * 0.5, near[1] * 0.5];
    if (fog) m.raw = { fog, sky, near };
    m.fullFrame = !!(fog || sky);
    if (fog) m.fog = [fog[0] / 1280, fog[1] / 720];
    if (sky) m.sky = [sky[0] / 1280, sky[1] / 720];
    m.skyNear = near ? [near[0] / 1280, near[1] / 720] : null;
  }
  return m;
}
// world wind (to-bearing, deg) turned into one view's screen vector, in px/s of 1280x720
const TO_BEARING = { fog: 230, sky: 218 };
function viewVec(base, layer, v, heading0) {
  if (!base) return null;
  const tb = TO_BEARING[layer], s0 = Math.sin((tb - heading0) * D2R) || 1e-3;
  const A = Math.abs(base[0] / s0);                         // px/s of the world wind at this time-lapse
  const lat = Math.sin((tb - v.heading) * D2R), fwd = Math.cos((tb - v.heading) * D2R);
  if ((v.pitch || 0) <= -60) return [A * lat, -A * fwd];   // top-down: image up is the heading
  return [A * lat, base[1] * (fwd / (Math.cos((tb - heading0) * D2R) || -0.87))];
}

class VideoTex {
  constructor(gl, el) {
    this.gl = gl; this.el = el; this.last = -1;
    this.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([40, 40, 48, 255]));
  }
  update(force) {
    const gl = this.gl, v = this.el;
    if (!v || v.readyState < 2) return false;
    if (!force && v.currentTime === this.last) return true;
    this.last = v.currentTime;
    gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return true;
  }
}

export function createCloudEngine(canvas, { clips = [], gds = [], spec = {} } = {}) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 is not available');
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('EXT_color_buffer_float missing');
  gl.getExtension('OES_texture_float_linear');
  gl.__tri = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, gl.__tri); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  const motion = parseMotion(spec.motion);
  const manifest = (spec.views && spec.views.length ? spec.views : DEFAULT_VIEWS);
  const P = { ...DEFAULTS };
  const FLAVOUR = { 'as-shot': 0, front: 0, orthogonal: 1, side: 1, 'top-down': 0, top: 0, 'oblique-left': 1, left: 1 };   // 0 real, 1 supernatural, 2 supernatural + dust
  for (const v of manifest) { P['view_' + v.id] = 1; P['view_' + v.id + '_layer'] = FLAVOUR[v.id] ?? 0; }

  const pUpdate = link(gl, VS, UPDATE_FS), pDecay = link(gl, VS, DECAY_FS), pFill = link(gl, VS, FILL_FS), pStats = link(gl, VS, STATS_FS), pFinal = link(gl, VS, FINAL_FS);
  const pSample = link(gl, VS, FLOW_SAMPLE_FS), pFlow = link(gl, VS, FLOW_FS), pCopy = link(gl, VS, COPY_FS);
  const pPoint = link(gl, POINT_VS, POINT_FS), pRay = link(gl, RAY_VS, POINT_FS);
  const pPosePoint = link(gl, POSE_POINT_VS, POINT_FS), pPoseRay = link(gl, POSE_RAY_VS, POINT_FS);
  const vao = gl.createVertexArray();
  const FW = 128, FH = 112, SW = 2048;

  class View {
    constructor(cfg, el, gdEl) {
      Object.assign(this, { cfg, el, gdEl, active: false, wasActive: false, H: 0, count: 0, inited: false, flowMean: [0, 0, 0, 0], flowBuf: null, w: 0, crop: 1 });
      const o = { filter: gl.LINEAR };
      this.cur = target(gl, FW, FH, o); this.prev = target(gl, FW, FH, o); this.flow = pingpong(gl, FW, FH, o);
      this.vidTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.vidTex);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128, 255]));
      this.origTex = new VideoTex(gl, el); this.gdTex = new VideoTex(gl, gdEl);
      this.lastVT = -1; this.hasPrev = false;
      this.motion = this.motionFor();
    }
    motionFor() {
      const r = motion.raw, c = this.cfg, m = {};
      const h0 = motion.heading;
      if (!r || (c.heading === h0 && !(c.pitch || 0))) return { fog: motion.fog, sky: motion.sky, skyNear: motion.skyNear };
      const px = (a) => a && [a[0] / 1280, a[1] / 720];
      m.fog = px(viewVec(r.fog, 'fog', c, h0)) || motion.fog; m.sky = px(viewVec(r.sky, 'sky', c, h0)) || motion.sky;
      m.skyNear = px(viewVec(r.near, 'sky', c, h0)) || null;
      if (c.motion) for (const k of Object.keys(c.motion)) m[k] = [c.motion[k][0] / 1280, c.motion[k][1] / 720];
      return m;
    }
    alloc(millions) {
      const H = Math.round(millions * 1048576 / SW / 256) * 256 || 512;
      if (H === this.H) return;
      this.H = H; this.count = SW * H; this.state = pingpong(gl, SW, H, { internal: gl.RGBA32F, type: gl.FLOAT, filter: gl.NEAREST }); this.inited = false;
    }
    readFlow(dt, first) {
      const el = this.el, vt = el.currentTime, fresh = vt !== this.lastVT;
      const wrapped = this.lastVT >= 0 && Math.abs(vt - this.lastVT) > 0.5;
      if (fresh) {
        gl.bindTexture(gl.TEXTURE_2D, this.vidTex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el);
        const t0 = this.prev; this.prev = this.cur; this.cur = t0;
        fsDraw(gl, pSample, this.cur, { uVid: { tex: this.vidTex }, uCrop: this.crop, uTexel: [1 / el.videoWidth, 1 / el.videoHeight], uBlur: 2.0 });
        if (!this.hasPrev) { fsDraw(gl, pCopy, this.prev, { uS: { tex: this.cur.tex } }); this.hasPrev = true; }
      }
      const valid = fresh && !wrapped && this.lastVT >= 0 ? 1 : 0;
      fsDraw(gl, pFlow, this.flow.write, { uCur: { tex: this.cur.tex }, uPrev: { tex: this.prev.tex }, uOld: { tex: this.flow.read.tex }, uTexel: [1 / FW, 1 / FH], uValid: valid, uSmooth: 0.02 });
      this.flow.swap(); this.lastVT = vt;
      // layer means of the clip's own flow (sky above the horizon, fog below), long EMA: removed in the sim
      if (!this.flowBuf) this.flowBuf = new Float32Array(FW * FH * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.flow.read.fb); gl.readPixels(0, 0, FW, FH, gl.RGBA, gl.FLOAT, this.flowBuf); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const hz = this.cfg.horizon ?? 0.57, hzRow = Math.max(0, Math.min(FH, Math.round(hz * FH))), sums = [0, 0, 0, 0];
      for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) { const i = (y * FW + x) * 4, k = y < hzRow ? 0 : 2; sums[k] += this.flowBuf[i]; sums[k + 1] += this.flowBuf[i + 1]; }
      const nS = Math.max(hzRow * FW, 1), nF = Math.max((FH - hzRow) * FW, 1), ema = first ? 1 : 1 - Math.exp(-dt / 1.5);
      const tgt = [sums[0] / nS, sums[1] / nS, sums[2] / nF, sums[3] / nF];
      for (let i = 0; i < 4; i++) this.flowMean[i] += (tgt[i] - this.flowMean[i]) * ema;
    }
  }

  const views = manifest.map((cfg, i) => new View(cfg, clips[i], gds[i]));
  const basis = manifest.map((c) => viewBasis(c, motion.heading));
  // the baked ground (vikos-bake height.png, R,G = 16-bit height): an image-like object, 8-bit RGBA read with no colour conversion
  const hfTex = gl.createTexture(); let hasHF = 0;
  gl.bindTexture(gl.TEXTURE_2D, hfTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  function setHeightfield(img) {
    gl.bindTexture(gl.TEXTURE_2D, hfTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL); hasHF = 1;
  }
  if (spec.height) setHeightfield(spec.height);
  // each view's camera in the baked world (x right, y up, z toward the as-shot camera, which sits at (0, 0.8, 3.3)); estimated
  function camFor(i, half) {
    const c = manifest[i], B = basis[i].B, e = -(c.pitch || 0) * D2R, top = ss(0.3, 0.9, Math.sin(Math.max(e, 0)));
    const pos = c.pos ? c.pos.slice() : [B[6] * 3.3, B[7] * 3.3 + 0.8 * Math.cos(e), B[8] * 3.3];
    const tanV = c.hfov ? Math.tan(c.hfov * D2R / 2) / (half[0] / half[1]) : 0.47;
    return { pos, F: [-B[6], -B[7], -B[8]], R: B.slice(0, 3), U: B.slice(3, 6), tan: [tanV * half[0] / half[1], tanV], top };
  }
  // light travel direction in cube space: away from the sun, which stood az - heading round from the look direction
  const dSun = (motion.az - motion.heading) * D2R, el = motion.el * D2R;
  const toSun = [Math.sin(dSun) * Math.cos(el), Math.sin(el), -Math.cos(dSun) * Math.cos(el)];
  const sunTravel = toSun.map((v) => -v);
  const sunLab = [0.86, 0.04, 0.07];   // warm horizon light, OKLab

  let q = [0, 0, 0, 1], time = 0, frame = 0, L = null;
  let acc = null, accW = 0, accH = 0, res, sr, so, sr2, so2;
  function allocAcc(w, h) {
    if (accW === w && accH === h) return;
    acc = { read: mrt(gl, w, h), write: mrt(gl, w, h), swap() { const t = this.read; this.read = this.write; this.write = t; } };
    const m = { internal: gl.RGBA16F, type: gl.HALF_FLOAT, filter: gl.LINEAR };
    res = target(gl, w, h, m);
    const mk = () => { const t = target(gl, 128, 128, m); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); return t; };
    sr = mk(); so = mk(); sr2 = mk(); so2 = mk(); accW = w; accH = h;
  }

  // poses: every view is drawn facing its own camera (no reprojection error), the cube only turns by a small parallax angle
  function layoutPoses() {
    const W = canvas.width, H = canvas.height, aspect = W / H, n = manifest.length, tl = ((time % LOOP) + LOOP) % LOOP;
    const cl = (v) => Math.max(0, Math.min(n - 1, Math.round(v)));
    const from = cl(P.poseFrom), to = cl(P.poseTo), amt = to === from ? 0 : Math.min(1, Math.max(0, P.poseAmt));
    const dis = ss(0, 0.5, 0.5 - Math.abs(amt - 0.5));   // 0 at rest, 1 in the middle of the dissolve
    const hy = 1.2, hx = hy * P.boxAspect, hz = hy * P.boxDepth;
    const ffNow = P.faceFill + (P.faceFillFar - P.faceFill) * dis, ff = Math.min(ffNow, ffNow * aspect / P.boxAspect);
    const camD = hy / (ff * TANF);
    const qp = qLimit(q, P.parallax), Rp = qMat(qp);
    const M = qMat(qMul(qp, qSlerp(qFromMat(tr3(basis[from].B)), qFromMat(tr3(basis[to].B)), ss(0, 1, amt))));
    const fl = (i) => P['view_' + manifest[i].id + '_layer'] ?? 0;
    const cA = Math.min(1, Math.max(0, fl(from))), cB = Math.min(1, Math.max(0, fl(to))), sA = Math.min(1, Math.max(0, fl(from) - 1)), sB = Math.min(1, Math.max(0, fl(to) - 1));
    const mix = { colour: cA + (cB - cA) * amt, spread: Math.max(dis, sA + (sB - sA) * amt), rays: dis * P.wRays };
    const weights = manifest.map(() => 0); weights[from] += 1 - amt; weights[to] += amt;
    const focus = P.focus - P.focusSweep * Math.cos(2 * Math.PI * tl / LOOP);
    const near = amt < 0.5 ? from : to, nearC = amt < 0.5 ? cA : cB;
    const m = (1 - ss(0, 0.35, Math.min(amt, 1 - amt))) * P.wPhoto;   // the stats target is the photograph for real poses, the view's own GD picture for supernatural ones
    L = { W, H, aspect, cube: true, poses: true, camD, M, Rp, ff, hx, hy, hz, angle: qAngleDeg(qp), mix, weights, vdir: [M[2], M[5], M[8]], focus, focalD: camD - (2 * focus - 1) * 0.65 * hz, m, tl, from, to, amt, dis, near, cA, cB, sA, sB };
    return L;
  }

  // everything the sim and the draw need this frame, from params + orientation
  function layout() {
    if (P.mode === 'poses') return layoutPoses();
    const W = canvas.width, H = canvas.height, aspect = W / H, cube = P.mode === 'cube';
    const tl = ((time % LOOP) + LOOP) % LOOP, ph = 2 * Math.PI * tl / LOOP;
    let camD, M, ff = 1, hx, hy, hz;
    if (cube) {
      hy = 1.2; hx = hy * P.boxAspect; hz = hy * P.boxDepth;
      // at the true angle the picture fills the frame (feathered edge just outside it); as the cube turns it
      // zooms out to the object, so the edge is a property of the object, not of the true-angle picture
      const ffNow = P.faceFill + (P.faceFillFar - P.faceFill) * ss(2, 40, qAngleDeg(q));
      ff = Math.min(ffNow, ffNow * aspect / P.boxAspect);
      M = qMat(q);
      // keep the whole turned box inside the frame: shrink by how far its projected extent outgrows the front face
      const ex = Math.abs(M[0]) * hx + Math.abs(M[3]) * hy + Math.abs(M[6]) * hz, ey = Math.abs(M[1]) * hx + Math.abs(M[4]) * hy + Math.abs(M[7]) * hz;
      const grow = Math.max(1, ex / hx / Math.min(1, aspect / P.boxAspect), ey / hy) ;
      ff = Math.min(ff, ff / (1 + (grow - 1) * ss(2, 40, qAngleDeg(q))));
      camD = hy / (ff * TANF);
    } else {
      hx = 2.4 * aspect; hy = 2.4; hz = 1.3; camD = 6.6;
      const s = P.sway, ca = (a) => Math.cos(a), sa = (a) => Math.sin(a);
      const yaw = s * (0.09 * Math.sin(ph) + 0.015 * Math.sin(2 * ph + 0.7)), pitch = 0.04 + s * 0.03 * Math.sin(ph + 1.3), roll = s * 0.01 * Math.sin(ph + 2.1);
      const Ry = [ca(yaw), 0, -sa(yaw), 0, 1, 0, sa(yaw), 0, ca(yaw)], Rx = [1, 0, 0, 0, ca(pitch), sa(pitch), 0, -sa(pitch), ca(pitch)], Rz = [ca(roll), sa(roll), 0, -sa(roll), ca(roll), 0, 0, 0, 1];
      M = mul3(Rz, mul3(Rx, Ry));
    }
    const angle = cube ? qAngleDeg(q) : 0;
    const mix = layerMix(P, angle);
    const vdir = [M[2], M[5], M[8]];   // camera direction in cube space
    const ids = cube ? views.map((_, i) => i) : [0];
    let ws = ids.map((i) => Math.pow(Math.max(vdir[0] * basis[i].c[0] + vdir[1] * basis[i].c[1] + vdir[2] * basis[i].c[2], 0), P.viewPow) * (P['view_' + manifest[i].id] ?? 1));
    const sum = ws.reduce((a, b) => a + b, 0) || 1; ws = ws.map((w) => w / sum);
    const weights = views.map(() => 0); ids.forEach((i, k) => { weights[i] = cube ? ws[k] : 1; });
    const focus = P.focus - P.focusSweep * Math.cos(2 * Math.PI * tl / LOOP);
    const zRef = hz;
    // the photo match only holds where the camera looks as the photo did
    const front = weights[0] * weights[0];
    const m = cube ? (1 - mix.colour) * front * P.wPhoto : P.wPhoto;
    L = { W, H, aspect, cube, camD, M, ff, hx, hy, hz, angle, mix, weights, vdir, focus, focalD: camD - (2 * focus - 1) * 0.65 * zRef, m, tl };
    return L;
  }

  function viewParams(v, i, l) {
    const el = v.el, vAsp = (el.videoWidth || 640) / (el.videoHeight || 360);
    let B, half, zS;
    if (l.poses) { B = [1, 0, 0, 0, 1, 0, 0, 0, 1]; half = [l.hx, l.hy]; zS = l.hz; }
    else if (l.cube) {
      B = basis[i].B;
      const ext = [l.hx, l.hy, l.hz], dot = (c) => Math.abs(B[c * 3]) * ext[0] + Math.abs(B[c * 3 + 1]) * ext[1] + Math.abs(B[c * 3 + 2]) * ext[2];
      half = [dot(0), dot(1)]; zS = dot(2);
    } else { B = [1, 0, 0, 0, 1, 0, 0, 0, 1]; half = [l.hx, l.hy]; zS = l.hz; }
    v.crop = Math.min(1.0, (half[0] / half[1]) / vAsp);
    return { B, half, zS };
  }

  function step(dt = 1 / 30) {
    time += dt;
    const l = layout();
    const first = frame < 2;
    views.forEach((v, i) => {
      v.active = l.poses ? (i === l.from || (i === l.to && l.amt > 0)) : l.weights[i] > 0.015;
      if (!v.active) { v.wasActive = false; return; }
      const vp = viewParams(v, i, l);
      v.alloc(P.count);
      if (!v.wasActive) v.inited = false;
      v.wasActive = true;
      if (!v.origTex.update() || !v.gdTex.update()) return;
      v.readFlow(dt, first || !v.hasFlow); v.hasFlow = true;
      const crop = v.crop, sc = motion.fullFrame ? [1 / crop, 1] : [1, 1], dg = P.driftGain;
      const mo = v.motion;
      const sky = (a) => [a[0] * sc[0] * dg, a[1] * sc[1] * dg];
      const feather = l.cube ? [P.feather, P.feather * 1.3] : [0.1, 0.3];
      const cam = camFor(i, vp.half), cube = l.cube;
      fsDraw(gl, pUpdate, v.state.write, {
        uState: { tex: v.state.read.tex }, uGD: { tex: v.gdTex.tex }, uFlow: { tex: v.flow.read.tex }, uHF: { tex: hfTex },
        uSize: [SW, v.H], uHalf: vp.half, uFeather: feather, uCrop: crop, uDt: dt, uFrame: frame, uInit: v.inited ? 0 : 1,
        uOvs: cube ? P.overscan : 1, uOutD: cube ? P.outDensity : 1, uDepth: cube ? P.depth : 0.08, uFogTop: P.fogTop, uFogThick: P.fogThick, uTop: cam.top, uHasHF: hasHF,
        uCamPos: cam.pos, uCamF: cam.F, uCamR: cam.R, uCamU: cam.U, uTan: cam.tan,
        uHz: v.cfg.horizon ?? 0.57, uZ: vp.zS, uVol: P.volume, uMeanSky: [v.flowMean[0], v.flowMean[1]], uMeanFog: [v.flowMean[2], v.flowMean[3]],
        uSkyV: sky(mo.sky), uSkyV2: sky(mo.skyNear || mo.sky), uFogV: sky(mo.fog),
        uFlowGain: P.flowGain, uCap: 0.2, uPar: 0.25,
      });
      v.state.swap(); v.inited = true;
    });
    frame++;
  }

  function render() {
    const l = L || layout();
    const { W, H } = l;
    allocAcc(W, H);
    const base = l.cube ? 1 : 0, crop0 = views[0].crop;
    fsDraw(gl, pDecay, acc.write, { uP0: { tex: acc.read.t0 }, uP1: { tex: acc.read.t1 }, uDecay: P.decay });
    gl.bindFramebuffer(gl.FRAMEBUFFER, acc.write.fb); gl.viewport(0, 0, W, H);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.bindVertexArray(vao);
    const mix = l.mix;
    if (l.poses) {
      const A = views[l.from], Bv = views[l.to], two = l.amt > 0, ok = (v) => v.active && v.state && v.inited;
      if (ok(A) && (!two || ok(Bv))) {
        const vb = two ? Bv : A, pa = viewParams(A, l.from, l), pb = viewParams(vb, two ? l.to : l.from, l);
        const sunOf = (i) => { const B = basis[i].B, s = sunTravel;   // light direction in this view's own frame, then turned by the small rotation
          const v = [B[0] * s[0] + B[1] * s[1] + B[2] * s[2], B[3] * s[0] + B[4] * s[1] + B[5] * s[2], B[6] * s[0] + B[7] * s[1] + B[8] * s[2]], R = l.Rp;
          return [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]]; };
        const lensMul = P.lensReal + (1 - P.lensReal) * mix.spread;
        const U = {
          uStateA: { tex: A.state.read.tex }, uGDA: { tex: A.gdTex.tex }, uOrigA: { tex: A.origTex.tex }, uHalfA: pa.half, uCropA: A.crop, uHzA: A.cfg.horizon ?? 0.57, uZA: pa.zS, uMcA: l.cA, uSpA: l.sA,
          uStateB: { tex: vb.state.read.tex }, uGDB: { tex: vb.gdTex.tex }, uOrigB: { tex: vb.origTex.tex }, uHalfB: pb.half, uCropB: vb.crop, uHzB: vb.cfg.horizon ?? 0.57, uZB: pb.zS, uMcB: two ? l.cB : l.cA, uSpB: two ? l.sB : l.sA,
          uSunWA: sunOf(l.from), uSunWB: sunOf(two ? l.to : l.from), uAmt: l.amt, uWin: Math.max(P.poseWindow, 0.05),
          uSize: [SW, A.H], uRot: l.Rp, uTanF: TANF, uCamD: l.camD, uFocalD: l.focalD, uLens: 0.2 * P.lens * lensMul,
          uAspect: W / H, uFrame: frame, uWScale: W * H / A.count, uPaint: P.painterly, uH: H, uPush: P.supernatural, uScatter: 0.05 * P.dust,
          uRayGain: P.rayGain, uRayLen: P.rayLen, uRayFrac: P.rayFrac, uRayWidth: P.rayWidth, uRays: mix.rays, uSunLab: sunLab,
          uTerr: P.terrain, uSatLim: P.satLimit, uGdLod: P.gdSmooth, uDofK: P.dofDepth, uDustSize: P.dustSize, uHaze: P.haze, uTurn: ss(0, 0.35, 0.5 - Math.abs(l.amt - 0.5)),
          uFadeIn: P.fadeIn, uFadeOut: P.fadeOut, uHW: P.hazeWarm, uFlight: P.flight, uCurl: P.curl, uDrift: P.flightDrift, uFlightDust: P.flightDust, uFlightChroma: P.flightChroma, uFlightLens: P.flightLens, uFlightHue: P.flightHue,
        };
        setU(gl, pPosePoint, U); gl.drawArrays(gl.POINTS, 0, A.count);
        if (two && mix.rays > 0.01) { setU(gl, pPoseRay, U); gl.drawArrays(gl.POINTS, 0, A.count * 3); }
      }
    } else views.forEach((v, i) => {
      if (!v.active || !v.state || !v.inited) return;
      const vp = viewParams(v, i, l);
      const R = mul3(l.M, vp.B);
      const sunW = (() => { const s = l.M; return [s[0] * sunTravel[0] + s[3] * sunTravel[1] + s[6] * sunTravel[2], s[1] * sunTravel[0] + s[4] * sunTravel[1] + s[7] * sunTravel[2], s[2] * sunTravel[0] + s[5] * sunTravel[1] + s[8] * sunTravel[2]]; })();
      const lensMul = l.cube ? (P.lensReal + (1 - P.lensReal) * mix.spread) : 1;
      const U = {
        uState: { tex: v.state.read.tex }, uGD: { tex: v.gdTex.tex }, uOrig: { tex: v.origTex.tex },
        uSize: [SW, v.H], uHalf: vp.half, uRot: R, uCrop: v.crop, uTanF: TANF, uCamD: l.camD, uFocalD: l.focalD, uLens: 0.2 * P.lens * lensMul,
        uAspect: W / H, uFrame: frame, uWScale: W * H / v.count, uZ: vp.zS, uPaint: P.painterly, uH: H,
        uColor: mix.colour, uSpread: mix.spread, uRays: mix.rays, uPush: P.supernatural, uVW: l.weights[i], uScatter: 0.05 * P.dust,
        uRayGain: P.rayGain, uRayLen: P.rayLen, uRayFrac: P.rayFrac, uRayWidth: P.rayWidth, uSunW: sunW, uSunLab: sunLab,
        uHz: v.cfg.horizon ?? 0.57, uTerr: P.terrain, uSatLim: P.satLimit, uGdLod: P.gdSmooth, uDofK: P.dofDepth, uDustSize: P.dustSize, uHaze: l.cube ? P.haze : 0, uTurn: l.cube ? ss(1, 22, l.angle) : 1, uFadeIn: P.fadeIn, uFadeOut: P.fadeOut, uHW: P.hazeWarm,
      };
      setU(gl, pPoint, U); gl.drawArrays(gl.POINTS, 0, v.count);
      if (mix.rays > 0.01) { setU(gl, pRay, U); gl.drawArrays(gl.POINTS, 0, v.count * 3); }
    });
    gl.disable(gl.BLEND);
    acc.swap(); mips(gl, acc.read.t0); mips(gl, acc.read.t1);
    const nv = l.poses ? views[l.near] : views[0];   // the fill under the particles is the picture of the nearest rest pose
    const nearC = l.poses ? (l.amt < 0.5 ? l.cA : l.cB) : 0;
    const ORIGU = { uOrig: { tex: (nearC > 0.5 ? nv.gdTex : nv.origTex).tex }, uCrop: l.poses ? nv.crop : crop0, uFF: l.cube ? l.ff : 1, uFe: l.cube ? Math.max(Math.min(P.feather, 0.12), 0.02) : 0.02, uBgL: l.cube ? P.bgL : 0 };
    fsDraw(gl, pFill, res, { uA0: { tex: acc.read.t0 }, uA1: { tex: acc.read.t1 }, ...ORIGU, uScale: 1 - P.decay, uK: 2.6 / P.fill * (1 + 2.2 * mix.spread), uGrain: P.grainAmt * (1 + 0.9 * mix.spread), uDetail: P.detail * l.m * (l.poses ? 1 - P.detailSuper * nearC : 1), uBase: base,
      uGD: { tex: views[0].gdTex.tex }, uOrigH: { tex: views[0].origTex.tex }, uGDN: { tex: nv.gdTex.tex }, uDetailGD: l.poses ? P.detailGD * (l.amt < 0.5 ? l.cA : l.cB) * (1 - ss(0, 0.35, 0.5 - Math.abs(l.amt - 0.5))) : 0, uM: l.M, uTanF: TANF, uAspect: W / H, uColorMix: mix.colour, uSat: P.supernatural, uHazeAmt: l.cube ? P.haze : 0, uTurn: l.poses ? ss(0, 0.35, 0.5 - Math.abs(l.amt - 0.5)) : l.cube ? ss(1, 22, l.angle) : 1, uHW: P.hazeWarm, uSeed: (frame * 7.31) % 97, uAmbGrain: 0.22 * P.grainAmt });
    fsDraw(gl, pStats, sr, { uRes: { tex: res.tex }, ...ORIGU, uMode: 0 }); mips(gl, sr.tex);
    fsDraw(gl, pStats, so, { uRes: { tex: res.tex }, ...ORIGU, uMode: 1 }); mips(gl, so.tex);
    fsDraw(gl, pStats, sr2, { uRes: { tex: res.tex }, ...ORIGU, uMode: 2 }); mips(gl, sr2.tex);
    fsDraw(gl, pStats, so2, { uRes: { tex: res.tex }, ...ORIGU, uMode: 3 }); mips(gl, so2.tex);
    fsDraw(gl, pFinal, null, { uRes: { tex: res.tex }, uSR: { tex: sr.tex }, uSO: { tex: so.tex }, uSR2: { tex: sr2.tex }, uSO2: { tex: so2.tex }, uExp: P.exposure, uMatch: P.match * l.m, uLow: P.lowMatch * l.m, uHue: P.hueMatch * l.m * (l.poses ? 1 - nearC : 1), uLift: l.poses ? mix.colour * P.shadowLift : 0 });
  }

  return {
    gl, params: P, views: manifest, motion,
    setParams(o) { Object.assign(P, o); },
    setOrientation(nq) { q = qNorm(nq); },
    setEuler(yaw = P.yaw, pitch = P.pitch, roll = P.roll) { q = qEuler3(yaw, pitch, roll); },
    setHeightfield,
    step, render,
    info() { const l = L || layout(); return { angle: l.angle, mix: l.mix, weights: l.weights.slice(), views: manifest.map((v) => v.id), particles: views.reduce((a, v) => a + (v.active ? v.count : 0), 0) }; },
  };
}
