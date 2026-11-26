// ntl-type engine — GPU kinetic type sketches (NTL pitch, Typography direction, 16 Nov 2026).
// Plain JS, shared word for word with the artifact ntl-type-engine.html (the same file with `export `
// stripped). Jack's three moves: add a dimension, add texture, break the format. Four reference looks:
// Inflated, Extruded (built up, then blown apart), Energy (light trails along a motion path),
// Handmade (London surfaces: tube tiles, fly-poster, signwriter, chalk).
//
// Pipeline per frame, all but the first step on the GPU (WebGL2):
//   1. layout (Canvas 2D): the words, one glyph at a time, moved by the motion preset; R = coverage,
//      G/R = glyph index, so each letter can carry its own colour.
//   2. seed + jump flood: the nearest edge pixel for every pixel, in log2(size) passes.
//   3. signed distance in px (inside positive).
//   4. one shading pass per look, reading only the distance field and the glyph index.
// Colour: palettes are OKLCH, passed as OKLab; intended blends mix in OKLab, distinct colours keep
// hard edges (extrusion bands, tiles, poster inks).

export const PALETTES = [
  // bg, bg2, a, b, c, dark   (OKLCH: L, C, h°)
  { name: 'Volt night', c: [[0.17, 0.03, 265], [0.27, 0.07, 285], [0.93, 0.21, 125], [0.70, 0.21, 42], [0.62, 0.25, 335], [0.10, 0.02, 265]] },
  { name: 'London dusk', c: [[0.28, 0.10, 300], [0.70, 0.16, 48], [0.97, 0.03, 90], [0.64, 0.23, 27], [0.82, 0.15, 78], [0.14, 0.05, 285]] },
  { name: 'Tube tiles', c: [[0.93, 0.03, 95], [0.86, 0.04, 85], [0.42, 0.17, 263], [0.45, 0.16, 25], [0.56, 0.12, 160], [0.21, 0.02, 250]] },
  { name: 'Chrome', c: [[0.20, 0.00, 0], [0.38, 0.01, 250], [0.93, 0.01, 250], [0.74, 0.02, 250], [0.64, 0.22, 30], [0.08, 0.00, 0]] },
  { name: 'Pitch white', c: [[0.97, 0.01, 100], [0.90, 0.02, 100], [0.22, 0.03, 262], [0.68, 0.22, 36], [0.90, 0.20, 125], [0.16, 0.02, 262]] },
  { name: 'Track orange', c: [[0.66, 0.21, 42], [0.76, 0.17, 60], [0.98, 0.01, 90], [0.20, 0.03, 30], [0.93, 0.21, 125], [0.18, 0.04, 35]] },
];

export const FONTS = [
  { label: 'Grotesk Black', family: '"Helvetica Neue", Helvetica, Arial, sans-serif', weight: 900 },
  { label: 'Futura Condensed', family: 'Futura, "Century Gothic", sans-serif', weight: 800, stretch: 'condensed' },
  { label: 'Condensed', family: '"Avenir Next Condensed", "Arial Narrow", sans-serif', weight: 800 },
  { label: 'Impact', family: 'Impact, Haettenschweiler, "Arial Black", sans-serif', weight: 400 },
  { label: 'Rounded', family: '"SF Pro Rounded", ui-rounded, "Arial Rounded MT Bold", sans-serif', weight: 900 },
  { label: 'Didone', family: 'Didot, "Bodoni 72", "Bodoni MT", serif', weight: 700 },
  { label: 'Mono', family: 'Menlo, "SF Mono", "Courier New", monospace', weight: 700 },
];

export const MODES = ['inflated', 'extruded', 'energy', 'handmade', 'material'];
export const SURFACES = ['tiles', 'poster', 'signwriter', 'chalk'];
// Material look (16 Nov, after Marcus's Vincent Schwenk reference): type as tactile objects under soft studio light.
export const MATERIALS = ['chocolate', 'terry', 'clay', 'chrome', 'crunch'];
export const MOTIONS = ['still', 'sprint', 'wave', 'stack', 'tumble'];

export const DEFAULTS = {
  text: 'LONDON\nNEVER\nSTILL', font: 0, mode: 'inflated', surface: 'tiles', material: 'chocolate', palette: 0, motion: 'sprint',
  size: 0.86, leading: 0.86, tracking: -0.02, rotate: 0, skew: 0, offX: 0, offY: 0,
  depth: 0.5, burst: 0.35, trail: 0.5, curl: 0.4, angle: -35, gloss: 0.6, grain: 0.35,
  period: 4, seed: 1,
};

function oklab([L, C, h]) { const r = (h * Math.PI) / 180; return [L, C * Math.cos(r), C * Math.sin(r)]; }
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = { outExpo: (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x)), inExpo: (x) => (x <= 0 ? 0 : Math.pow(2, 10 * x - 10)), smooth: (x) => x * x * (3 - 2 * x) };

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
uniform sampler2D uSdf,uMask;
uniform vec2 uRes;uniform vec3 uLab[6];
uniform int uMode,uSurf,uMat;
uniform float uT,uSeed,uDepth,uBurst,uBuild,uTrail,uCurl,uAngle,uGloss,uGrain,uFs;
out vec4 o;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec2 h22(vec2 p){float a=h21(p);return vec2(a,h21(p+a*17.13+3.1));}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float a=h21(i),b=h21(i+vec2(1,0)),c=h21(i+vec2(0,1)),d=h21(i+vec2(1,1));return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return s;}
vec3 lab2lin(vec3 c){float l=c.x+.3963377774*c.y+.2158037573*c.z,m=c.x-.1055613458*c.y-.0638541728*c.z,s=c.x-.0894841775*c.y-1.291485548*c.z;l=l*l*l;m=m*m*m;s=s*s*s;
return vec3(4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s);}
vec3 okmix(int i,int j,float t){return lab2lin(mix(uLab[i],uLab[j],clamp(t,0.,1.)));}
vec3 pal(int i){return lab2lin(uLab[i]);}
vec3 toSrgb(vec3 c){c=clamp(c,0.,1.);return mix(12.92*c,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
float sd(vec2 p){return texture(uSdf,p/uRes).r;}
int gid(vec2 p){vec4 m=texelFetch(uMask,ivec2(clamp(p,vec2(0.),uRes-1.)),0);return m.r>.02?int(floor(clamp(m.g/m.r,0.,.999)*8.))%8:0;}
vec3 glyphLab(int g){return uLab[2+g%3];}
vec3 background(vec2 p){vec2 u=p/uRes;float n=fbm(u*vec2(2.,3.)+uSeed*.37+uT*.03);return okmix(0,1,u.y*.9+(n-.5)*.5);}
const vec3 LIGHT=vec3(-.45,.55,.7);

// INFLATED: a balloon profile over the distance field, glossy, with a cast shadow
float hgt(vec2 p){float x=clamp(sd(p)/uDepth,0.,1.);return uDepth*sqrt(max(0.,1.-(1.-x)*(1.-x)));}
vec3 inflated(vec2 p){
 vec3 bg=background(p);float d=sd(p);
 float sh=smoothstep(uDepth*1.1,-uDepth*.4,sd(p+vec2(-.45,.6)*uDepth));bg*=1.-.5*sh;
 if(d<=-1.)return bg;
 float hx=hgt(p+vec2(1,0))-hgt(p-vec2(1,0)),hy=hgt(p+vec2(0,1))-hgt(p-vec2(0,1));
 vec3 n=normalize(vec3(-hx*.5,-hy*.5,1.)),L=normalize(LIGHT),V=vec3(0,0,1),H=normalize(L+V);
 vec3 base=lab2lin(glyphLab(gid(p)));
 float df=max(dot(n,L),0.);
 float sp=pow(max(dot(n,H),0.),mix(14.,160.,uGloss))*(.2+1.4*uGloss);
 vec3 r=reflect(-V,n);float fr=pow(1.-max(n.z,0.),2.2);
 float box=smoothstep(.08,.0,abs(r.x+.35))*smoothstep(-.1,.3,r.y);
 vec3 env=okmix(0,1,r.y*.5+.5);
 vec3 col=base*(.24+.82*df)+env*fr*.55+vec3(sp)+vec3(box)*uGloss*.5;
 return mix(bg,col,smoothstep(-1.,1.,d));}

// EXTRUDED: stepped 2.5D extrusion, the front cut into shards that fly along the motion path
vec2 shard(vec2 p){
 float cs=uFs*.32;vec2 g=floor(p/cs),f=fract(p/cs);float md=1e9;vec2 mc=g;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 o=vec2(x,y);vec2 c=o+h22(g+o+uSeed);float dd=dot(c-f,c-f);if(dd<md){md=dd;mc=g+o;}}
 vec2 h=h22(mc*1.7+uSeed*2.3);
 vec2 dir=normalize(vec2(1.,.3)+(h-.5)*1.5);
 return dir*uBurst*uFs*(.3+1.7*h.x*h.x)*(.4+(mc.x*cs)/uRes.x);}
vec3 extruded(vec2 p){
 vec3 bg=background(p);
 vec2 q=uBurst>.001?p-shard(p):p;
 float a=uAngle;vec2 e=vec2(cos(a),sin(a));
 float len=uDepth*uBuild;const int N=72;float st=len/float(N);
 float d0=sd(q);
 vec3 col=bg;bool hit=false;
 for(int k=N;k>=1;k--){ // back to front, nearest wins
  vec2 qk=q-e*st*float(k);float dk=sd(qk);
  if(dk>0.){float t=float(k)/float(N);float tb=floor(t*6.)/6.;
   vec2 gr=vec2(sd(qk+vec2(1,0))-sd(qk-vec2(1,0)),sd(qk+vec2(0,1))-sd(qk-vec2(0,1)));
   float lit=.62+.38*dot(normalize(gr+1e-5),normalize(vec2(.6,-.8)));
   col=okmix(3,5,tb)*lit;hit=true;}}
 if(!hit){float sh=smoothstep(uFs*.2,-uFs*.05,sd(q-e*len*.6));col=bg*(1.-.35*sh);}
 vec3 front=lab2lin(glyphLab(gid(q)))*(.92+.12*(q.y/uRes.y));
 front=mix(front,vec3(1.),.35*smoothstep(1.8,.4,d0)*step(0.,d0));
 return mix(col,front,smoothstep(-.8,.8,d0));}

// ENERGY: trace back along a flow field; the letters leave light trails behind them
vec2 flow(vec2 p){float a=uAngle+3.14159+(vn(p/(uFs*1.1)+vec2(uT*.25,uSeed))-.5)*3.*uCurl;return vec2(cos(a),sin(a));}
vec3 energy(vec2 p){
 vec3 bg=pal(5)*(.55+.5*fbm(p/uRes*3.+uSeed));
 vec3 acc=vec3(0.);vec2 q=p;float st=uTrail/48.;
 for(int i=0;i<48;i++){q+=flow(q)*st;float m=smoothstep(-1.5,1.5,sd(q));float t=float(i)/47.;float w=(1.-t)*(1.-t);
  vec3 c=t<.5?okmix(2,3,t*2.):okmix(3,4,(t-.5)*2.);acc+=c*m*w;}
 acc*=3./48.*1.3;
 float d=sd(p);float core=smoothstep(-1.,1.,d);
 float glow=exp(-max(-d,0.)/(uFs*.025))*(1.-core);
 vec3 col=bg+acc+pal(2)*glow*.3;
 col=1.-exp(-col*1.2);
 vec3 hot=mix(pal(2),vec3(1.),.12+.25*smoothstep(uFs*.02,0.,abs(d-uFs*.03)));
 return mix(col,hot,core);}

// HANDMADE surfaces
vec3 tiles(vec2 p){
 float cs=max(5.,uDepth);vec2 g=floor(p/cs),f=fract(p/cs);
 bool inT=sd((g+.5)*cs)>0.;int gi=gid((g+.5)*cs);
 vec3 lab=inT?glyphLab(gi):uLab[0];lab.x+=(h21(g+uSeed)-.5)*.05;
 vec2 e=min(f,1.-f);float gw=.055;
 if(min(e.x,e.y)<gw)return okmix(0,5,.4)*(.8+.25*vn(p*.4));
 vec2 b=smoothstep(gw,gw+.14,e);
 vec3 n=normalize(vec3((f.x<.5?-1.:1.)*(1.-b.x)*.9,(f.y<.5?-1.:1.)*(1.-b.y)*.9,1.));
 vec3 L=normalize(LIGHT);float df=max(dot(n,L),0.);
 float sp=pow(max(dot(n,normalize(L+vec3(0,0,1))),0.),70.)*(.15+.9*uGloss);
 float dirt=fbm(p/cs*.6+uSeed)*.16;
 return lab2lin(lab)*(.5+.55*df)*(1.-dirt)+sp;}
vec3 poster(vec2 p){
 vec2 sz=uFs*vec2(1.7,2.3);vec2 c=floor((p+h21(vec2(floor(p.y/sz.y),uSeed))*sz.x)/sz);
 float hh=h21(c+uSeed);vec3 paper=okmix(0,1,hh*.5);
 vec2 wp=p/(uFs*.3)+uSeed*2.;float w0=fbm(wp);vec2 wg=vec2(fbm(wp+vec2(.08,0.))-w0,fbm(wp+vec2(0.,.08))-w0);
 float lit=1.+dot(wg,vec2(-.6,.8))*6.;
 float rough=(fbm(p/(uFs*.07)+11.)-.5)*uFs*.06;
 float d=sd(p)+rough;
 float d2=sd(p+vec2(uFs*.035,-uFs*.022))+rough;
 float ang=.26;mat2 R=mat2(cos(ang),-sin(ang),sin(ang),cos(ang));float ds=max(4.,uFs*.045);
 vec2 hc=fract(R*p/ds)-.5;float tone=.35+.55*(1.-p.y/uRes.y);float dot1=step(length(hc),sqrt(tone)*.6);
 vec3 col=paper;
 col*=mix(vec3(1.),pal(3),step(0.,d2)*.92);
 col*=mix(vec3(1.),pal(5),step(0.,d)*dot1);
 return col*lit;}
vec3 signw(vec2 p){
 vec2 wob=(vec2(vn(p/(uFs*.5)+uSeed),vn(p/(uFs*.5)+uSeed+5.))-.5)*uFs*.025;
 float d=sd(p+wob),ow=uFs*.05,so=uFs*.075;
 vec3 col=pal(5)*(.8+.35*fbm(vec2(p.x/(uFs*3.),p.y/(uFs*.04))+uSeed));
 float dsh=sd(p+wob+vec2(-so,so));
 col=mix(col,pal(3)*.6,smoothstep(-.7,.7,dsh+ow));
 col=mix(col,pal(0),smoothstep(-.7,.7,d+ow));
 float s=fbm(vec2(p.x*.015,p.y*.003)+uSeed);float sheen=.5+.5*sin((p.x+p.y)/(uFs*.7)-uT*.8);
 vec3 leaf=uLab[4];leaf.x=clamp(leaf.x+(s*sheen-.3)*.4,0.,1.);
 col=mix(col,lab2lin(leaf),smoothstep(-.7,.7,d));
 float pin=smoothstep(.9,0.,abs(d-uFs*.07)-uFs*.006);
 return mix(col,pal(2),pin*step(uFs*.04,d));}
vec3 chalk(vec2 p){
 vec3 board=okmix(5,1,.12)*(.85+.25*fbm(p/uFs*2.+uSeed));
 float d=sd(p+(vec2(vn(p*.05),vn(p*.05+3.))-.5)*uFs*.03);
 float grain=vn(p*.9+uSeed*13.)*.6+vn(p*.23)*.4;
 float stroke=smoothstep(-uFs*.02,uFs*.02,d);
 float streak=vn(vec2(p.x*.6,p.y*.04)+uSeed*7.)*.5+grain*.5;
 float cov=step(1.-stroke*.7,streak);
 vec3 c=pal(2+gid(p)%3)*.9;
 board+=c*.03*smoothstep(-uFs*.2,0.,d);
 return mix(board,c,cov*stroke);}

// MATERIAL: tactile objects under a soft studio key. 0 chocolate, 1 terry towel, 2 clay, 3 ribbed chrome, 4 crunch
float vor(vec2 p){vec2 g=floor(p),f=fract(p);float md=8.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 o=vec2(x,y);vec2 r=o+h22(g+o+uSeed)-f;md=min(md,dot(r,r));}return sqrt(md);}
float fuzz(vec2 p){return uMat==1?(vn(p/(uFs*.006))*.7+vn(p/(uFs*.02))*.3-.5)*uFs*.035:0.;}
float mh(vec2 p){
 float d=sd(p)+fuzz(p);float D=uDepth;float x=clamp(d/D,0.,1.);
 float h=D*sqrt(max(0.,1.-(1.-x)*(1.-x)));
 if(uMat==0){float y=clamp(d/(D*.55),0.,1.);h=D*.55*y*y*(3.-2.*y);h-=D*.07*smoothstep(uFs*.014,0.,abs(d-D*.9));h+=(vn(p/(uFs*.25))-.5)*D*.03;}
 else if(uMat==1){h+=(vn(p/(uFs*.005))*.6+vn(p/(uFs*.013)+3.)*.4)*D*.22*smoothstep(-D*.1,D*.2,d);}
 else if(uMat==2){float f=fbm(p/(uFs*.18)+uSeed);h+=(f-.5)*D*.35+sin(f*90.)*D*.012;}
 else if(uMat==3){h+=sin(d/(uFs*.032)*6.2832)*D*.06*smoothstep(0.,D*.25,d);}
 else {float v=vor(p/(uFs*.04));h-=smoothstep(.32,.05,v)*D*.16*step(0.,d);h+=(vn(p/(uFs*.008))-.5)*D*.06;}
 return h;}
vec3 matBase(int g){
 if(uMat==0){vec3 c[3]=vec3[3](vec3(.36,.045,45.),vec3(.27,.035,40.),vec3(.88,.035,85.));vec3 k=c[g%3];float r=radians(k.z);return lab2lin(vec3(k.x,k.y*cos(r),k.y*sin(r)));}
 if(uMat==4){vec3 k=mix(glyphLab(g),vec3(.84,.02,.06),.55);return lab2lin(k);}
 return lab2lin(glyphLab(g));}
vec3 studioEnv(vec3 r){float box=smoothstep(.16,.02,abs(r.x+.4))*smoothstep(-.3,.3,r.y)+.8*smoothstep(.1,.0,abs(r.x-.5))*smoothstep(-.1,.4,r.y);
 float sweep=mix(.02,.45,smoothstep(-.6,.9,r.y))+.25*smoothstep(.2,.9,r.x*r.x+r.y*r.y);
 return mix(vec3(sweep),okmix(0,1,r.y*.5+.5),.35)+vec3(box)*1.8;}
vec3 material(vec2 p){
 vec2 u=p/uRes;vec3 bg=background(p)*(1.-.45*length((u-vec2(.5,.55))*vec2(1.,1.3)));
 float d=sd(p)+fuzz(p);float D=uDepth;
 float sh=smoothstep(D*2.2,-D*.6,sd(p+vec2(-.3,.75)*D*1.4));float ao=smoothstep(D*.7,-D*.1,sd(p));
 bg*=1.-.6*sh-.25*ao;
 if(d<=-1.5)return bg;
 float e=1.5;float hx=mh(p+vec2(e,0))-mh(p-vec2(e,0)),hy=mh(p+vec2(0,e))-mh(p-vec2(0,e));
 vec3 n=normalize(vec3(-hx/(2.*e),-hy/(2.*e),1.)),L=normalize(vec3(-.5,.6,.65)),V=vec3(0,0,1),H=normalize(L+V);
 int g=gid(p);vec3 base=matBase(g);
 float ndl=dot(n,L),fr=pow(1.-max(n.z,0.),3.);
 float occ=.55+.45*clamp(sd(p)/(D*.5),0.,1.);
 vec3 col;
 if(uMat==3){vec3 r=reflect(-V,n);r.xy+=n.xy*1.5;col=studioEnv(normalize(r))*mix(vec3(1.),base,.3)*(.4+.6*occ)+pow(max(dot(n,H),0.),200.)*2.;}
 else{
  float w=uMat==0?.1:uMat==1?.6:.4;float df=clamp((ndl+w)/(1.+w),0.,1.);
  float ex=uMat==0?mix(40.,180.,uGloss):uMat==2?mix(6.,30.,uGloss):uMat==4?20.:4.;
  float ks=uMat==0?.5+1.2*uGloss:uMat==2?.06+.25*uGloss:uMat==4?.12:0.;
  col=base*(.18+.95*df)*occ+vec3(pow(max(dot(n,H),0.),ex)*ks);
  if(uMat==0)col=col*1.35+studioEnv(normalize(reflect(-V,n)+vec3(n.xy,0.)))*base*1.2*(.3+.7*fr)*uGloss;
  if(uMat==1)col+=base*fr*.9+mix(base,vec3(1.),.4)*.25*smoothstep(.3,.9,vn(p/(uFs*.005)));
  if(uMat==2)col+=base*vec3(1.,.55,.4)*.18*(1.-df);
  if(uMat==4){float v=vor(p/(uFs*.04));col*=.55+.45*smoothstep(.05,.3,v);col+=step(.985,h21(floor(p/2.)+uSeed))*.8*df;}}
 return mix(bg,col,smoothstep(-1.5,1.,d));}

void main(){vec2 p=gl_FragCoord.xy;vec3 col;
 if(uMode==0)col=inflated(p);else if(uMode==1)col=extruded(p);else if(uMode==2)col=energy(p);else if(uMode==4)col=material(p);
 else if(uSurf==0)col=tiles(p);else if(uSurf==1)col=poster(p);else if(uSurf==2)col=signw(p);else col=chalk(p);
 col+=(h21(p+fract(uT*7.13))-.5)*uGrain*.07;
 o=vec4(toSrgb(col),1.);}`;

/** Lay out the words into a 2D mask canvas: R = coverage, G/R = glyph index / 8. */
export function layout(g, P, W, H, t) {
  const f = FONTS[P.font] || FONTS[0];
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const lines = String(P.text || ' ').split('\n');
  const setFont = (px) => { g.font = `${f.weight} ${px}px ${f.family}`; try { g.fontStretch = f.stretch || 'normal'; } catch (e) { /* older canvas */ } };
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
    const lw = (g.measureText(line).width + Math.max(0, chars.length - 1) * P.tracking * fs);
    const y = -blockH / 2 + fs * 0.72 + li * lead;
    let x = -lw / 2;
    chars.forEach((ch, ci) => {
      const cw = g.measureText(ch).width;
      // advance with the pair's real width so kerning survives
      const adv = ci < chars.length - 1 ? g.measureText(ch + chars[ci + 1]).width - g.measureText(chars[ci + 1]).width : cw;
      let dx = 0, dy = 0, sx = 1, sy = 1, kx = 0, rot = 0;
      const k = gi / Math.max(1, total - 1);
      if (P.motion === 'sprint') {
        const st = 0.12 * k;
        const ein = ease.outExpo(clamp01((u - st) / 0.28));
        const eout = ease.inExpo(clamp01((u - 0.68 - st) / 0.24));
        dx = (1 - ein) * -1.3 * W + eout * 1.5 * W;
        const speed = (1 - ein) + eout;
        sx = 1 + 0.7 * speed; kx = -0.45 * speed;
      } else if (P.motion === 'wave') {
        const ph = 2 * Math.PI * (u * 2) - gi * 0.45;
        dy = Math.sin(ph) * fs * 0.12; sy = 1 + 0.14 * Math.cos(ph);
      } else if (P.motion === 'stack') {
        const ph = 2 * Math.PI * u - gi * 0.35;
        sy = 1 + 0.6 * Math.pow(Math.max(0, Math.sin(ph)), 3);
      } else if (P.motion === 'tumble') {
        // loose objects floating in a studio: each letter its own tilt and bob
        const hsh = (n) => { const s = Math.sin(n * 127.1 + (P.seed || 1) * 311.7) * 43758.5; return s - Math.floor(s); };
        const ph = 2 * Math.PI * u + gi * 1.7;
        rot = (hsh(gi) - 0.5) * 0.7 + Math.sin(ph) * 0.12;
        dy = Math.sin(ph) * fs * 0.07 + (hsh(gi + 50) - 0.5) * fs * 0.18;
        dx = Math.cos(ph * 0.5) * fs * 0.03;
      }
      g.save();
      g.translate(x + dx + cw / 2, y + dy);
      if (rot) { g.translate(0, -fs * 0.36); g.rotate(rot); g.translate(0, fs * 0.36); }
      g.transform(sx, 0, kx, sy, 0, 0);
      g.fillStyle = `rgb(255,${Math.round(((gi % 8) + 0.5) * 31.875)},0)`;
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
 * createTypeEngine(canvas, { makeCanvas }) → { render(params, tSeconds), resize(W, H), gl } or null
 * without WebGL2. makeCanvas(w, h) returns a 2D canvas for the layout mask (document or OffscreenCanvas).
 */
export function createTypeEngine(canvas, opts) {
  let gl = null;
  try { gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }); } catch (e) { gl = null; }
  if (!gl) return null;
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null;
  const makeCanvas = (opts && opts.makeCanvas) || ((w, h) => { const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas'); c.width = w; c.height = h; return c; });

  function compile(src, type) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('ntl-type shader: ' + gl.getShaderInfoLog(s));
    return s;
  }
  function program(fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(VERT, gl.VERTEX_SHADER)); gl.attachShader(p, compile(fs, gl.FRAGMENT_SHADER)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('ntl-type link: ' + gl.getProgramInfoLog(p));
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
    maskCanvas = makeCanvas(W, H); maskCanvas.width = W; maskCanvas.height = H; mg = maskCanvas.getContext('2d', { willReadFrequently: false });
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
    bindTex(0, S.t, L.uSdf); bindTex(1, maskTex, L.uMask);
    const pal = (PALETTES[P.palette] || PALETTES[0]).c;
    gl.uniform3fv(L.uLab, new Float32Array(pal.flatMap(oklab)));
    gl.uniform2f(L.uRes, W, H);
    const mode = Math.max(0, MODES.indexOf(P.mode));
    gl.uniform1i(L.uMode, mode); gl.uniform1i(L.uSurf, Math.max(0, SURFACES.indexOf(P.surface)));
    gl.uniform1i(L.uMat, Math.max(0, MATERIALS.indexOf(P.material)));
    const animated = P.motion !== 'still';
    const build = animated ? ease.smooth(clamp01(u / 0.3)) : 1;
    const burst = P.burst * (animated ? ease.smooth(clamp01((u - 0.5) / 0.3)) : 1);
    const depth = mode === 0 ? (0.02 + 0.16 * P.depth) * fs : mode === 1 ? P.depth * 1.2 * fs : mode === 4 ? (0.04 + 0.2 * P.depth) * fs : (0.05 + 0.22 * P.depth) * fs;
    gl.uniform1f(L.uT, t || 0); gl.uniform1f(L.uSeed, P.seed * 1.618 % 97); gl.uniform1f(L.uDepth, depth);
    gl.uniform1f(L.uBurst, burst); gl.uniform1f(L.uBuild, build);
    gl.uniform1f(L.uTrail, P.trail * 3 * fs); gl.uniform1f(L.uCurl, P.curl);
    gl.uniform1f(L.uAngle, (P.angle * Math.PI) / 180); gl.uniform1f(L.uGloss, P.gloss); gl.uniform1f(L.uGrain, P.grain);
    gl.uniform1f(L.uFs, fs);
    draw();
    return { fs, u, W, H };
  }
  return { render, resize, gl, canvas };
}

/** A seeded variation inside one look: same words and format, everything else rolled. */
export function vary(base, seed, keepMode) {
  let s = (seed * 9301 + 49297) % 233280;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const pick = (a) => a[Math.floor(r() * a.length) % a.length];
  const v = Object.assign({}, base, {
    seed,
    mode: keepMode ? base.mode : pick(MODES),
    surface: pick(SURFACES),
    material: pick(MATERIALS),
    palette: Math.floor(r() * PALETTES.length),
    font: Math.floor(r() * FONTS.length),
    size: 0.7 + r() * 0.75,
    rotate: r() < 0.35 ? (r() - 0.5) * 24 : 0,
    skew: r() < 0.3 ? (r() - 0.5) * 30 : 0,
    tracking: -0.05 + r() * 0.08,
    depth: 0.25 + r() * 0.7,
    burst: r() < 0.5 ? 0 : r() * 0.8,
    trail: 0.25 + r() * 0.7,
    curl: r(),
    angle: Math.round(-180 + r() * 360),
    gloss: r(),
  });
  return v;
}
