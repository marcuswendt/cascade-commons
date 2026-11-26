// ntl-inflate-gpu engine — Typography: Inflatables in real time (P371, 16 Nov 2026).
// A WebGL2 port of the CPU node ntl-inflate (nodes/ntl-inflate/index.ts, the reference for every
// behaviour). Plain JS, shared word for word with the artifact inflatables-editor.html (the same file
// with `export ` stripped, inlined by the ntl-inflate-gpu-pack node). A look found in the editor is
// copied back as props and renders the same in the Cascade node.
//
// Split of the work:
//   once per sign (CPU): the letter mask placed on the frame grid, letters as 8-connected shapes, small
//     print dropped, one signed distance field per letter (Felzenszwalb EDT) packed into an R16F
//     texture array.
//   per frame (GPU, grid resolution): the power diagram (argmin of dist_k - growth_k) with the seam
//     between cells and the frame box, the sqrt depth field, its blur and smin, scaled per letter.
//   per frame (GPU, screen): the extrusion-rounded SDF raymarched, walls, print bands, HDRI light.
// Approximations against the CPU node: the cell's distance field is max(dist to grown letter,
// half the gap to the runner-up cell, frame box) instead of a fresh EDT of the cell mask, the blur
// is a Gaussian of the same width as its three box passes, and the 97th-percentile cell depth (rc)
// is measured on a coarse CPU copy of the fields.

export const MAXL = 32;

export const DEFAULTS = {
  threshold: 0.45, width: 432, height: 540, ss: 1, res: 640, frame: 1, frames: 125,
  inflate: -1, fill: -1, margin: 0.12, stretch: 2.1, swell: 0.06, push: 2.2, spread: 0, fillEnd: 0.78,
  vary: 0, compete: 0.05, jostle: 0.3, pressure: 1.35, walls: false, minLetter: 0.035,
  bulge: 1.25, puff: 0.45, crumple: 0.3, yaw: 0, pitch: 0, roll: 0, sway: 5, zoom: 1,
  ink: '#5a0f2e', palette: '#ffc93c, #e8432e, #f4b6d2, #2f1b8c, #19a974, #7a1238', pattern: 0.42, seed: 3,
  backdrop: '#000000', gloss: 0.45, wall: 0, turn: 0, exposure: 1,
};

export const PALETTES = [
  { name: 'Fairground', value: '#ffc93c, #e8432e, #f4b6d2, #2f1b8c, #19a974, #7a1238' },
  { name: 'Volt', value: '#d7ff3c, #ff5a1f, #1b1b6b, #f4f1ea' },
  { name: 'Sorbet', value: '#ffb3c7, #ffd38a, #9fe0d0, #b9a8ff, #fff3c4' },
  { name: 'Signal', value: '#e8432e, #f4f1ea, #101418' },
  { name: 'Mare Street', value: '#b0924c, #eadfbd, #7a1238, #1f3b2c' },
  { name: 'Gold vinyl', value: '#c9a24e' },
  { name: 'Chrome', value: '#d9dde2' },
];

// --- the loop: flat, pop with an overshoot, hold, swell to fill the frame, hold --------------------
export function inflation(t) {
  if (t < 0.1) return 0;
  const x = Math.min(1, (t - 0.1) / 0.22);
  const breath = t > 0.32 ? 0.025 * Math.sin((t - 0.32) * Math.PI * 6) : 0;
  return 1 - Math.pow(2, -10 * x) * Math.cos(x * 11) + breath;
}
export function filling(t, end) {
  if (end === undefined) end = 0.78;
  if (t < 0.48) return 0;
  const x = Math.min(1, (t - 0.48) / Math.max(0.05, end - 0.48));
  const e = x < 1 ? 1 - Math.pow(1 - x, 3) : 1;
  return Math.min(1, e * (1 + 0.04 * Math.sin(x * Math.PI)));
}

// --- masks: the sign as ink bits, cropped to the ink, run-length coded for embedding ---------------
/** RGBA pixels of the rasterised sign -> cropped ink mask (the CPU node's test: alpha on transparent art, brightest channel on opaque plates). */
export function maskFromRGBA(px, RW, RH, thr) {
  const T = (thr === undefined ? 0.45 : thr) * 255;
  let hasAlpha = false;
  for (let k = 3; k < px.length; k += 4 * 97) if (px[k] < 250) { hasAlpha = true; break; }
  const on = new Uint8Array(RW * RH);
  let x0 = RW, x1 = -1, y0 = RH, y1 = -1;
  for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
    const k = (y * RW + x) * 4;
    const ink = hasAlpha ? px[k + 3] > T : Math.max(px[k], px[k + 1], px[k + 2]) > T;
    if (!ink) continue;
    on[y * RW + x] = 1;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, bits = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) bits[y * w + x] = on[(y + y0) * RW + x + x0];
  return { w, h, bits };
}
/** Area-average a mask down to at most maxW across (threshold at half coverage). */
export function shrinkMask(m, maxW) {
  if (m.w <= maxW) return m;
  const f = m.w / maxW, w = maxW, h = Math.max(1, Math.round(m.h / f)), bits = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c = 0, n = 0;
    for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
      const X = Math.min(m.w - 1, Math.floor((x + (sx + 0.5) / 3) * f)), Y = Math.min(m.h - 1, Math.floor((y + (sy + 0.5) / 3) * (m.h / h)));
      c += m.bits[Y * m.w + X]; n++;
    }
    bits[y * w + x] = c * 2 >= n ? 1 : 0;
  }
  return { w, h, bits };
}
/** Runs alternate off/on from the first pixel; a run n < 89 is one char (35 + n), longer ones '}' base36 '|'. */
export function encodeMask(m) {
  let s = '', i = 0, cur = 0;
  const N = m.w * m.h;
  while (i < N) {
    let n = 0;
    while (i < N && m.bits[i] === cur) { n++; i++; }
    s += n < 89 ? String.fromCharCode(35 + n) : '}' + n.toString(36) + '|';
    cur ^= 1;
  }
  return { w: m.w, h: m.h, r: s };
}
export function decodeMask(e) {
  const bits = new Uint8Array(e.w * e.h), s = e.r;
  let i = 0, on = 0, k = 0;
  while (k < s.length) {
    const c = s.charCodeAt(k++);
    let n;
    if (c === 125) { const j = s.indexOf('|', k); n = parseInt(s.slice(k, j), 36); k = j + 1; } else n = c - 35;
    if (on) bits.fill(1, i, i + n);
    i += n; on ^= 1;
  }
  return { w: e.w, h: e.h, bits };
}

// --- the HDRI: RGBE bytes, base64 --------------------------------------------------------------------
export function encodeRGBE(f32, w, h) {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const r = f32[i * 3], g = f32[i * 3 + 1], b = f32[i * 3 + 2], m = Math.max(r, g, b);
    if (m < 1e-32) continue;
    const e = Math.floor(Math.log2(m)) + 1, sc = Math.pow(2, -e) * 256;
    out[i * 4] = Math.min(255, Math.floor(r * sc)); out[i * 4 + 1] = Math.min(255, Math.floor(g * sc));
    out[i * 4 + 2] = Math.min(255, Math.floor(b * sc)); out[i * 4 + 3] = e + 128;
  }
  return out;
}
export function decodeHdri(H) {
  const bin = atob(H.rgbe), n = H.w * H.h, data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const e = bin.charCodeAt(i * 4 + 3);
    if (!e) continue;
    const f = Math.pow(2, e - 136);
    data[i * 3] = (bin.charCodeAt(i * 4) + 0.5) * f; data[i * 3 + 1] = (bin.charCodeAt(i * 4 + 1) + 0.5) * f; data[i * 3 + 2] = (bin.charCodeAt(i * 4 + 2) + 0.5) * f;
  }
  return { w: H.w, h: H.h, data };
}

// --- shaders ------------------------------------------------------------------------------------------
const VERT = `#version 300 es
const vec2 P[3]=vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.));
void main(){gl_Position=vec4(P[gl_VertexID],0.,1.);}`;

// power diagram: each texel belongs to argmin(dist_k - g_k); the seam is kept between cells
const CELLS = `#version 300 es
precision highp float;precision highp sampler2DArray;
uniform sampler2DArray uL;uniform int uN;uniform float uG[${32}];uniform vec2 uC,uHalf;uniform float uS;
out vec4 o;
void main(){ivec2 p=ivec2(gl_FragCoord.xy);float v1=1e9,v2=1e9;int l1=0;
for(int k=0;k<${32};k++){if(k>=uN)break;float v=texelFetch(uL,ivec3(p,k),0).r-uG[k];
if(v<v1){v2=v1;v1=v;l1=k;}else if(v<v2)v2=v;}
vec2 q=abs(gl_FragCoord.xy-uC)-uHalf;float bsd=(max(q.x,q.y)+1.)*uS;
float sd=max(max(v1,.5*(v1-v2)+uS),bsd);
o=vec4(sd,sqrt(max(0.,-sd)),float(l1),1.);}`;

const BLUR = `#version 300 es
precision highp float;
uniform sampler2D uSrc;uniform ivec2 uDir;uniform float uSigma;uniform int uCh;out vec4 o;
void main(){ivec2 p=ivec2(gl_FragCoord.xy);ivec2 sz=textureSize(uSrc,0);
float r=ceil(3.*uSigma),st=max(1.,ceil(r/24.)),acc=0.,ws=0.;
for(int i=-24;i<=24;i++){float d=float(i)*st;if(abs(d)>r)continue;
ivec2 q=clamp(p+uDir*int(d),ivec2(0),sz-1);vec4 t=texelFetch(uSrc,q,0);
float w=exp(-.5*d*d/(uSigma*uSigma));acc+=(uCh==1?t.g:t.r)*w;ws+=w;}
o=vec4(acc/ws,0.,0.,1.);}`;

const COMBINE = `#version 300 es
precision highp float;
uniform sampler2D uCells,uBlur;uniform float uAmp[${32}];uniform float uK;out vec4 o;
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return b+(a-b)*h-k*h*(1.-h);}
void main(){ivec2 p=ivec2(gl_FragCoord.xy);vec4 c=texelFetch(uCells,p,0);float b=texelFetch(uBlur,p,0).r;
float h=c.r<0.?smin(c.g*1.25,b*1.1,uK)*uAmp[int(c.b+.5)]:0.;
o=vec4(c.r,h,0.,1.);}`;

const MAIN = `#version 300 es
precision highp float;
uniform sampler2D uF,uE0,uE1,uE2;
uniform vec2 uRes,uGrid,uOff;
uniform mat3 uR;
uniform vec3 uCamO,uCam,uLo,uKey,uKeyCol,uInk,uBg;
uniform vec3 uSH[9];uniform vec3 uPal[8];
uniform float uS,uSX,uSY,uDepth,uSq,uWr,uRc,uPr,uLip,uHw,uHh,uBx,uBy,uZMax,uTanF,uGloss,uPrinted,uPattern,uSeed,uTurn,uEnvScale,uWallZ;
uniform int uWalls,uNPal,uWall,uSteps;
out vec4 o;
const float PI=3.14159265;
vec2 gxy(vec2 p){return vec2((p.x+uOff.x)/uS+uGrid.x*.5-.5,uGrid.y*.5-(p.y+uOff.y)/uS-.5);}
float sampleSd(vec2 p){vec2 f=gxy(p);vec2 c=clamp(f,vec2(0.),uGrid-1.001);return texture(uF,(c+.5)/uGrid).r+length(f-c)*uS;}
float sampleH(vec2 p){vec2 f=gxy(p);if(f.x<0.||f.y<0.||f.x>uGrid.x-1.001||f.y>uGrid.y-1.001)return 0.;return texture(uF,(f+.5)/uGrid).g;}
float crumple(float x,float y){return .5*sin(x*1.7+sin(y*2.3)*1.9)*sin(y*1.3+sin(x*1.1)*2.2)+.3*sin(x*4.1-y*3.3+sin(x*2.7))*cos(y*3.9+x*.7);}
float map(vec3 p){
 float gy=p.y/uSY;
 float d=sampleSd(vec2(p.x/uSX,gy));
 float h=uDepth*sampleH(vec2(p.x,gy))*uSq;
 if(uWr>0.)h*=1.+uWr*crumple(p.x*9.,gy*9.);
 h=max(h,uRc*.06);
 float qx=d,qy=abs(p.z)-h;
 float s=(length(max(vec2(qx,qy),0.))+min(max(qx,qy),0.)-uPr)*uLip;
 if(uWalls==1)s=max(s,max(abs(p.x)-uHw,abs(p.y)-uHh));
 return s;}
vec2 box(vec3 ro,vec3 rd,vec3 b){vec3 inv=1./rd;vec3 ta=(-b-ro)*inv,tb=(b-ro)*inv;vec3 mn=min(ta,tb),mx=max(ta,tb);
 return vec2(max(max(mn.x,mn.y),max(mn.z,0.)),min(min(mx.x,mx.y),mx.z));}
float march(vec3 ro,vec3 rd){vec2 tt=box(ro,rd,vec3(uBx,uBy,uZMax));if(tt.x>tt.y)return -1.;float t=tt.x;
 for(int i=0;i<400;i++){if(i>=uSteps||t>tt.y)break;float h=map(ro+rd*t);if(h<.0006)return t;t+=max(h,.0012);}return -1.;}
float soft(vec3 p,vec3 L,vec3 b,float k){vec2 tt=box(p,L,b);if(tt.x>tt.y)return 1.;float res=1.,t=max(.01,tt.x);
 for(int i=0;i<40;i++){if(t>=tt.y)break;float h=map(p+L*t);if(h<.0004)return 0.;res=min(res,k*h/t);t+=max(h,.008);}return clamp(res,0.,1.);}
vec3 irradiance(vec3 n){float x=n.x,y=n.y,z=n.z;
 vec3 c=PI*.282095*uSH[0]+(2.*PI/3.)*(.488603*y*uSH[1]+.488603*z*uSH[2]+.488603*x*uSH[3])
 +(PI/4.)*(1.092548*x*y*uSH[4]+1.092548*y*z*uSH[5]+.315392*(3.*z*z-1.)*uSH[6]+1.092548*x*z*uSH[7]+.546274*(x*x-y*y)*uSH[8]);
 return max(c,0.);}
vec3 envAt(vec3 d,float lod){float u=fract((atan(d.x,-d.z)-uTurn)/(2.*PI)+.5),v=acos(clamp(d.y,-1.,1.))/PI;vec2 uv=vec2(u,v);
 lod=clamp(lod,0.,1.999);vec3 c;
 if(lod<1.)c=mix(texture(uE0,uv).rgb,texture(uE1,uv).rgb,lod);else c=mix(texture(uE1,uv).rgb,texture(uE2,uv).rgb,lod-1.);
 return c*uEnvScale;}
vec3 printCol(vec2 p){float sc=1.7/uPattern,ph=uSeed*1.37;vec2 X=p*sc;
 float wx=X.x+.55*sin(X.y*1.9+ph)+.3*sin(X.y*3.7-X.x*1.3+ph*2.);
 float wy=X.y+.55*sin(X.x*1.7-ph)+.3*sin(X.x*3.1+X.y*2.1+ph);
 float v=sin(wx*1.4+1.7*sin(wy*1.2+ph))+sin(wy*1.3+1.5*sin(wx*.9-ph));
 int b=int(floor((v+2.2)*1.9));int i=((b%uNPal)+uNPal)%uNPal;return uPal[i];}
vec3 colourAt(vec2 p){if(uNPal<2)return mix(uInk,uNPal==1?uPal[0]:uInk,uPrinted);return mix(uInk,printCol(vec2(p.x/uSX,p.y/uSY)),uPrinted);}
vec3 shade(vec3 p,vec3 rd,vec3 base){
 vec3 b=vec3(uBx,uBy,uZMax);float e=.0025;
 vec3 n=normalize(vec3(map(p+vec3(e,0,0))-map(p-vec3(e,0,0)),map(p+vec3(0,e,0))-map(p-vec3(0,e,0)),map(p+vec3(0,0,e))-map(p-vec3(0,0,e))));
 float ndl=dot(n,uLo),ndv=max(0.,-dot(n,rd));
 float sh=ndl>0.?soft(p+n*.004,uLo,b,10.):0.;
 float ao=0.;for(int i=1;i<=4;i++){float h=.014*float(i);ao+=(h-map(p+n*h)/.5)/(float(i)*1.4);}
 ao=clamp(1.-8.*ao,0.,1.);
 mat3 toW=transpose(uR);vec3 nW=toW*n,rW=toW*reflect(rd,n);
 float seam=exp(-pow(p.z/(.003+.05*(uPr+uRc*.2)),2.))*smoothstep(-.5,.2,-abs(n.z)+.4);
 vec3 amb=irradiance(nW);float kd=max(0.,ndl)*sh;float occ=(.25+.75*ao)*(1.-.4*seam);
 float rough=1.-.9*uGloss;vec3 refl0=envAt(rW,rough*2.);
 float rk=smoothstep(.6,.95,dot(rW,uKey));
 float fres=.04+.96*pow(1.-ndv,5.)*(1.-.6*rough);
 float sheen=pow(1.-ndv,3.)*.25*(1.-uGloss)*ao;
 vec3 glow=envAt(nW,2.);
 vec3 diff=(base/PI)*(amb*occ+uKeyCol*kd*(.6+.4*ao));
 vec3 spec=refl0*(1.-rk*(1.-sh))*ao;
 return diff*(1.-fres)+spec*fres+sheen*glow*(.5+base);}
vec3 backdrop(vec3 rdW,float vy){float grad=1.04-.14*vy,s=1.;
 if(uWall==1&&rdW.z<0.){float t=(uWallZ-uCam.z)/rdW.z;vec3 pw=uCam+rdW*t;s=.7+.3*soft(uR*pw,uLo,vec3(uBx+.8,uBy+.8,uZMax),7.);}
 return uBg*grad*s;}
vec3 enc(vec3 x){vec3 t=x/(1.+.12*x);t=max(t,0.);return mix(12.92*t,1.055*pow(t,vec3(1./2.4))-.055,step(.0031308,t));}
void main(){vec2 fc=gl_FragCoord.xy;float aspect=uRes.x/uRes.y;
 float u=(2.*fc.x/uRes.x-1.)*uTanF*aspect,v=(2.*fc.y/uRes.y-1.)*uTanF;
 vec3 rdW=normalize(vec3(u,v,-1.)),rd=uR*rdW;
 float hit=march(uCamO,rd);vec3 col;
 if(hit>=0.){vec3 p=uCamO+rd*hit;col=shade(p,rd,colourAt(p.xy));}
 else col=backdrop(rdW,1.-fc.y/uRes.y);
 o=vec4(clamp(enc(col),0.,1.),1.);}`;

// --- small maths -----------------------------------------------------------------------------------
function hash1(n) { const v = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return v - Math.floor(v); }
function smooth(e0, e1, x) { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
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

// --- distance transforms (Felzenszwalb), as the CPU node -------------------------------------------
function dt1(f, n, d, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
}
// squared distance to the nearest pixel whose flag equals target
function edt(m, W, H, target) {
  const INF = 1e20, n = Math.max(W, H), d = new Float64Array(W * H);
  const f = new Float64Array(n), o = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = m[y * W + x] === target ? 0 : INF;
    dt1(f, H, o, v, z);
    for (let y = 0; y < H; y++) d[y * W + x] = o[y];
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) f[x] = d[y * W + x];
    dt1(f, W, o, v, z);
    for (let x = 0; x < W; x++) d[y * W + x] = o[x];
  }
  return d;
}

// --- the sign on the frame grid, split into letters, one signed distance field each --------------------
/** The CPU node's letters(): mask placed res px across, centred in the frame box (+ pad), labelled. */
export function buildLetters(mask, res, cw, ch, minLetter) {
  const bw = mask.w, bh = mask.h, s = 2 / res, pad = 0.12;
  const W = Math.ceil((cw + 2 * pad) / s), H = Math.ceil((Math.max(ch, (2 * bh) / bw) + 2 * pad) / s);
  const k = res / bw, gx0 = W / 2 - res / 2, gy0 = H / 2 - (bh * k) / 2;
  const m = new Uint8Array(W * H);
  const xa = Math.max(0, Math.floor(gx0)), xb = Math.min(W, Math.ceil(gx0 + res)), ya = Math.max(0, Math.floor(gy0)), yb = Math.min(H, Math.ceil(gy0 + bh * k));
  for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) {
    let c = 0;
    for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
      const X = Math.floor((x + (sx + 0.5) / 3 - gx0) / k), Y = Math.floor((y + (sy + 0.5) / 3 - gy0) / k);
      if (X >= 0 && Y >= 0 && X < bw && Y < bh) c += mask.bits[Y * bw + X];
    }
    m[y * W + x] = c >= 5 ? 1 : 0;
  }
  // letters = connected shapes (8-neighbour)
  const lab = new Int32Array(W * H).fill(-1), stack = new Int32Array(W * H);
  let n = 0;
  for (let i = 0; i < W * H; i++) {
    if (!m[i] || lab[i] >= 0) continue;
    let sp = 0; stack[sp++] = i; lab[i] = n;
    while (sp) {
      const c = stack[--sp], cx = c % W, cy = (c - cx) / W;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const q = ny * W + nx;
        if (m[q] && lab[q] < 0) { lab[q] = n; stack[sp++] = q; }
      }
    }
    n++;
  }
  // drop the small print, then measure and centre what is left
  const area = new Int32Array(n);
  for (let i = 0; i < W * H; i++) if (lab[i] >= 0) area[lab[i]]++;
  let big = 0;
  for (let i = 0; i < n; i++) big = Math.max(big, area[i]);
  const keep = [];
  for (let i = 0; i < n; i++) if (area[i] >= minLetter * big) keep.push(i);
  // the GPU holds MAXL letters at most: the largest win
  const kept = keep.length > MAXL ? keep.slice().sort((a, b) => area[b] - area[a]).slice(0, MAXL).sort((a, b) => a - b) : keep;
  const layerOf = new Int32Array(n).fill(-1);
  kept.forEach((l, j) => { layerOf[l] = j; });
  let ya2 = H, yb2 = -1, xa2 = W, xb2 = -1, nL = 0;
  const bb = kept.map(() => [W, H, -1, -1]);
  for (let i = 0; i < W * H; i++) {
    if (lab[i] < 0) continue;
    const j = layerOf[lab[i]];
    if (j < 0) { lab[i] = -1; continue; }
    const x = i % W, y = (i - x) / W, b = bb[j];
    if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y;
    if (y < ya2) ya2 = y; if (y > yb2) yb2 = y; if (x < xa2) xa2 = x; if (x > xb2) xb2 = x;
    if (lab[i] + 1 > nL) nL = lab[i] + 1;
  }
  return { lab, W, H, s, layers: kept, layerOf, bb, nL, wordH: (yb2 - ya2 + 1) * s, ox: ((xa2 + xb2 + 1) / 2 - W / 2) * s, oy: (H / 2 - (ya2 + yb2 + 1) / 2) * s };
}
/** Signed distance (units, inside negative) for each kept letter, packed layer after layer. */
export function letterFields(L) {
  const { W, H, s, lab, layers, bb } = L, N = W * H;
  const out = new Float32Array(N * layers.length), m = new Uint8Array(N);
  layers.forEach((l, j) => {
    for (let i = 0; i < N; i++) m[i] = lab[i] === l ? 1 : 0;
    const dOut = edt(m, W, H, 1), o = j * N;
    for (let i = 0; i < N; i++) out[o + i] = (Math.sqrt(dOut[i]) - 0.5) * s;
    // inside: only the letter's own box (+1) can hold its nearest outside pixel
    const b = bb[j], x0 = Math.max(0, b[0] - 1), y0 = Math.max(0, b[1] - 1), x1 = Math.min(W - 1, b[2] + 1), y1 = Math.min(H - 1, b[3] + 1);
    const w = x1 - x0 + 1, h = y1 - y0 + 1, sub = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) sub[y * w + x] = m[(y + y0) * W + x + x0];
    const dIn = edt(sub, w, h, 0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!sub[y * w + x]) continue;
      out[o + (y + y0) * W + x + x0] = -(Math.sqrt(dIn[y * w + x]) - 0.5) * s;
    }
  });
  return out;
}

/** Everything the CPU node works out before it marches, for one frame. */
export function frameState(P, sign, aspect, tIn) {
  const frames = Math.max(1, P.frames | 0);
  const t = typeof tIn === 'number' ? tIn : ((((P.frame - 1) % frames) + frames) % frames) / frames;
  const cw = 2 * (1 + P.margin), ch = cw / aspect;
  const nL = sign.nL, nK = sign.layers.length;
  const amps = new Float32Array(MAXL), grows = new Float32Array(MAXL);
  let aSum = 0, fSum = 0;
  for (let i = 0; i < nL; i++) {
    const w0 = 2 * hash1(P.seed * 31 + i * 7.3) - 1;
    const delay = P.vary * 0.09 * hash1(P.seed * 17 + i * 3.1);
    const ai = P.inflate >= 0 ? P.inflate : inflation(Math.max(0, t - delay));
    const fi = P.fill >= 0 ? P.fill : filling(Math.max(0, t - delay * 1.4), P.fillEnd);
    const w = P.vary * (w0 + P.jostle * fi * Math.sin(2 * Math.PI * 3 * t + i * 2.4));
    const j = sign.layerOf[i];
    if (j >= 0) { amps[j] = Math.max(0.015, ai) * (1 + 0.4 * w); grows[j] = fi * (P.swell + P.compete * w); }
    aSum += ai; fSum += fi;
  }
  const a = nL ? aSum / nL : 0, fl = nL ? fSum / nL : 0;
  let sX, sY;
  if (P.walls) {
    const touch = (1 + P.margin) * 1.03;
    const G = 1 + (touch * P.pressure - 1) * fl;
    sX = Math.min(G, touch);
    sY = Math.min((G * G) / sX, (ch * 1.03) / sign.wordH);
  } else {
    const sMax = Math.max(1, Math.min(P.stretch, (ch * 0.95) / sign.wordH));
    sY = 1 + (sMax - 1) * fl;
    sX = 1 + P.spread * P.margin * 1.02 * fl;
  }
  const zEnd = Math.max(1, Math.min(P.push, (ch * 0.97) / (sign.wordH * Math.max(1, Math.min(P.stretch, (ch * 0.95) / sign.wordH)) + 2 * P.swell)));
  const zoom = P.zoom * (1 + (zEnd - 1) * fl);
  const halfX = cw / 2 / sX, halfY = ch / 2 / zoom / sY;
  const cov = coarseCells(sign, grows, nK, halfX, halfY);
  let ampMax = 0;
  for (let j = 0; j < nK; j++) ampMax = Math.max(ampMax, amps[j]);
  return { t, cw, ch, a, fl, sX, sY, zoom, halfX, halfY, hw: cw / 2 / zoom, hh: ch / 2 / zoom, amps, grows, nK, rc: cov.rc, hMax: 1.25 * Math.sqrt(cov.dMax) * ampMax };
}
// the cells on a coarse copy of the letter fields: rc (97th percentile depth) and the deepest point
function coarseCells(S, grows, nK, halfX, halfY) {
  const { cW, cH, cStep, coarse, W, H, s } = S;
  const cx = W / 2 + S.ox / s, cy = H / 2 - S.oy / s, hx = halfX / s, hy = halfY / s;
  const ins = [];
  let dMax = 0;
  for (let y = 0; y < cH; y++) for (let x = 0; x < cW; x++) {
    const i = y * cW + x, gx = x * cStep + 0.5, gy = y * cStep + 0.5;
    let v1 = 1e9, v2 = 1e9;
    for (let j = 0; j < nK; j++) {
      const v = coarse[j * cW * cH + i] - grows[j];
      if (v < v1) { v2 = v1; v1 = v; } else if (v < v2) v2 = v;
    }
    const bsd = (Math.max(Math.abs(gx - cx) - hx, Math.abs(gy - cy) - hy) + 1) * s;
    const sd = Math.max(v1, 0.5 * (v1 - v2) + s, bsd);
    if (sd < 0) { ins.push(-sd); if (-sd > dMax) dMax = -sd; }
  }
  ins.sort((p, q) => p - q);
  return { rc: Math.max(4 * s, ins.length ? ins[Math.floor(ins.length * 0.97)] : 4 * s), dMax };
}

// --- the HDRI on the CPU: levels, spherical harmonics, the key light, exposure ------------------------
function down(a, w, h, f) {
  const W = w / f, H = h / f, o = new Float32Array(W * H * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = (Math.floor(y / f) * W + Math.floor(x / f)) * 3, s = (y * w + x) * 3;
    o[d] += a[s] / (f * f); o[d + 1] += a[s + 1] / (f * f); o[d + 2] += a[s + 2] / (f * f);
  }
  return o;
}
function blur(a, w, h, r) {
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
function lum(a, i) { return 0.2126 * a[i * 3] + 0.7152 * a[i * 3 + 1] + 0.0722 * a[i * 3 + 2]; }
function pixDir(x, y, w, h, turn) {
  const ph = ((x + 0.5) / w - 0.5) * 2 * Math.PI + turn, th = ((y + 0.5) / h) * Math.PI;
  return [Math.sin(th) * Math.sin(ph), Math.cos(th), -Math.sin(th) * Math.cos(ph)];
}
function shBasis(d) {
  const x = d[0], y = d[1], z = d[2];
  return [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)];
}
function irradianceCPU(sh, n) {
  const Y = shBasis(n), A = [Math.PI, (2 * Math.PI) / 3, (2 * Math.PI) / 3, (2 * Math.PI) / 3, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4, Math.PI / 4];
  const o = [0, 0, 0];
  for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) o[c] += A[k] * sh[k * 3 + c] * Y[k];
  return [Math.max(0, o[0]), Math.max(0, o[1]), Math.max(0, o[2])];
}
/** The base equirect (any size divisible by 16) -> three levels: base, /4-ish blurred, /16 blurred (as the CPU node's 512 / 128 / 32). */
export function envLevels(env) {
  const W0 = env.w, H0 = env.h, f1 = W0 / 128;
  const L0 = env.data;
  const L1 = blur(f1 > 1 ? down(L0, W0, H0, f1) : L0.slice(), 128, 64, 2);
  const L2 = blur(down(L1, 128, 64, 4), 32, 16, 1);
  return { lv: [L0, L1, L2], w: [W0, 128, 32], h: [H0, 64, 16] };
}
/** SH9 of the HDRI with its key region taken out, the key's direction and colour, and the exposure scale. */
export function envLight(E, turn, exposure) {
  const L1 = E.lv[1], w1 = 128, h1 = 64;
  let mx = 0;
  for (let i = 0; i < w1 * h1; i++) mx = Math.max(mx, lum(L1, i));
  const key = [0, 0, 0], keyCol = [0, 0, 0], sh = new Float64Array(27);
  for (let y = 0; y < h1; y++) {
    const th = ((y + 0.5) / h1) * Math.PI, dw = ((2 * Math.PI) / w1) * (Math.PI / h1) * Math.sin(th);
    for (let x = 0; x < w1; x++) {
      const i = y * w1 + x, d = pixDir(x, y, w1, h1, turn);
      const isKey = lum(L1, i) > 0.5 * mx;
      if (isKey) {
        for (let c = 0; c < 3; c++) keyCol[c] += L1[i * 3 + c] * dw;
        const k = lum(L1, i) * dw;
        key[0] += d[0] * k; key[1] += d[1] * k; key[2] += d[2] * k;
      }
      const Y = shBasis(d);
      for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) sh[k * 3 + c] += (isKey ? 0 : L1[i * 3 + c]) * Y[k] * dw;
    }
  }
  const kN = norm(key);
  const nF = norm([0, 0.3, 1]);
  const amb = irradianceCPU(sh, nF), kf = Math.max(0, dot(nF, kN));
  const ref = (amb[0] + amb[1] + amb[2] + (keyCol[0] + keyCol[1] + keyCol[2]) * kf) / 3 / Math.PI;
  const s = exposure / Math.max(1e-6, ref);
  const shS = new Float32Array(27);
  for (let i = 0; i < 27; i++) shS[i] = sh[i] * s;
  return { key: kN, keyCol: [keyCol[0] * s, keyCol[1] * s, keyCol[2] * s], sh: shS, scale: s };
}

/**
 * createInflateEngine(canvas) -> { setSign(mask), setEnv(env), render(props, t?, view?), gl } or null without WebGL2.
 * mask: { w, h, bits } (decodeMask / maskFromRGBA). env: { w, h, data: Float32Array RGB linear } (decodeHdri).
 * view (editor only): { W, H, dolly, steps } canvas size, a camera dolly and a march budget; the node uses width*ss x height*ss.
 */
export function createInflateEngine(canvas) {
  let gl = null;
  try { gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }); } catch (e) { gl = null; }
  if (!gl) return null;
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null;

  function compile(src, type) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('ntl-inflate-gpu shader: ' + gl.getShaderInfoLog(s));
    return s;
  }
  function program(fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(VERT, gl.VERTEX_SHADER)); gl.attachShader(p, compile(fs, gl.FRAGMENT_SHADER)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('ntl-inflate-gpu link: ' + gl.getProgramInfoLog(p));
    const loc = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ''); loc[name] = gl.getUniformLocation(p, name); }
    return { p, loc };
  }
  const P_CELLS = program(CELLS), P_BLUR = program(BLUR), P_COMB = program(COMBINE), P_MAIN = program(MAIN);
  const vao = gl.createVertexArray();

  function tex2d(w, h, data, linear, repeatS) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, data || null);
    const f = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeatS ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  function target(w, h, linear) {
    const t = tex2d(w, h, null, linear, false);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, fb, w, h };
  }
  function drop(x) { if (x) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.fb); } }
  function bindTex(unit, tex, loc, kind) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(kind || gl.TEXTURE_2D, tex); gl.uniform1i(loc, unit); }
  function pass(prog, fb, w, h) { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, w, h); gl.useProgram(prog.p); }
  function draw() { gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, 3); }

  let mask = null, maskId = 0, sign = null, signKey = '', lettersTex = null, T_CELLS = null, T_BA = null, T_BB = null, T_FIELD = null, fieldKey = '';
  let envLv = null, envTex = null, light = null, lightKey = '';

  function setSign(m) { mask = m; maskId++; signKey = ''; }
  function setEnv(env) {
    envLv = envLevels(env); lightKey = '';
    if (envTex) envTex.forEach((t) => gl.deleteTexture(t));
    envTex = envLv.lv.map((a, l) => {
      const w = envLv.w[l], h = envLv.h[l], rgba = new Float32Array(w * h * 4);
      for (let i = 0; i < w * h; i++) { rgba[i * 4] = a[i * 3]; rgba[i * 4 + 1] = a[i * 3 + 1]; rgba[i * 4 + 2] = a[i * 3 + 2]; rgba[i * 4 + 3] = 1; }
      return tex2d(w, h, rgba, true, true);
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
    if (lettersTex) gl.deleteTexture(lettersTex);
    lettersTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, lettersTex);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.R16F, L.W, L.H, nK, 0, gl.RED, gl.FLOAT, fields);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    [T_CELLS, T_BA, T_BB, T_FIELD].forEach(drop);
    T_CELLS = target(L.W, L.H, false); T_BA = target(L.W, L.H, false); T_BB = target(L.W, L.H, false); T_FIELD = target(L.W, L.H, true);
    sign = { lab: null, W: L.W, H: L.H, s: L.s, layers: L.layers, layerOf: L.layerOf, nL: L.nL, wordH: L.wordH, ox: L.ox, oy: L.oy, cW, cH, cStep, coarse };
    fieldKey = '';
  }

  function render(params, tIn, view) {
    const P = Object.assign({}, DEFAULTS, params);
    if (!mask) throw new Error('ntl-inflate-gpu: no sign set');
    if (!envLv) throw new Error('ntl-inflate-gpu: no HDRI set');
    const ss = Math.max(1, P.ss | 0);
    const W = Math.max(16, Math.round(view && view.W ? view.W : P.width * ss)), H = Math.max(16, Math.round(view && view.H ? view.H : P.height * ss));
    const aspect = P.width / P.height;
    const sk = [maskId, P.res, P.margin, aspect.toFixed(5), P.minLetter].join('|');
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
      const GW = sign.W, GH = sign.H;
      let L = P_CELLS.loc;
      pass(P_CELLS, T_CELLS.fb, GW, GH);
      bindTex(0, lettersTex, L.uL, gl.TEXTURE_2D_ARRAY);
      gl.uniform1i(L.uN, F.nK); gl.uniform1fv(L.uG, F.grows);
      gl.uniform2f(L.uC, GW / 2 + sign.ox / s, GH / 2 - sign.oy / s); gl.uniform2f(L.uHalf, F.halfX / s, F.halfY / s); gl.uniform1f(L.uS, s);
      draw();
      const sigma = Math.sqrt(r * (r + 1));
      L = P_BLUR.loc;
      pass(P_BLUR, T_BA.fb, GW, GH); bindTex(0, T_CELLS.t, L.uSrc); gl.uniform2i(L.uDir, 1, 0); gl.uniform1f(L.uSigma, sigma); gl.uniform1i(L.uCh, 1); draw();
      pass(P_BLUR, T_BB.fb, GW, GH); bindTex(0, T_BA.t, L.uSrc); gl.uniform2i(L.uDir, 0, 1); gl.uniform1f(L.uSigma, sigma); gl.uniform1i(L.uCh, 0); draw();
      L = P_COMB.loc;
      pass(P_COMB, T_FIELD.fb, GW, GH); bindTex(0, T_CELLS.t, L.uCells); bindTex(1, T_BB.t, L.uBlur);
      gl.uniform1fv(L.uAmp, F.amps); gl.uniform1f(L.uK, 0.25 * Math.sqrt(F.rc));
      draw();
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
    const dist = (F.ch / 2 / tanF / F.zoom) * (view && view.dolly ? view.dolly : 1);
    const cam = [0, 0, dist], camO = toObj(R, cam), Lo = toObj(R, light.key);
    const zMax = depth * F.hMax * sq + pr + 0.02;
    const pal = String(P.palette).split(',').map((c) => c.trim()).filter((c) => /^#?[0-9a-fA-F]{6}$/.test(c)).slice(0, 8).map(lin);
    const palF = new Float32Array(24);
    pal.forEach((c, i) => palF.set(c, i * 3));

    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    const L = P_MAIN.loc;
    pass(P_MAIN, null, W, H);
    bindTex(0, T_FIELD.t, L.uF); bindTex(1, envTex[0], L.uE0); bindTex(2, envTex[1], L.uE1); bindTex(3, envTex[2], L.uE2);
    gl.uniform2f(L.uRes, W, H); gl.uniform2f(L.uGrid, sign.W, sign.H); gl.uniform2f(L.uOff, sign.ox, sign.oy);
    gl.uniformMatrix3fv(L.uR, false, new Float32Array(R));
    gl.uniform3fv(L.uCamO, camO); gl.uniform3fv(L.uCam, cam); gl.uniform3fv(L.uLo, Lo); gl.uniform3fv(L.uKey, light.key); gl.uniform3fv(L.uKeyCol, light.keyCol);
    gl.uniform3fv(L.uInk, lin(P.ink)); gl.uniform3fv(L.uBg, lin(P.backdrop)); gl.uniform3fv(L.uSH, light.sh); gl.uniform3fv(L.uPal, palF);
    gl.uniform1f(L.uS, s); gl.uniform1f(L.uSX, F.sX); gl.uniform1f(L.uSY, F.sY); gl.uniform1f(L.uDepth, depth); gl.uniform1f(L.uSq, sq);
    gl.uniform1f(L.uWr, wr); gl.uniform1f(L.uRc, rc); gl.uniform1f(L.uPr, pr); gl.uniform1f(L.uLip, lip); gl.uniform1f(L.uHw, F.hw); gl.uniform1f(L.uHh, F.hh);
    gl.uniform1f(L.uBx, F.cw / 2 + pr + 0.03); gl.uniform1f(L.uBy, F.ch / 2 + pr + 0.03); gl.uniform1f(L.uZMax, zMax); gl.uniform1f(L.uTanF, tanF);
    gl.uniform1f(L.uGloss, P.gloss); gl.uniform1f(L.uPrinted, smooth(0.04, 0.3, F.a)); gl.uniform1f(L.uPattern, Math.max(0.02, P.pattern)); gl.uniform1f(L.uSeed, P.seed);
    gl.uniform1f(L.uTurn, P.turn * deg); gl.uniform1f(L.uEnvScale, light.scale); gl.uniform1f(L.uWallZ, -(zMax + P.wall));
    gl.uniform1i(L.uWalls, P.walls ? 1 : 0); gl.uniform1i(L.uNPal, pal.length); gl.uniform1i(L.uWall, P.wall > 0 && F.a > 0.05 ? 1 : 0);
    gl.uniform1i(L.uSteps, Math.max(20, Math.min(400, (view && view.steps) || 200)));
    draw();
    return { W, H, grid: [sign.W, sign.H], letters: sign.layers.length, t: F.t, a: F.a, fill: F.fl, rc };
  }
  return { setSign, setEnv, render, gl, canvas };
}
