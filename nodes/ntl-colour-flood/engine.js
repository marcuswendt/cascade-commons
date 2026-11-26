// ntl-colour-flood engine — GPU colour-flooding sketches (NTL pitch, Jack's "Colour Flooding" post, 16 Nov 2026).
// Plain JS, shared word for word with the artifact ntl-colour-flooding.html (the same file with `export `
// stripped). Two looks recreated from Jack's references:
//   contour  (after marioecg): a high-key field crossed by a superellipse contour, tiled so it leaves
//            the frame and re-enters from the neighbouring cell, with a second family on the half-shifted
//            lattice so one is always in view. The line is a white hairline sampled once per RGB channel at shifted distances: that
//            shift (wider on tight curves, drifting along the contour) is the prism split
//            ("dispersion"). Small shapes bloom a saturated violet-to-red core.
//   capsule  (after teknosis): a vertical stadium with a nested inner stadium, both gradient-mapped by
//            one flowing scalar field. The inner one folds along its medial axis (the crease), the ring
//            sits a step above it (the bevel). The gradient map cycles through eight palettes, holding
//            each one before it turns, so the states stay distinct.
// Colour: palettes are OKLCH, passed as OKLab; every blend mixes in OKLab.
// One full-screen pass per look, no textures: it renders the same in Studio, the exported editor and
// the artifact. Time loops exactly over `period` seconds.

export const LOOKS = ['contour', 'capsule'];

// contour: the spectral lookup, warm side positive, in units of the rim width (OKLCH: L, C, h°)
// contour (v2, 16 Nov, after Marcus's notes): one white hairline whose RGB channels part, so the prism
// fringes come out of the split itself rather than painted stripes. Either side of the line a soft field:
// a pale warm tint on the warm side, a cool blue that eases into lavender on the other.
// field, field2, warm near the line, cool near the line, cool lavender, core violet, core red (OKLCH)
export const CONTOUR_FIELD = [
  [0.935, 0.018, 295], [0.955, 0.012, 250],
  [0.985, 0.055, 98], [0.70, 0.13, 262], [0.86, 0.05, 285],
  [0.48, 0.24, 288], [0.60, 0.23, 8],
];

// capsule: eight gradient maps, dark to light end (five OKLCH stops each)
export const PALETTES = [
  { name: 'Amber tide', c: [[0.17, 0.05, 40], [0.47, 0.12, 58], [0.74, 0.13, 80], [0.88, 0.09, 170], [0.58, 0.17, 265]] },
  { name: 'Ember', c: [[0.17, 0.06, 15], [0.50, 0.18, 30], [0.76, 0.13, 55], [0.89, 0.10, 100], [0.78, 0.12, 165]] },
  { name: 'Magenta', c: [[0.14, 0.08, 300], [0.42, 0.20, 318], [0.68, 0.18, 350], [0.85, 0.08, 40], [0.86, 0.10, 88]] },
  { name: 'Periwinkle', c: [[0.30, 0.16, 268], [0.50, 0.19, 275], [0.68, 0.14, 292], [0.80, 0.10, 335], [0.88, 0.06, 20]] },
  { name: 'Teal lavender', c: [[0.42, 0.09, 185], [0.62, 0.10, 172], [0.79, 0.07, 195], [0.76, 0.09, 280], [0.84, 0.07, 300]] },
  { name: 'Mint olive', c: [[0.48, 0.10, 112], [0.68, 0.12, 120], [0.83, 0.09, 150], [0.89, 0.06, 175], [0.80, 0.07, 250]] },
  { name: 'Orange mint', c: [[0.30, 0.09, 35], [0.60, 0.17, 48], [0.80, 0.13, 75], [0.90, 0.08, 130], [0.88, 0.07, 165]] },
  { name: 'Peach plum', c: [[0.10, 0.03, 285], [0.32, 0.16, 300], [0.62, 0.17, 345], [0.81, 0.09, 45], [0.86, 0.12, 95]] },
];

// Room states from Jack's post: one dial each for pace, form and intensity.
export const STATES = {
  serenity: { speed: 0.45, morph: 0.35, dispersion: 0.6, bloom: 0.3, flow: 0.4 },
  anticipation: { speed: 1.0, morph: 0.7, dispersion: 1.0, bloom: 0.7, flow: 0.8 },
  moment: { speed: 1.7, morph: 1.0, dispersion: 1.6, bloom: 1.0, flow: 1.0 },
};

export const DEFAULTS = {
  look: 'contour', speed: 1, morph: 0.7, dispersion: 1, bloom: 0.7, flow: 0.8, rim: 1,
  palette: 0, cycle: true, period: 8, seed: 3,
};

function oklab([L, C, h]) { const r = (h * Math.PI) / 180; return [L, C * Math.cos(r), C * Math.sin(r)]; }

const VERT = `#version 300 es
const vec2 P[3]=vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.));
void main(){gl_Position=vec4(P[gl_VertexID],0.,1.);}`;

const COMMON = `#version 300 es
precision highp float;
uniform vec2 uRes;uniform float uT,uPeriod,uSpeed,uMorph,uDisp,uBloom,uFlow,uRim,uSeed;
out vec4 o;
const float TAU=6.2831853;
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
vec2 h21v(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 float a=h21v(i).x,b=h21v(i+vec2(1,0)).x,c=h21v(i+vec2(0,1)).x,d=h21v(i+vec2(1,1)).x;return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
vec3 lab2lin(vec3 c){float l=c.x+.3963377774*c.y+.2158037573*c.z,m=c.x-.1055613458*c.y-.0638541728*c.z,s=c.x-.0894841775*c.y-1.291485548*c.z;l=l*l*l;m=m*m*m;s=s*s*s;
 return vec3(4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s);}
vec3 toSrgb(vec3 c){c=clamp(c,0.,1.);return mix(12.92*c,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
// loop phase: u in [0,1) over the period, so every motion closes on itself
float loopU(){return fract(uT/max(.001,uPeriod));}
`;

// CONTOUR: eight seeded beats around the loop, eased from one to the next
const CONTOUR = COMMON + `
uniform vec3 uField[7];
const int NB=14;
struct Beat{float n,ax,ay,r,r2,ox,oy,pol,w2;};
Beat beat(int i){
 float s=uSeed*7.31+float(i)*13.17;
 Beat b;
 // exponent: astroid (<1), diamond (1), circle (2), squircle (4+); morph widens the range
 float e=h11(s+1.);
 b.n=mix(2.,mix(.7,5.,e),clamp(uMorph,0.,1.));
 float asp=mix(1.,mix(.45,1.8,h11(s+2.)),clamp(uMorph,0.,1.));
 b.ax=sqrt(asp);b.ay=1./sqrt(asp);
 // size: a small bloom now and then, otherwise frame-sized; the second level covers the rest
 float r=h11(s+3.);
 b.r=r<.16?.05+r*.4:.13+(r-.16)*.4;
 // the second family sits on the half-shifted lattice: when one is at the corners, the other is
 // in the middle, so a contour is always in view
 b.r2=.1+.2*h11(s+6.);
 // cell origin: centred, or half a tile across, so the contour comes in from the edges
 float k=h11(s+4.);
 b.ox=k<.6?0.:.5;b.oy=(k>.35&&k<.85)?.5:0.;
 // which side is warm: 1 = inside (Marcus: pale warm inside, cool lavender out), 0 = flipped
 b.pol=h11(s+5.)<.8?1.:0.;
 // how much of the first family is in view: a centred dot, or a small shape parked on the edges or
 // corners, leaves the frame bare, and only then does the second family come in
 float vis=b.ox+b.oy<.1?smoothstep(.06,.15,b.r):b.ox+b.oy<.9?smoothstep(.1,.2,b.r):smoothstep(.2,.32,b.r);
 b.w2=1.-vis;
 return b;}
float sePow(vec2 q,float n){q=abs(q)+1e-5;return pow(pow(q.x,n)+pow(q.y,n),1./n);}
float field(vec2 p,Beat a,Beat b,float k,vec2 shift){
 float n=mix(a.n,b.n,k),ax=mix(a.ax,b.ax,k),ay=mix(a.ay,b.ay,k);
 vec2 off=mix(vec2(a.ox,a.oy),vec2(b.ox,b.oy),k)+shift;
 vec2 q=p-off;vec2 cell=floor(q+.5);q-=cell;
 float d=1e9;
 for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 c=q-vec2(i,j);
  d=min(d,sePow(c/vec2(ax,ay),n)*min(ax,ay));}
 return d;}
// the scene across the line, x = signed distance with the warm side positive: soft fields either
// side, a white hairline on the line. Sampled once per channel at shifted x for the prism split.
vec3 scene(float x,float w,vec3 bg,float lineAmt){
 vec3 warm=lab2lin(mix(uField[2],mix(uField[0],uField[1],.5),smoothstep(0.,.16,x)));
 float c=max(-x,0.);
 vec3 cool=lab2lin(mix(mix(uField[3],uField[4],smoothstep(0.,.035,c)),uField[0],smoothstep(.03,.17,c)));
 vec3 col=mix(cool,warm,smoothstep(-.6*w,.6*w,x));
 col=mix(col,bg,smoothstep(.1,.24,abs(x)));
 float line=exp(-(x*x)/(w*w));
 return mix(col,vec3(1.),line*lineAmt);}
// one channel's line sits off-centre: G a little to the warm side, B to the cool side, so the warm
// edge fringes yellow and the cool edge magenta, as in the reference
vec3 split(float x,float off,float w,vec3 bg,float la){
 return vec3(scene(x,w,bg,la).r,scene(x-.5*off,w,bg,la).g,scene(x+off,w,bg,la).b);}
// one contour family drawn over the field bg; returns its colour and, in dOut, its signed distance
vec3 ring(vec2 p,Beat a,Beat b,float k,vec2 shift,float r,float pol,vec3 bg,float T,float m,out float dOut){
 float f=field(p,a,b,k,shift);
 // finite differences: gradient keeps the line even on the superellipse, the laplacian is its curvature
 float e=1.5/m;
 float fx1=field(p+vec2(e,0),a,b,k,shift),fx0=field(p-vec2(e,0),a,b,k,shift),fy1=field(p+vec2(0,e),a,b,k,shift),fy0=field(p-vec2(0,e),a,b,k,shift);
 // one-sided slopes: on a ridge between two cells the centred difference cancels to zero
 float g=max(max(length(vec2(fx1-f,fy1-f)),length(vec2(f-fx0,f-fy0)))/e,.25);
 float curv=abs(fx1+fx0+fy1+fy0-4.*f)/(e*e)/g;
 float d=(f-r)/g;dOut=d;
 float w=.0042*uRim;
 // where two cells' shapes just touch, the field has a ridge, not a contour: no line there
 float la=smoothstep(160.,70.,curv);
 // the split: wider on tight curves, drifting along the contour and in time
 vec2 q=p-mix(vec2(a.ox,a.oy),vec2(b.ox,b.oy),k)-shift;q-=floor(q+.5);
 float along=atan(q.y,q.x);
 float off=uDisp*w*(1.3+.6*sin(3.*along+T)+.4*sin(5.*along-2.*T))*(.7+.8*clamp(curv*.06,0.,1.5));
 off=max(off,.4*w*uDisp);
 // warm side inside (pol 1) or outside (pol 0): crossfade the two, never pass through the line
 return mix(split(d,off,w,bg,la),split(-d,off,w,bg,la),pol);}
void main(){
 float m=min(uRes.x,uRes.y);
 vec2 p=(gl_FragCoord.xy-.5*uRes)/m;
 // speed sets how many beats fit the loop (a whole number, so the loop still closes)
 float M=max(2.,floor(float(NB)*uSpeed+.5));
 float u=loopU()*M;
 float fi=floor(u);float k=fract(u);
 // ease each beat: dwell, then move (the reference breathes, then jumps on)
 k=smoothstep(.1,.95,k);k=k*k*(3.-2.*k);
 int i0=int(mod(fi,M)),i1=int(mod(fi+1.,M));
 Beat a=beat(i0),b=beat(i1);
 float T=TAU*loopU();
 vec3 bg=lab2lin(mix(uField[0],uField[1],.5+.5*sin(p.x*2.3+p.y*1.7+T)));
 float pol=mix(a.pol,b.pol,smoothstep(.35,.65,k));
 float r=max(mix(a.r,b.r,k),.002),r2=mix(a.r2,b.r2,k);
 float d1,d2;
 vec3 c1=ring(p,a,b,k,vec2(0.),r,pol,bg,T,m,d1);
 vec3 c2=ring(p,a,b,k,vec2(.5),r2,pol,bg,T+1.7,m,d2);
 // layer the two as departures from the field, so neither leaves a seam where they meet
 vec3 col=bg+(c1-bg)+(c2-bg)*mix(a.w2,b.w2,k);
 // core bloom: inside a small shape, depth relative to its size runs violet to red
 float depth=clamp(-d1/r,0.,1.);
 float small=smoothstep(.2,.06,r)*uBloom;
 vec3 core=lab2lin(mix(uField[5],uField[6],smoothstep(.4,1.,depth)));
 col=mix(col,core,small*smoothstep(.08,.5,depth)*step(d1,0.)*.9);
 o=vec4(toSrgb(col),1.);}
`;

// CAPSULE: nested stadia, one flowing field, a gradient map that holds each palette then turns
const CAPSULE = COMMON + `
uniform vec3 uPal[40];uniform float uPalF;
float sdCap(vec2 p,float h,float r){p.y-=clamp(p.y,-h,h);return length(p)-r;}
vec3 gmap(float v){
 int i0=int(floor(uPalF))%8,i1=(i0+1)%8;float k=smoothstep(.55,1.,fract(uPalF));
 v=clamp(v,0.,1.)*4.;int j=min(int(floor(v)),3);float f=smoothstep(0.,1.,v-float(j));
 vec3 a=mix(uPal[i0*5+j],uPal[i0*5+j+1],f),b=mix(uPal[i1*5+j],uPal[i1*5+j+1],f);
 return lab2lin(mix(a,b,k));}
void main(){
 vec2 p=(gl_FragCoord.xy-.5*uRes)/uRes.y; // height = 1
 float ar=uRes.x/uRes.y;
 float R0=min(.25,.45*ar),H0=.479-R0,R1=R0*.49,H1=.354-R1;
 float dO=sdCap(p,H0,R0),dI=sdCap(p,H1,R1);
 float px=1./uRes.y;
 float U=loopU(),T=TAU*U*max(1.,floor(uSpeed+.5));
 // the flowing field: a dark lobe sweeping round the shape (a rotating linear gradient, no centre
 // singularity), a slower second one against it, noise for drift
 vec2 q=p/vec2(R0,.48);
 float f1=dot(q,vec2(cos(T+1.2),sin(T+1.2)));
 float f2=dot(q,vec2(cos(-T*.5+.7),sin(-T*.5+.7)));
 vec2 fl=vec2(cos(T),sin(T))*.35;
 float nz=vn(p*3.2+fl+uSeed)-.5;
 float base=.54+.46*uFlow*f1+.12*uFlow*f2+.22*nz*uFlow;
 // ring: lighter toward its outer edge
 float tRing=clamp((dI)/(R0-R1+1e-4),0.,1.);
 float vRing=base+.10*(tRing-.5);
 // inner: the fold along the medial axis (the distance field's ridge), shaded by the same flow
 float ax=clamp(-dI/R1,0.,1.);
 float vIn=base-.22+.30*ax-.14*(1.-ax)*f1;
 float crease=exp(-pow(p.x/(.0045),2.))*smoothstep(-H1-R1*.4,-H1+R1,p.y)*smoothstep(H1+R1*.5,H1-R1*.6,p.y)*.07;
 vIn+=crease;
 vec3 cRing=gmap(vRing),cIn=gmap(vIn);
 // bevel: the ring stands a step above the inner floor
 float occl=1.-.35*exp(-max(-dI,0.)/.018);
 cIn*=occl;
 cRing*=1.-.22*exp(-max(dI,0.)/.01);
 vec2 n=normalize(vec2(sdCap(p+vec2(px,0),H0,R0)-dO,sdCap(p+vec2(0,px),H0,R0)-dO)+1e-6);
 float rim=smoothstep(-.035,0.,dO)*max(0.,dot(n,normalize(vec2(.7,.7))));
 cRing+=rim*.18*gmap(1.);
 vec3 col=mix(cRing,cIn,smoothstep(px,-px,dI));
 // grain keeps the gradient off the banding
 float gr=(h21v(gl_FragCoord.xy+fract(uT)*91.).x-.5)/255.*2.;
 col=mix(vec3(0.),col,smoothstep(px,-px,dO));
 o=vec4(toSrgb(col)+gr,1.);}
`;

/**
 * Create the engine on a WebGL2 canvas. Returns null where WebGL2 is missing (headless cascade run).
 * render(params, tSeconds): draws one frame of params.look at params.W x params.H.
 */
export function createColourFloodEngine(canvas) {
  let gl = null;
  try { gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }); } catch (e) { gl = null; }
  if (!gl) return null;
  function compile(src, type) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('ntl-colour-flood shader: ' + gl.getShaderInfoLog(s));
    return s;
  }
  function program(fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(VERT, gl.VERTEX_SHADER)); gl.attachShader(p, compile(fs, gl.FRAGMENT_SHADER)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('ntl-colour-flood link: ' + gl.getProgramInfoLog(p));
    const loc = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ''); loc[name] = gl.getUniformLocation(p, name); }
    return { p, loc };
  }
  const PROGS = { contour: program(CONTOUR), capsule: program(CAPSULE) };
  const vao = gl.createVertexArray();
  const fieldLab = new Float32Array(CONTOUR_FIELD.flatMap(oklab));
  const palLab = new Float32Array(PALETTES.flatMap((p) => p.c.flatMap(oklab)));

  function render(params, t) {
    const P = Object.assign({}, DEFAULTS, params);
    const W = Math.max(16, Math.round(P.W || canvas.width)), H = Math.max(16, Math.round(P.H || canvas.height));
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    const look = LOOKS.includes(P.look) ? P.look : 'contour';
    const prog = PROGS[look], L = prog.loc;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.useProgram(prog.p);
    const time = t || 0;
    gl.uniform2f(L.uRes, W, H); gl.uniform1f(L.uT, time); gl.uniform1f(L.uPeriod, P.period);
    gl.uniform1f(L.uSpeed, P.speed); gl.uniform1f(L.uMorph, P.morph); gl.uniform1f(L.uDisp, P.dispersion);
    gl.uniform1f(L.uBloom, P.bloom); gl.uniform1f(L.uFlow, P.flow); gl.uniform1f(L.uRim, P.rim); gl.uniform1f(L.uSeed, P.seed);
    if (look === 'contour') {
      gl.uniform3fv(L.uField, fieldLab);
    } else {
      gl.uniform3fv(L.uPal, palLab);
      // cycle: all eight palettes once per loop, each held before it turns; otherwise the chosen one
      const u = ((time / Math.max(0.001, P.period)) % 1 + 1) % 1;
      gl.uniform1f(L.uPalF, P.cycle ? (Number(P.palette) + u * PALETTES.length) % PALETTES.length : Number(P.palette) % PALETTES.length);
    }
    gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    return { W, H, look };
  }
  return { render, gl, canvas };
}
