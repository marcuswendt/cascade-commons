// ntl-type-chrome engine — Liquid chrome type for the NTL pitch (Typography fan-out, direction 2, 16 Nov 2026).
// Y2K mercury type for the Gen Z side: refs TUSH, AE black liquid, "Wash your hands" chrome script, the
// iridescent alphabet, "girl." pink gloss. Plain JS, shared word for word with the artifact
// ntl-type-chrome.html (the same file with `export ` stripped).
//
// Pipeline per frame (WebGL2), the same as ntl-type:
//   1. layout (Canvas 2D): the words, one glyph at a time, moved by the motion preset (R = coverage).
//   2. seed + jump flood: the nearest edge pixel for every pixel.
//   3. signed distance in px (inside positive).
//   4. one shading pass: melt (a domain warp that loops), drips (the field smeared down in narrow
//      columns that grow and recede), a pillow height over the field, an environment-mapped surface with a
//      hard horizon line, and soft thin-film iridescence at the rims.
// Variants: pink gloss (pink-tinted chrome on blush), black liquid (glossy black dielectric on concrete
// white), silver (classic chrome on black). Palettes are OKLCH; the chrome ramp mixes in OKLab, the
// horizon and the letter edge stay hard.

// 'blush' is the pink on its pale ground, kept as the control: it measures about 1.1:1 and vanishes
// from across the road, so pink gloss stands on a deep berry ground instead.
export const VARIANTS = ['pink', 'black', 'silver', 'blush'];
export const PALETTES = {
  // bg, bg2, base, rim, highlight, dark   (OKLCH: L, C, h°)
  pink: [[0.24, 0.09, 350], [0.34, 0.13, 348], [0.76, 0.17, 352], [0.80, 0.12, 300], [0.99, 0.02, 350], [0.40, 0.15, 345]],
  black: [[0.97, 0.004, 250], [0.92, 0.008, 250], [0.13, 0.005, 270], [0.70, 0.10, 210], [0.99, 0.0, 0], [0.05, 0.0, 0]],
  silver: [[0.16, 0.012, 275], [0.27, 0.025, 280], [0.80, 0.008, 250], [0.82, 0.10, 200], [1.0, 0.0, 0], [0.12, 0.01, 260]],
  blush: [[0.93, 0.045, 350], [0.86, 0.085, 345], [0.74, 0.17, 352], [0.80, 0.12, 300], [0.99, 0.02, 350], [0.38, 0.14, 345]],
};
export const METAL = { pink: 1, black: 0, silver: 1, blush: 1 };

export const FONTS = [
  { label: 'Grotesk Black', family: '"Helvetica Neue", Helvetica, Arial, sans-serif', weight: 900 },
  { label: 'Rounded', family: '"SF Pro Rounded", ui-rounded, "Arial Rounded MT Bold", sans-serif', weight: 900 },
  { label: 'Script', family: '"Snell Roundhand", "Brush Script MT", cursive', weight: 900 },
  { label: 'Didone', family: 'Didot, "Bodoni 72", "Bodoni MT", serif', weight: 700 },
  { label: 'Impact', family: 'Impact, Haettenschweiler, "Arial Black", sans-serif', weight: 400 },
];
export const MOTIONS = ['still', 'melt', 'wave', 'sprint'];

export const DEFAULTS = {
  text: 'never\nstill.', variant: 'pink', font: 1, motion: 'melt',
  size: 0.86, leading: 0.84, tracking: -0.02, rotate: 0, skew: 0, offX: 0, offY: 0,
  depth: 0.55, drip: 0.5, melt: 0.5, iri: 0.35, gloss: 0.7, grain: 0.2, period: 4, seed: 3,
};

function oklab([L, C, h]) { const r = (h * Math.PI) / 180; return [L, C * Math.cos(r), C * Math.sin(r)]; }
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = { outExpo: (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x)), inExpo: (x) => (x <= 0 ? 0 : Math.pow(2, 10 * x - 10)) };

const VERT = `#version 300 es
const vec2 P[3]=vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.));
void main(){gl_Position=vec4(P[gl_VertexID],0.,1.);}`;

const SEED = `#version 300 es
precision highp float;
uniform sampler2D uMask;out vec4 o;
float m(ivec2 q){q=clamp(q,ivec2(0),textureSize(uMask,0)-1);return texelFetch(uMask,q,0).r;}
void main(){ivec2 p=ivec2(gl_FragCoord.xy);bool a=m(p)>=.5;
bool b=(m(p+ivec2(1,0))>=.5)!=a||(m(p-ivec2(1,0))>=.5)!=a||(m(p+ivec2(0,1))>=.5)!=a||(m(p-ivec2(0,1))>=.5)!=a;
o=b?vec4(gl_FragCoord.xy,0.,1.):vec4(-1e4,-1e4,0.,0.);}`;

const JFA = `#version 300 es
precision highp float;
uniform sampler2D uSrc;uniform int uStep;out vec4 o;
void main(){vec2 p=gl_FragCoord.xy;ivec2 ip=ivec2(p);ivec2 sz=textureSize(uSrc,0);vec2 best=vec2(-1e4);float bd=1e20;
for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ivec2 q=ip+ivec2(x,y)*uStep;
if(any(lessThan(q,ivec2(0)))||any(greaterThanEqual(q,sz)))continue;
vec2 s=texelFetch(uSrc,q,0).xy;if(s.x<-1e3)continue;vec2 d=s-p;float dd=dot(d,d);if(dd<bd){bd=dd;best=s;}}
o=vec4(best,0.,1.);}`;

const SDF = `#version 300 es
precision highp float;
uniform sampler2D uSrc,uMask;out vec4 o;
void main(){vec2 p=gl_FragCoord.xy;vec2 s=texelFetch(uSrc,ivec2(p),0).xy;float m=texelFetch(uMask,ivec2(p),0).r;
float d=s.x<-1e3?2000.:length(s-p);
o=vec4(m>=.5?d+(m-.5):-(d+(.5-m)),0.,0.,1.);}`;

const MAIN = `#version 300 es
precision highp float;
uniform sampler2D uSdf;
uniform vec2 uRes;uniform vec3 uLab[6];
uniform float uT,uU,uSeed,uDepth,uDrip,uMelt,uIri,uGloss,uGrain,uFs,uMetal;
out vec4 o;
#define TAU 6.2831853
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float a=h21(i),b=h21(i+vec2(1,0)),c=h21(i+vec2(0,1)),d=h21(i+vec2(1,1));return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
vec3 lab2lin(vec3 c){float l=c.x+.3963377774*c.y+.2158037573*c.z,m=c.x-.1055613458*c.y-.0638541728*c.z,s=c.x-.0894841775*c.y-1.291485548*c.z;l=l*l*l;m=m*m*m;s=s*s*s;
return vec3(4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s);}
vec3 okmix(int i,int j,float t){return lab2lin(mix(uLab[i],uLab[j],clamp(t,0.,1.)));}
vec3 pal(int i){return lab2lin(uLab[i]);}
vec3 toSrgb(vec3 c){c=clamp(c,0.,1.);return mix(12.92*c,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
float sd(vec2 p){return texture(uSdf,p/uRes).r;}
float smax(float a,float b,float k){float h=clamp(.5+.5*(a-b)/k,0.,1.);return mix(b,a,h)+k*h*(1.-h);}

// MELT: a slow domain warp; every term is periodic in the loop phase uU, so the loop closes
vec2 warp(vec2 p){
 float ph=TAU*uU;vec2 q=p/(uFs*.35);
 return p+uMelt*uFs*vec2(.022*sin(q.y*2.1+ph+vn(q+uSeed)*5.),.026*sin(q.x*1.3-ph+vn(q*.7+9.)*4.));}
// DRIPS: narrow columns where the field is smeared downward; each grows and recedes on its own phase
float dripLen(float x){
 float q=x/(uFs*.11);
 float pk=smoothstep(.58,.97,vn(vec2(q,uSeed*3.1)));
 float ph=vn(vec2(q*.5+20.,uSeed));
 float grow=.5-.5*cos(TAU*(uU+ph*2.));
 return uDrip*uFs*.95*pk*(.15+.85*grow);}
float field(vec2 p){
 p=warp(p);float d=sd(p);float L=dripLen(p.x);
 if(L>1.){float dm=-1e4;
  for(int i=1;i<=32;i++){float s=L*float(i)/32.;
   float tip=smoothstep(.45*L,L,s);
   dm=max(dm,sd(p+vec2(0.,s))-s*.09+tip*L*.07);}   // a neck that thins, then a bulb at the tip
  d=smax(d,dm,uFs*.04);}                            // one fillet where the drip leaves the letter
 return d;}
// height: a pillow over the field, with a slow liquid ripple on the plateau
float hgt(vec2 p){
 float d=field(p);float x=clamp(d/uDepth,0.,1.);
 float h=uDepth*sqrt(max(0.,1.-(1.-x)*(1.-x)));
 float rip=sin(dot(p,vec2(.6,.8))/(uFs*.07)-TAU*uU*2.+vn(p/(uFs*.3))*5.);
 return h+uDepth*.035*uMelt*rip*smoothstep(0.,uDepth*1.5,d);}

// the environment as seen by the surface: bright sky, a hard horizon, dark ground getting lighter
// toward the floor, two softboxes. Returns a light value (above 1 = blown highlight).
float envL(vec3 r){
 float az=atan(r.x,r.z)+.45*sin(TAU*uU);
 float y=r.y+.06*uMelt*sin(az*3.+TAU*uU);
 float e=y>0.?mix(.62,1.,smoothstep(0.,.8,y)):mix(.05,.34,smoothstep(0.,.85,-y));
 e*=y>0.?1.-.55*(1.-smoothstep(0.,.07,y)):1.;
 float box=smoothstep(.10,.05,abs(az-.75))*smoothstep(.0,.12,y)+.8*smoothstep(.07,.035,abs(az+1.25))*smoothstep(.25,.4,y);
 return e+box*1.1;}
vec3 ramp(float e){
 vec3 c=e<.5?okmix(5,2,e*2.):okmix(2,4,(e-.5)*1.9);
 return c+vec3(max(0.,e-1.))*.8;}

vec3 background(vec2 p){
 vec2 u=p/uRes;vec3 c=okmix(1,0,smoothstep(.0,1.,u.y)*.9+.1);
 return c*(1.-(uLab[0].x>.6?.12:.28)*dot((u-.5)*vec2(1.2,.9),(u-.5)*vec2(1.2,.9)));}

void main(){vec2 p=gl_FragCoord.xy;
 vec3 bg=background(p);
 float d=field(p);
 float sh=smoothstep(uDepth*2.4,-uDepth*.6,field(p+vec2(.35,1.)*uDepth*1.5));
 bg*=1.-(uMetal>.5&&uLab[0].x<.5?.25:.38)*sh;
 vec3 col=bg;
 if(d>-1.5){
  float e=1.25;float hx=hgt(p+vec2(e,0))-hgt(p-vec2(e,0)),hy=hgt(p+vec2(0,e))-hgt(p-vec2(0,e));
  vec3 n=normalize(vec3(-hx/(2.*e),-hy/(2.*e),1.));
  vec3 V=vec3(0,0,1);
  vec3 r=reflect(-V,n);
  r.xy+=(p/uRes-.5)*vec2(.5,1.1);           // flat faces still sweep the horizon across the screen
  r=normalize(r);
  float L=envL(r);
  float fr=pow(1.-max(n.z,0.),2.);
  vec3 Ld=normalize(vec3(-.45,.6,.65)),H=normalize(Ld+V);
  float sp=pow(max(dot(n,H),0.),mix(60.,420.,uGloss))*(.6+1.6*uGloss);
  vec3 c;
  if(uMetal>.5)c=ramp(L)+sp*pal(4);
  else{float F=.05+.95*pow(1.-max(n.z,0.),5.);
   c=pal(2)*(.35+.65*max(dot(n,Ld),0.))+pal(4)*L*mix(.06,1.,F)*(.6+.8*uGloss)+sp*pal(4);}
  // thin-film iridescence, strongest at the rims
  float hh=TAU*(fr*1.4+L*.3+uU)+uSeed;
  vec3 iri=lab2lin(vec3(uMetal>.5?.82:.62,.14*cos(hh),.14*sin(hh)))*(uMetal>.5?(.5+.6*min(L,1.2)):(.4+.9*min(L,1.)));
  c=mix(c,iri,uIri*(.12+.88*fr)*(uMetal>.5?1.:.8));
  // contact rim: a thin dark line where the liquid meets the ground, so the edge holds from a distance
  c*=1.-.45*(1.-smoothstep(0.,2.5,d))*uMetal;
  col=mix(bg,c,smoothstep(-1.5,.8,d));}
 col+=(h21(p+fract(uT*7.13))-.5)*uGrain*.06;
 o=vec4(toSrgb(col),1.);}`;

/** Lay out the words into a 2D mask canvas (R = coverage). */
export function layout(g, P, W, H, t) {
  const f = FONTS[P.font] || FONTS[0];
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const lines = String(P.text || ' ').split('\n');
  const setFont = (px) => { g.font = `${f.weight} ${px}px ${f.family}`; };
  setFont(100);
  const trk = P.tracking * 100;
  const widthAt100 = (s) => g.measureText(s).width + Math.max(0, [...s].length - 1) * trk;
  const maxW = Math.max(1, ...lines.map(widthAt100));
  const fs = (P.size * W * 100) / maxW;
  setFont(fs);
  g.textBaseline = 'alphabetic';
  const lead = fs * P.leading, blockH = lead * (lines.length - 1) + fs * 0.72;
  const u = P.motion === 'still' ? 0.5 : (((t / Math.max(0.5, P.period)) % 1) + 1) % 1;
  g.translate(W * (0.5 + P.offX), H * (0.5 - P.offY));
  g.rotate((P.rotate * Math.PI) / 180);
  g.transform(1, 0, Math.tan((P.skew * Math.PI) / 180), 1, 0, 0);
  let gi = 0;
  const total = lines.reduce((n, l) => n + [...l].length, 0);
  lines.forEach((line, li) => {
    const chars = [...line];
    const lw = g.measureText(line).width + Math.max(0, chars.length - 1) * P.tracking * fs;
    const y = -blockH / 2 + fs * 0.72 + li * lead;
    let x = -lw / 2;
    chars.forEach((ch, ci) => {
      const cw = g.measureText(ch).width;
      const adv = ci < chars.length - 1 ? g.measureText(ch + chars[ci + 1]).width - g.measureText(chars[ci + 1]).width : cw;
      let dx = 0, dy = 0, sx = 1, sy = 1, kx = 0;
      const k = gi / Math.max(1, total - 1);
      if (P.motion === 'melt') {
        // each letter sags and recovers, a beat behind its neighbour
        const s = 0.5 - 0.5 * Math.cos(2 * Math.PI * u + gi * 0.55);
        sy = 1 + 0.07 * s; sx = 1 + 0.025 * s; dy = fs * 0.025 * s;
      } else if (P.motion === 'wave') {
        const ph = 2 * Math.PI * (u * 2) - gi * 0.45;
        dy = Math.sin(ph) * fs * 0.1; sy = 1 + 0.1 * Math.cos(ph);
      } else if (P.motion === 'sprint') {
        const st = 0.12 * k;
        const ein = ease.outExpo(clamp01((u - st) / 0.28));
        const eout = ease.inExpo(clamp01((u - 0.68 - st) / 0.24));
        dx = (1 - ein) * -1.3 * W + eout * 1.5 * W;
        const speed = (1 - ein) + eout;
        sx = 1 + 0.7 * speed; kx = -0.45 * speed;
      }
      g.save();
      g.translate(x + dx + cw / 2, y + dy);
      g.transform(sx, 0, kx, sy, 0, 0);
      g.fillStyle = '#fff';
      g.fillText(ch, -cw / 2, 0);
      g.restore();
      x += adv + P.tracking * fs;
      gi++;
    });
  });
  g.setTransform(1, 0, 0, 1, 0, 0);
  return { fs, u };
}

/**
 * createChromeEngine(canvas, { makeCanvas }) → { render(params, tSeconds), measure(), resize(W, H), gl } or null
 * without WebGL2. makeCanvas(w, h) returns a 2D canvas for the layout mask.
 */
export function createChromeEngine(canvas, opts) {
  let gl = null;
  try { gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }); } catch (e) { gl = null; }
  if (!gl) return null;
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null;
  const makeCanvas = (opts && opts.makeCanvas) || ((w, h) => { const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas'); c.width = w; c.height = h; return c; });

  function compile(src, type) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('ntl-type-chrome shader: ' + gl.getShaderInfoLog(s));
    return s;
  }
  function program(fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(VERT, gl.VERTEX_SHADER)); gl.attachShader(p, compile(fs, gl.FRAGMENT_SHADER)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('ntl-type-chrome link: ' + gl.getProgramInfoLog(p));
    const loc = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ''); loc[name] = gl.getUniformLocation(p, name); }
    return { p, loc };
  }
  const P_SEED = program(SEED), P_JFA = program(JFA), P_SDF = program(SDF), P_MAIN = program(MAIN);
  const vao = gl.createVertexArray();

  let W = 0, H = 0, mask, maskTex, A, B, S, maskCanvas, mg;
  function target(float, linear) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    if (float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, W, H, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const f = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, fb };
  }
  function resize(w, h) {
    w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h));
    if (w === W && h === H) return;
    [A, B, S, mask].forEach((x) => { if (x) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.fb); } });
    W = w; H = h; canvas.width = W; canvas.height = H;
    A = target(true, false); B = target(true, false); S = target(true, true); mask = target(false, false); maskTex = mask.t;
    maskCanvas = makeCanvas(W, H); maskCanvas.width = W; maskCanvas.height = H; mg = maskCanvas.getContext('2d', { willReadFrequently: true });
  }
  function bindTex(unit, tex, loc) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc, unit); }
  function pass(prog, fb) { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, W, H); gl.useProgram(prog.p); }
  function draw() { gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, 3); }

  function render(params, t) {
    const P = Object.assign({}, DEFAULTS, params);
    if (P.W && P.H) resize(P.W, P.H);
    const { fs, u } = layout(mg, P, W, H, t || 0);
    gl.bindTexture(gl.TEXTURE_2D, maskTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, maskCanvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

    pass(P_SEED, A.fb); bindTex(0, maskTex, P_SEED.loc.uMask); draw();
    let src = A, dst = B;
    let step = 1; while (step * 2 < Math.max(W, H)) step *= 2;
    for (; step >= 1; step = step >> 1) {
      pass(P_JFA, dst.fb); bindTex(0, src.t, P_JFA.loc.uSrc); gl.uniform1i(P_JFA.loc.uStep, step); draw();
      const x = src; src = dst; dst = x;
    }
    pass(P_SDF, S.fb); bindTex(0, src.t, P_SDF.loc.uSrc); bindTex(1, maskTex, P_SDF.loc.uMask); draw();

    const L = P_MAIN.loc;
    pass(P_MAIN, null);
    bindTex(0, S.t, L.uSdf);
    const variant = PALETTES[P.variant] ? P.variant : 'pink';
    gl.uniform3fv(L.uLab, new Float32Array(PALETTES[variant].flatMap(oklab)));
    gl.uniform2f(L.uRes, W, H);
    gl.uniform1f(L.uMetal, METAL[variant]);
    const still = P.motion === 'still';
    gl.uniform1f(L.uT, t || 0); gl.uniform1f(L.uU, still ? 0.3 : u); gl.uniform1f(L.uSeed, (P.seed * 1.618) % 97);
    gl.uniform1f(L.uDepth, (0.03 + 0.14 * P.depth) * fs);
    gl.uniform1f(L.uDrip, P.drip); gl.uniform1f(L.uMelt, P.melt); gl.uniform1f(L.uIri, P.iri);
    gl.uniform1f(L.uGloss, P.gloss); gl.uniform1f(L.uGrain, P.grain); gl.uniform1f(L.uFs, fs);
    draw();
    return { fs, u, W, H };
  }

  /**
   * The street test: mean relative luminance inside the letters and of the ground around them, and their
   * contrast ratio (WCAG formula). From across the street the eye averages the surface, so the mean is the
   * honest number: a chrome letter full of horizon can average out to the ground it stands on.
   */
  function measure() {
    const px = new Uint8Array(W * H * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const m = mg.getImageData(0, 0, W, H).data;
    const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    let si = 0, ni = 0, so = 0, no = 0;
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
      const mi = (y * W + x) * 4, gi = ((H - 1 - y) * W + x) * 4;
      const Y = 0.2126 * lin(px[gi]) + 0.7152 * lin(px[gi + 1]) + 0.0722 * lin(px[gi + 2]);
      if (m[mi] > 200) { si += Y; ni++; } else if (m[mi] < 10) { so += Y; no++; }
    }
    const a = si / Math.max(1, ni), b = so / Math.max(1, no);
    return { letter: a, ground: b, contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
  }
  return { render, measure, resize, gl, canvas };
}
