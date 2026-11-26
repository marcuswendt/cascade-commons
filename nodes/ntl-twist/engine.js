// ntl-twist engine — "Typography: Twist" for the NTL pitch (P371, 16 Nov 2026), after Marcus's reference
// (research/_attachments/twist/reference twist.gif): a logo turned into a solid object, cut into bands across
// its long axis, each band turning about that axis a little after its neighbour, in a funky surface.
// Plain JS, shared word for word with the artifact ntl-twist.html (the same file with `export ` stripped).
//
// Shape: any sign image (the invented Mare Street SVGs). Lit ink becomes the solid (alpha and luminance
// over a threshold, so black outlines and black lightbox panels read as gaps), turned into a 2D signed
// distance field on the CPU (exact Euclidean, Felzenszwalb), then extruded and bevelled in a raymarcher.
// Motion: per-band rotation about the long axis. Every motion closes exactly over `period`.
// Colour: OKLCH palettes passed as OKLab, every blend in OKLab.

export const MATERIALS = ['glass', 'chrome', 'jelly', 'foil', 'flock'];
// order matters: the shader switches on the index
export const MOTIONS = ['wave', 'snap', 'wring', 'ripple', 'still', 'sine'];

// four stops each, cyclic (the ramp wraps, so a flowing field never hits an end)
export const PALETTES = [
  { name: 'Ultraviolet', c: [[0.42, 0.25, 284], [0.60, 0.22, 268], [0.84, 0.13, 212], [0.58, 0.26, 312]] },
  { name: 'Acid', c: [[0.45, 0.13, 190], [0.88, 0.21, 128], [0.95, 0.12, 110], [0.62, 0.16, 160]] },
  { name: 'Bubblegum', c: [[0.66, 0.21, 350], [0.86, 0.09, 40], [0.82, 0.10, 300], [0.72, 0.18, 10]] },
  { name: 'Lava', c: [[0.40, 0.17, 25], [0.64, 0.23, 35], [0.85, 0.17, 75], [0.55, 0.22, 15]] },
  { name: 'Volt', c: [[0.93, 0.21, 118], [0.70, 0.15, 150], [0.35, 0.07, 160], [0.88, 0.18, 105]] },
  { name: 'Mint chrome', c: [[0.88, 0.08, 175], [0.70, 0.06, 230], [0.95, 0.03, 120], [0.55, 0.08, 200]] },
];

export const DEFAULTS = {
  material: 'glass', motion: 'sine', freq: 1, palette: 0, slices: 0, gap: 0.012, stagger: 0.55, turns: 1, amp: 1,
  depth: 0.16, bevel: 0.03, weight: 0.0, flow: 1, scale: 1.6, gloss: 0.8, sway: 0.35, tilt: 0.12,
  fill: 0.8, portrait: false, bg: 'black', period: 4, samples: 1, grain: 0.3, threshold: 0.12,
};

function oklab([L, C, h]) { const r = (h * Math.PI) / 180; return [L, C * Math.cos(r), C * Math.sin(r)]; }

// ---- 2D signed distance field from a mask (exact squared EDT, Felzenszwalb & Huttenlocher) ----
function edt1d(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const dq = q - v[k]; d[q] = dq * dq + f[v[k]]; }
}
function edt2d(grid, W, H) {
  const n = Math.max(W, H), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = grid[y * W + x];
    edt1d(f, H, d, v, z);
    for (let y = 0; y < H; y++) grid[y * W + x] = d[y];
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) f[x] = grid[y * W + x];
    edt1d(f, W, d, v, z);
    for (let x = 0; x < W; x++) grid[y * W + x] = d[x];
  }
}

/**
 * Turn a drawable (Image, canvas) into the sign field: { W, H, data (Float32 RG: signed distance in sign
 * units, luminance), ext: [x, y] half-extents in sign units, half: [x, y] of the sign itself }.
 * Sign units: the long side of the image spans 2.
 */
export function buildField(img, makeCanvas, opts = {}) {
  const res = opts.res || 1024, pad = opts.pad ?? 0.3, thr = opts.threshold ?? 0.12;
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const hx = iw >= ih ? 1 : iw / ih, hy = iw >= ih ? ih / iw : 1;
  const upp = 2 / res; // sign units per pixel
  const innerW = Math.round((2 * hx) / upp), innerH = Math.round((2 * hy) / upp), padPx = Math.round(pad / upp);
  const W = innerW + 2 * padPx, H = innerH + 2 * padPx;
  const cv = makeCanvas(W, H), g = cv.getContext('2d');
  g.clearRect(0, 0, W, H);
  g.drawImage(img, padPx, padPx, innerW, innerH);
  const px = g.getImageData(0, 0, W, H).data;
  const N = W * H, inside = new Uint8Array(N), lum = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = px[i * 4 + 3] / 255, l = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255;
    lum[i] = l; inside[i] = a > 0.5 && l > thr ? 1 : 0;
  }
  const BIG = 1e12, gOut = new Float64Array(N), gIn = new Float64Array(N);
  for (let i = 0; i < N; i++) { gOut[i] = inside[i] ? 0 : BIG; gIn[i] = inside[i] ? BIG : 0; }
  edt2d(gOut, W, H); edt2d(gIn, W, H);
  const data = new Float32Array(N * 2);
  // rows flipped so texture v runs up, like sign-space y
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, j = ((H - 1 - y) * W + x) * 2;
    const dpx = inside[i] ? -(Math.sqrt(gIn[i]) - 0.5) : Math.sqrt(gOut[i]) - 0.5;
    data[j] = dpx * upp; data[j + 1] = lum[i];
  }
  // a binary mask leaves pixel stairs on diagonal edges, which the extrusion turns into terraces on the
  // side faces: two small box blurs of the distance field round them off and keep it a distance
  const tmp = new Float32Array(N);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0, c = 0;
      for (let k = -2; k <= 2; k++) { const xx = x + k; if (xx >= 0 && xx < W) { s += data[(y * W + xx) * 2]; c++; } }
      tmp[y * W + x] = s / c;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0, c = 0;
      for (let k = -2; k <= 2; k++) { const yy = y + k; if (yy >= 0 && yy < H) { s += tmp[yy * W + x]; c++; } }
      data[(y * W + x) * 2] = s / c;
    }
  }
  return { W, H, data, ext: [(W * upp) / 2, (H * upp) / 2], half: [hx, hy] };
}

const VERT = `#version 300 es
const vec2 P[3]=vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.));
void main(){gl_Position=vec4(P[gl_VertexID],0.,1.);}`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes,uExt,uHalf;uniform sampler2D uSdf;
uniform float uU,uN,uFreq,uGap,uStagger,uTurns,uAmp,uDepth,uBevel,uWeight,uFlow,uScale,uGloss,uSway,uTilt,uFov,uGrain,uSeed;
uniform int uMat,uMotion,uPortrait,uBg,uSamples;
uniform vec3 uPal[4];
out vec4 o;
const float TAU=6.2831853,PI=3.14159265;
vec3 lab2lin(vec3 c){float l=c.x+.3963377774*c.y+.2158037573*c.z,m=c.x-.1055613458*c.y-.0638541728*c.z,s=c.x-.0894841775*c.y-1.291485548*c.z;l=l*l*l;m=m*m*m;s=s*s*s;
 return vec3(4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s);}
vec3 toSrgb(vec3 c){c=clamp(c,0.,1.);return mix(12.92*c,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
// cyclic OKLab ramp over the four palette stops
vec3 palLab(float t){t=fract(t)*4.;int i=int(floor(t));float f=smoothstep(0.,1.,fract(t));return mix(uPal[i%4],uPal[(i+1)%4],f);}
vec3 pal(float t){return max(lab2lin(palLab(t)),0.);}
vec2 h22(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h22(i).x,h22(i+vec2(1,0)).x,f.x),mix(h22(i+vec2(0,1)).x,h22(i+vec2(1,1)).x,f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.3;a*=.5;}return s;}
float ease(float x){x=clamp(x,0.,1.);return x*x*x*(x*(x*6.-15.)+10.);}

// ---- the sign as a solid ----
float sd2(vec2 q){
 vec2 uv=q/uExt*.5+.5;
 vec2 out2=max(abs(q)-uExt+.002,0.);
 return texture(uSdf,clamp(uv,0.,1.)).r+length(out2)-uWeight;}
float extrude(vec2 q,float z){
 float d=sd2(q)+uBevel;
 vec2 w=vec2(d,abs(z)-uDepth+uBevel);
 return min(max(w.x,w.y),0.)+length(max(w,0.))-uBevel;}
// turn of a band at s in [0,1] along the long axis
float halfTurn(float u0,float s){float st=uStagger*.5;return ease((uU-u0-st*s)/max(.02,.5-st));}
float theta(float s){
 if(uMotion==0){float st=uStagger;return TAU*uTurns*ease((uU-st*s)/max(.02,1.-st));}
 if(uMotion==1)return PI*(halfTurn(0.,s)+halfTurn(.5,s));
 if(uMotion==2)return uAmp*PI*sin(TAU*uU)*(2.*s-1.);
 if(uMotion==3)return uAmp*.5*PI*sin(TAU*(uU-s*uStagger*2.));
 // sine: a twist wave travelling along the sign, uFreq waves over its length, ±90° at amount 1
 if(uMotion==5)return uAmp*.5*PI*sin(TAU*(uFreq*s-uU));
 return 0.;}
vec3 rotX(vec3 q,float a){float c=cos(a),s=sin(a);return vec3(q.x,c*q.y+s*q.z,-s*q.y+c*q.z);}
// world -> sign space (long axis on x), with the whole object's sway
vec3 toSign(vec3 p){
 float a=uSway*sin(TAU*uU),b=uTilt+.4*uSway*sin(TAU*uU+1.3)*.3;
 float c=cos(a),s=sin(a);p=vec3(c*p.x-s*p.z,p.y,s*p.x+c*p.z);
 c=cos(b);s=sin(b);p=vec3(p.x,c*p.y-s*p.z,s*p.y+c*p.z);
 return uPortrait==1?vec3(p.y,-p.x,p.z):p;}
// band-local point (for surface patterns that ride with the twist) comes back in loc
float scene(vec3 p,out vec3 loc){
 vec3 q=toSign(p);
 if(uN<.5){ // one continuous solid: the turn varies smoothly along the length, no cuts
  float s=clamp((q.x+uHalf.x)/(2.*uHalf.x),0.,1.);
  vec3 r=rotX(q,-theta(s));loc=r;
  // a twisted field stretches distances by sqrt(1+(dθ/dx·radius)²): divide it out so the march stays exact
  float e=.004,k=(theta(s+e)-theta(s-e))/(2.*e)/(2.*uHalf.x);
  return extrude(r.xy,r.z)*.92/sqrt(1.+k*k*dot(q.yz,q.yz));}
 float bw=2.*uHalf.x/uN;
 float k=clamp(floor((q.x+uHalf.x)/bw),0.,uN-1.);
 float d=1e9;loc=q;
 for(int j=-1;j<=1;j++){
  float kk=k+float(j);if(kk<0.||kk>uN-1.)continue;
  float xc=-uHalf.x+(kk+.5)*bw;
  vec3 r=rotX(q,-theta((kk+.5)/uN));
  float db=max(extrude(r.xy,r.z),abs(q.x-xc)-.5*bw+.5*uGap);
  if(db<d){d=db;loc=r+vec3(0,0,kk*.37);}
 }
 return d*.85;}
float map(vec3 p){vec3 l;return scene(p,l);}
vec3 calcN(vec3 p,float e){vec2 k=vec2(1,-1);
 return normalize(k.xyy*map(p+k.xyy*e)+k.yyx*map(p+k.yyx*e)+k.yxy*map(p+k.yxy*e)+k.xxx*map(p+k.xxx*e));}
float ao(vec3 p,vec3 n){float a=0.,w=1.;for(int i=1;i<=4;i++){float h=.025*float(i);a+=w*(h-map(p+n*h));w*=.6;}return clamp(1.-3.*a,0.,1.);}

// ---- light ----
vec3 env(vec3 d){
 vec3 c=vec3(.012);
 c+=1.6*smoothstep(.55,.8,d.y)*smoothstep(.9,.3,abs(d.x));          // key softbox overhead
 c+=.9*pal(.62)*smoothstep(.6,.85,d.x)*smoothstep(.7,.2,abs(d.y));   // coloured strip, right
 c+=.9*pal(.12)*smoothstep(.6,.85,-d.x)*smoothstep(.7,.2,abs(d.y));  // coloured strip, left
 c+=.25*pal(.4)*smoothstep(.2,-.3,d.y);                               // floor bounce
 return c;}
vec3 field(vec3 l){
 vec2 lo=vec2(cos(TAU*uU),sin(TAU*uU))*.55*uFlow;
 vec2 p=l.xy*uScale+l.z*vec2(.9,-.6)+lo;
 float f=fbm(p+.6*vec2(fbm(p*1.3+lo.yx+3.1),fbm(p*1.3-lo+1.7)));
 return vec3(f,fbm(p*2.2-lo*1.3+5.),0.);}

vec3 shade(vec3 p,vec3 rd,vec3 n,vec3 l){
 vec3 L=normalize(vec3(.35,.75,.6));
 float ndv=clamp(dot(n,-rd),0.,1.),dif=max(dot(n,L),0.),fre=pow(1.-ndv,5.);
 vec3 rf=reflect(rd,n),h=normalize(L-rd);
 float spec=pow(max(dot(n,h),0.),90.)*uGloss;
 float occ=ao(p,n);
 vec3 F=field(l);float f=F.x;
 vec3 col;
 if(uMat==0){ // glass: a liquid of colour inside, a second layer seen through the refraction, a clear skin
  vec3 rr=refract(rd,n,.67);
  vec3 F2=field(l+rr*.35);
  vec3 inner=mix(pal(f*1.3+.05),pal(F2.x*1.3+.4),.45);
  inner*=mix(.3,1.35,smoothstep(.3,.72,F2.y));
  col=inner*(.45+.55*dif)+pal(.85)*pow(1.-ndv,2.5)*.5;
  col+=env(rf)*(.06+.94*fre)*uGloss+spec*1.2;
 }else if(uMat==1){ // liquid chrome: the room in palette bands, warped by the field
  vec3 r=normalize(rf+(F-.5)*.35);
  float v=r.y*1.4+r.x*.4+f*.8;
  float lit=smoothstep(-.15,.25,r.y+.18*sin(r.x*4.+f*6.));
  col=pal(v*.4)*mix(.015,1.7,lit)+env(r)*.7+spec*2.5;
 }else if(uMat==2){ // jelly: gummy, light gathering in the thick middle, wet skin
  float th=clamp(-map(p-n*.12)/.12,0.,1.);
  vec3 deep=pal(.02+f*.25)*.35,glow=pal(.3+f*.3)*1.25;
  col=mix(deep,glow,th*(.5+.5*ndv))*(.6+.5*dif);
  col+=pal(.3)*pow(max(dot(rd,L),0.),3.)*.4*(1.-th);
  col+=env(rf)*(.04+.9*fre)*uGloss+spec*1.6;
 }else if(uMat==3){ // holographic foil: hue turns with angle and ripple, a fine grating
  float t=ndv*1.4+f*.9+dot(n,vec3(.3,.6,0.))+.02*sin(l.x*260.);
  float hh=TAU*t;
  vec3 holo=max(lab2lin(vec3(.82,.17*cos(hh),.17*sin(hh))),0.);
  col=mix(holo,pal(t*.5),.3)*(.35+.7*dif)+env(rf)*.6*uGloss+spec*2.;
 }else{ // flock: velvet, sheen at the grazing edge, matte face
  float fz=vn(l.xy*480.)*.25;
  col=pal(f*.8+.1)*(.18+.35*dif)+pal(.75)*pow(1.-ndv,2.2)*1.1;
  col*=.85+fz;
 }
 return col*mix(.45,1.,occ);}

vec3 background(vec2 uv){
 if(uBg==0)return vec3(0.);
 vec3 a=pal(.5)*.06,b=vec3(.16,.16,.17);
 return mix(a,b,smoothstep(-.6,.8,uv.y))*(1.-.35*dot(uv,uv));}

vec3 render(vec2 fc){
 vec2 uv=(fc-.5*uRes)/uRes.y;
 vec3 ro=vec3(0,0,4.5),rd=normalize(vec3(uv*uFov,-1.));
 float R=length(vec3(uHalf,uDepth))+.1;
 float b=dot(ro,rd),c=dot(ro,ro)-R*R,h=b*b-c;
 if(h<0.)return background(uv);
 float t=max(0.,-b-sqrt(h)),tf=-b+sqrt(h);
 for(int i=0;i<160;i++){
  vec3 p=ro+rd*t;float d=map(p);
  if(d<.0006*t){vec3 l;scene(p,l);vec3 n=calcN(p,.0035);return shade(p,rd,n,l);}
  t+=max(d,.0008);if(t>tf)break;}
 return background(uv);}

void main(){
 vec3 col=vec3(0.);
 if(uSamples>1){for(int i=0;i<4;i++){vec2 j=vec2(float(i&1),float(i>>1))*.5-.25;col+=render(gl_FragCoord.xy+j);}col*=.25;}
 else col=render(gl_FragCoord.xy);
 col=1.-exp(-col*1.25);
 vec3 s=toSrgb(col)+(h22(gl_FragCoord.xy+uSeed+uU*97.).x-.5)*uGrain*.06;
 o=vec4(s,1.);}
`;

/**
 * Create the engine on a WebGL2 canvas. Returns null where WebGL2 is missing (headless cascade run).
 * setField(field): the sign from buildField. render(params, tSeconds): one frame at params.W x params.H.
 */
export function createTwistEngine(canvas) {
  let gl = null;
  try { gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }); } catch (e) { gl = null; }
  if (!gl) return null;
  function compile(src, type) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('ntl-twist shader: ' + gl.getShaderInfoLog(s));
    return s;
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(VERT, gl.VERTEX_SHADER)); gl.attachShader(prog, compile(FRAG, gl.FRAGMENT_SHADER)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('ntl-twist link: ' + gl.getProgramInfoLog(prog));
  const L = {}; const nu = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < nu; i++) { const name = gl.getActiveUniform(prog, i).name.replace(/\[0\]$/, ''); L[name] = gl.getUniformLocation(prog, name); }
  const vao = gl.createVertexArray();
  const tex = gl.createTexture();
  let fieldInfo = null;

  function setField(f) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, f.W, f.H, 0, gl.RG, gl.FLOAT, f.data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    fieldInfo = f;
  }

  function render(params, t) {
    if (!fieldInfo) throw new Error('ntl-twist: no sign loaded (setField first)');
    const P = Object.assign({}, DEFAULTS, params);
    const W = Math.max(16, Math.round(P.W || canvas.width)), H = Math.max(16, Math.round(P.H || canvas.height));
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    const u = (((t || 0) / Math.max(0.001, P.period)) % 1 + 1) % 1;
    // framing: the sign's long side (and its turning thickness) fills `fill` of the frame
    const [hx, hy] = fieldInfo.half, cross = Math.max(hy, P.depth) * 1.05;
    const portrait = !!P.portrait && P.portrait !== 'false';
    const sx = portrait ? cross : hx, sy = portrait ? hx : cross, aspect = W / H;
    const halfH = Math.max(sy, sx / aspect) / Math.max(0.1, P.fill);
    const fov = (2 * halfH) / 4.5;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(L.uSdf, 0);
    gl.uniform2f(L.uRes, W, H); gl.uniform2f(L.uExt, fieldInfo.ext[0], fieldInfo.ext[1]); gl.uniform2f(L.uHalf, hx, hy);
    const f1 = (n, v) => gl.uniform1f(L[n], Number(v));
    f1('uU', u); f1('uN', Math.max(0, Math.round(P.slices))); f1('uFreq', P.freq); f1('uGap', P.gap); f1('uStagger', Math.min(0.95, Math.max(0, P.stagger)));
    f1('uTurns', Math.max(1, Math.round(P.turns))); f1('uAmp', P.amp); f1('uDepth', P.depth); f1('uBevel', Math.min(P.bevel, P.depth * 0.9));
    f1('uWeight', P.weight); f1('uFlow', P.flow); f1('uScale', P.scale); f1('uGloss', P.gloss); f1('uSway', P.sway); f1('uTilt', P.tilt);
    f1('uFov', fov); f1('uGrain', P.grain); f1('uSeed', P.seed || 0);
    gl.uniform1i(L.uMat, Math.max(0, MATERIALS.indexOf(P.material)));
    gl.uniform1i(L.uMotion, Math.max(0, MOTIONS.indexOf(P.motion)));
    gl.uniform1i(L.uPortrait, portrait ? 1 : 0);
    gl.uniform1i(L.uBg, P.bg === 'studio' ? 1 : 0);
    gl.uniform1i(L.uSamples, Number(P.samples) > 1 ? 4 : 1);
    gl.uniform3fv(L.uPal, new Float32Array(PALETTES[((Number(P.palette) % PALETTES.length) + PALETTES.length) % PALETTES.length].c.flatMap(oklab)));
    gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    return { W, H, u };
  }
  return { render, setField, gl, canvas };
}
