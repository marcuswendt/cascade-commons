// butterfly-gens: the science-based wing pattern generators and effects (bfly-gen-* and bfly-fx-* nodes).
// Built 21 Dec 2026 for the 113 Spring butterfly generator from the research note "Butterfly wing patterns: science to
// pattern generators" (vault, Work/Clients/…/441 …/). One body per mechanism, written like the bfly-wing-pattern library
// entries (a JavaScript function body taking `w`), so the same text runs on the web canvas. Differences from a library entry:
//   w.p      the node's props (every number the user can turn)
//   w.prev   the strokes the wing already has (effects read it; generators may add to it)
//   w.all    every wing of this butterfly as { part, side, outline }, all in the same root frame (fore and hind share 0,0)
//   cell helpers from PRE: K cells between K+1 spokes from the root, P(t,f) a point at angle fraction t and radius fraction f
//   of the wing, arc(), spokes(), tf(x,y), runs()/fill() for strokes inside a mask, out() the outline stroke.
// Pure maths, no Node APIs.
import { compile, finitePts, patternInput, readList, type Stroke, type Wing } from './butterfly-kit';

export const PRE = `const p=w.p,o=w.outline,a0=Math.atan2(o[0][1],o[0][0]),a1=Math.atan2(o[o.length-1][1],o[o.length-1][0]),da=a1-a0;
const len=a=>w.ray(Math.cos(a),Math.sin(a))[0];
const P=(t,f)=>{const a=a0+da*t,L=len(a);return[Math.cos(a)*L*f,Math.sin(a)*L*f];};
const K=Math.max(5,Math.min(9,Math.round(w.n/5))),tv=i=>0.03+0.94*i/K;
const arc=(t0,t1,f,u)=>{const q=[];for(let i=0;i<=24;i++)q.push(P(t0+(t1-t0)*i/24,f));return w.clipStroke(q,u);};
const spokes=(f1,u)=>{const s=[];for(let i=0;i<=K;i++)s.push(...w.clipStroke([P(tv(i),0.02),P(tv(i),f1)],u===undefined?tv(i):u));return s;};
const out=()=>({pts:o,u:0.5});
const isOut=s=>s.pts.length===o.length&&s.pts[0][0]===o[0][0]&&s.pts[0][1]===o[0][1];
const tf=(x,y)=>{const a=Math.atan2(y,x);return[(a-a0)/da,Math.hypot(x,y)/Math.max(len(a),1e-6)];};
const runs=(a,b,mask,u)=>{const s=[],N=40;let cur=null;for(let i=0;i<=N;i++){const x=a[0]+(b[0]-a[0])*i/N,y=a[1]+(b[1]-a[1])*i/N;const ok=w.inside(x,y)&&mask(x,y);if(ok){(cur=cur||[]).push([x,y]);}else if(cur){if(cur.length>1)s.push({pts:cur,u});cur=null;}}if(cur&&cur.length>1)s.push({pts:cur,u});return s;};
const fill=(deg,gap,mask,u)=>{const a=deg*Math.PI/180,dx=Math.cos(a),dy=Math.sin(a),B=w.bounds,R=Math.hypot(B.w,B.h),s=[];for(let d=-R;d<=R;d+=gap){const cx=-dy*d,cy=dx*d;s.push(...runs([cx-dx*R,cy-dy*R],[cx+dx*R,cy+dy*R],mask,u));}return s;};
const sd=(w.spec.seed>>>0);
`;

export const BODIES: Record<string, string> = {
  // 1 Venation: the Comstock–Needham vein tree from the root; the cells are the spaces between.
  venation: `const k=p.veins>0?p.veins:Math.max(5,Math.round(w.n/4));return[...w.veins(k,{branches:p.branches,bend:p.bend}),out()];`,
  // 2 Symmetry bands: basal, central and border systems; paired lines either side of each axis.
  bands: `const s=[out()],m=p.lines>0?p.lines:Math.max(2,Math.round(w.n/10));
[[0.22,p.basal],[0.55,p.central],[0.84,p.border]].forEach(([f,on])=>{if(!on)return;for(let j=-m;j<=m;j++)s.push(...arc(0,1,f+j*p.width,f));});return s;`,
  // 4 Eyespot: an organiser focus in a cell, read as rings; only some cells carry one.
  eyespot: `const s=[out()];if(p.veins)s.push(...spokes(0.97,0.5));
for(let i=0;i<K;i++){if(w.symRand()>p.chance&&i<K-2)continue;const tm=(tv(i)+tv(i+1))/2,c=P(tm,p.focus+0.14*w.symRand()*p.scatter),cw=len(a0+da*tm)*0.62*Math.abs(da)/K,R=cw*p.size;
for(let r=1;r<=p.rings;r++)s.push(...w.clipStroke(w.circle(c[0],c[1],R*r/p.rings,32),0.5));}return s;`,
  // 5 Vein shadow: a signal spreading from each vein into the cell.
  veinshadow: `const s=[out(),...spokes(0.97,0.5)],m=Math.max(3,Math.round(Math.max(5,w.n/2.5)*p.density));
for(let i=0;i<=K;i++){const t=tv(i),a=a0+da*t,nx=-Math.sin(a),ny=Math.cos(a),cw=Math.abs(da)/K;
for(let j=0;j<m;j++){const f=0.12+0.85*j/m,b=P(t,f),L=len(a)*f*cw*p.spread*(0.5+0.5*w.rand())*(1-0.5*f);
for(const d of[-1,1])s.push(...w.clipStroke([b,[b[0]+nx*d*L,b[1]+ny*d*L]],t));}}return s;`,
  // 6 Turing field: one-wavelength waves summed, iso-line drawn. 3 waves at 120° = spots, 1 = stripes, many = maze.
  turing: `const s=[out()],g=w.symRand(),rg=p.regime,nw=rg==='spots'?3:rg==='stripes'?1:rg==='maze'?9:(g<0.34?3:g<0.67?1:9),B=w.bounds,G=54,kk=2*Math.PI/(B.w*p.wavelength*(0.84+0.2*w.symRand())),ph=[],ks=[];
for(let i=0;i<nw;i++){const a=(nw===3?i*Math.PI*2/3:nw===1?0:w.rand()*Math.PI*2)+0.3*w.symRand();ks.push([Math.cos(a)*kk,Math.sin(a)*kk]);ph.push(nw<=3?0:w.rand()*6.28);}
const F=(x,y)=>{let v=0;for(let i=0;i<nw;i++)v+=Math.cos(ks[i][0]*x+ks[i][1]*y+ph[i]);return v/nw;};
const thr=(nw===3?0.18:nw===1?0.0:0.05)+p.threshold,cx=B.w/G,cy=B.h/G,V=[];
for(let j=0;j<=G;j++){V.push([]);for(let i=0;i<=G;i++)V[j].push(F(B.x0+i*cx,B.y0+j*cy)-thr);}
const ip=(a,b,pa,pb)=>{const t=a/(a-b);return[pa[0]+(pb[0]-pa[0])*t,pa[1]+(pb[1]-pa[1])*t];};
for(let j=0;j<G;j++)for(let i=0;i<G;i++){const q4=[[B.x0+i*cx,B.y0+j*cy],[B.x0+(i+1)*cx,B.y0+j*cy],[B.x0+(i+1)*cx,B.y0+(j+1)*cy],[B.x0+i*cx,B.y0+(j+1)*cy]],v=[V[j][i],V[j][i+1],V[j+1][i+1],V[j+1][i]],q=[];
for(let e=0;e<4;e++){const e2=(e+1)%4;if((v[e]>0)!==(v[e2]>0))q.push(ip(v[e],v[e2],q4[e],q4[e2]));}
if(q.length===2){const mx=(q[0][0]+q[1][0])/2,my=(q[0][1]+q[1][1])/2;if(w.inside(mx,my))s.push(...w.clipStroke(q,tf(mx,my)[0]));}
else if(q.length===4){s.push(...w.clipStroke([q[0],q[1]],0.5),...w.clipStroke([q[2],q[3]],0.5));}}
return s;`,
  // 7 Toolkit switches: optix, WntA and cortex as three named regions, each on or off, each with its own line texture.
  switches: `const s=[out()],on=p.fromSeed?[!!(sd&1),!!(sd&2),!!(sd&4)]:[p.optix,p.wnta,p.cortex];if(!on[0]&&!on[1]&&!on[2])on[sd%3]=true;
const wig=(t,k)=>p.edge*Math.sin(t*k+(sd%7));
const optix=(x,y)=>{const[t,f]=tf(x,y);return w.hind?false:(t>0.18&&t<0.86&&f>0.28+wig(t,17)&&f<0.74+wig(t,11));};
const wnta=(x,y)=>{const[t,f]=tf(x,y);return w.hind?(t>0.4&&t<0.6&&f>0.22&&f<0.92):(f>0.6+wig(t,19)&&f<0.74+wig(t,19)&&t>0.1);};
const cortex=(x,y)=>{const[t,f]=tf(x,y);return w.hind?(f<0.3+wig(t,13)):(t<0.4&&f>0.76&&f<0.9);};
if(on[0])s.push(...fill(24,p.gap*0.77,optix,0.15));
if(on[1])s.push(...fill(w.hind?90:112,p.gap,wnta,0.5));
if(on[2]){const B=w.bounds;let n=0,t=0;while(n<w.n*6&&t++<8000){const x=B.x0+B.w*w.rand(),y=B.y0+B.h*w.rand();if(w.inside(x,y)&&cortex(x,y)){s.push(...w.clipStroke([[x,y],[x+0.006,y+0.004]],0.9));n++;}}}
return s;`,
  // 8 Marginal chevrons: one mark per cell along the border system.
  chevrons: `const s=[out()];
for(let r=0;r<p.rows;r++){const f1=0.93-r*p.rowGap,f2=f1-p.depth;for(let i=0;i<K;i++){const d=0.006;s.push(...w.clipStroke([P(tv(i)+d,f1),P((tv(i)+tv(i+1))/2,f2),P(tv(i+1)-d,f1)],0.5));}}
if(p.midline)s.push(...arc(0,1,0.7,0.5));return s;`,
  // 9 Scale mosaic: scales as tiny arcs in rows on rings from the root; a banded field decides which are drawn and how big.
  scales: `const s=[out()],sc=p.size*(0.85+0.3*w.symRand()),B=w.bounds,R=Math.hypot(B.x1,B.y1)*1.05,ph=w.symRand()*6.28,th=0.6*(1-p.coverage);
for(let r=sc,row=0;r<R;r+=sc*0.78,row++){const step=sc/r,off=(row%2)*step/2;
for(let a=-Math.PI;a<Math.PI;a+=step){const aa=a+off,x=Math.cos(aa)*r,y=Math.sin(aa)*r;if(!w.inside(x,y))continue;
const[t,f]=tf(x,y),c=Math.min(1,Math.max(0,0.5+0.5*Math.sin(f*p.bands+ph)*(0.6+0.4*Math.cos(t*7))+0.35*f*f-0.15));if(c<th)continue;
const rr=sc*0.62*(0.4+0.6*c),q=[];for(let k=-4;k<=4;k++){const b=aa+Math.PI+k*0.3;q.push([x+Math.cos(b)*rr,y+Math.sin(b)*rr]);}
s.push(...w.clipStroke(q,Math.min(1,Math.max(0,t))));}}
return s;`,
  // 10 Ridge interference: very fine lines, a second layer at a slight angle: moiré.
  ridges: `const a=p.angle+(p.spread?w.symRand()*p.spread:0),B=w.bounds,k=p.lines>0?p.lines:Math.round(w.n*0.75),g=Math.max(B.w,B.h)/k,s=[out()],bd=1-p.border;
const core=(x,y)=>tf(x,y)[1]<bd,rim=(x,y)=>!core(x,y);
for(let i=0;i<p.layers;i++)s.push(...fill(a+i*p.shift,g*(1-0.08*i),core,i?0.7:0.4));
if(p.border>0)s.push(...fill(a+90,g*p.rimGap,rim,0.95),...fill(a+90+p.shift*3,g*p.rimGap*1.3,rim,0.95));return s;`,
  // 11 Crystal domains: Voronoi cells, each filled with parallel lines at its own angle (a polycrystal of gyroid domains).
  crystals: `const s=[out()],B=w.bounds,D=p.domains>0?p.domains:Math.max(7,Math.round(w.n/3)),seeds=[];let tries=0;
while(seeds.length<D&&tries++<2000){const x=B.x0+B.w*w.rand(),y=B.y0+B.h*w.rand();if(w.inside(x,y))seeds.push([x,y,w.rand()*180*p.spread]);}
const near=(x,y)=>{let b=0,bd=1e9;for(let i=0;i<seeds.length;i++){const d=(x-seeds[i][0])**2+(y-seeds[i][1])**2;if(d<bd){bd=d;b=i;}}return b;};
const R=Math.hypot(B.w,B.h);
seeds.forEach((q,id)=>{const a=q[2]*Math.PI/180,dx=Math.cos(a),dy=Math.sin(a);for(let d=-R;d<=R;d+=p.gap){const cx=-dy*d,cy=dx*d;
s.push(...runs([cx-dx*R,cy-dy*R],[cx+dx*R,cy+dy*R],(x,y)=>near(x,y)===id,id/D));}});
return s;`,
  // 12 Glasswing: clear cells: only the veins, a rim, and a stipple thickening to the edge.
  glasswing: `const s=[out(),...w.veins(p.veins>0?p.veins:Math.max(5,Math.round(w.n/4)),{branches:1,bend:0.1}),...w.band(p.rim,1,Math.round(w.n*0.6))],B=w.bounds,want=Math.round(w.n*p.stipple);let n=0,t=0;
while(n<want&&t++<want*25){const x=B.x0+B.w*w.rand(),y=B.y0+B.h*w.rand();if(!w.inside(x,y))continue;const f=tf(x,y)[1];if(w.rand()>Math.pow(f,p.falloff))continue;
s.push(...w.clipStroke([[x,y],[x+0.004,y+0.002]],tf(x,y)[0]));n++;}
return s;`,
  // Effect: Dislocation. Each intervein cell computes alone, so whatever the pattern drew steps along the wing at every vein.
  dislocation: `const off=[];for(let i=0;i<p.cells;i++)off.push((w.symRand()-0.5)*2*p.amount);
const cell=(x,y)=>Math.min(p.cells-1,Math.max(0,Math.floor(((Math.atan2(y,x)-a0)/da)*p.cells)));
const s=[];for(const st of w.prev){if(isOut(st)){s.push(st);continue;}
let cur=null,c0=-1;const q=st.pts,dense=[q[0]];
for(let i=1;i<q.length;i++){const m=Math.min(30,Math.max(1,Math.ceil(Math.hypot(q[i][0]-q[i-1][0],q[i][1]-q[i-1][1])/0.02)));for(let j=1;j<=m;j++)dense.push([q[i-1][0]+(q[i][0]-q[i-1][0])*j/m,q[i-1][1]+(q[i][1]-q[i-1][1])*j/m]);}
for(const [x,y] of dense){const c=cell(x,y),k=1+off[c];if(c!==c0){if(cur&&cur.length>1)s.push(...w.clipStroke(cur,st.u));cur=[];c0=c;}cur.push([x*k,y*k]);}
if(cur&&cur.length>1)s.push(...w.clipStroke(cur,st.u));}
return s;`,
  // Effect: Season (Bicyclus polyphenism). Marks shrink in the dry form and grow in the wet form, about their own centres.
  season: `const se=p.fromIndex?((w.spec.i||0)%p.per)/Math.max(1,p.per-1):p.season,f=p.dry+(p.wet-p.dry)*se;
return w.prev.map(st=>{if(isOut(st))return st;const xs=st.pts.map(q=>q[0]),ys=st.pts.map(q=>q[1]),x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
if(Math.hypot(x1-x0,y1-y0)>p.markMax)return st;const cx=(x0+x1)/2,cy=(y0+y1)/2;return{pts:st.pts.map(([x,y])=>[cx+(x-cx)*f,cy+(y-cy)*f]),u:st.u};});`,
  // Effect: Face (Kallima dead leaf). The underside ignores the veins: one midrib, slanted lateral veins, lichen specks.
  face: `const s=[out()],mid=[],B0=w.bounds;
w.prev.forEach((st,i)=>{if(!isOut(st)&&((i*0.6180339)%1)<p.keep)s.push(st);});
const farPt=ol=>{let t=ol[0],h0=0;for(const q of ol){const h=Math.hypot(q[0],q[1]);if(h>h0){h0=h;t=q;}}return[t,h0];};
let [tip,far]=farPt(o),base=[0,0];
const sib=pt=>((w.all||[]).find(x=>x.part===pt&&x.side===w.side)||{}).outline;
if(p.whole&&sib('fore')&&sib('hind')){const[A,fa]=farPt(sib('fore')),[Z]=farPt(sib('hind'));base=[Z[0]*0.97,Z[1]*0.97];tip=[A[0]*0.97,A[1]*0.97];far=fa;}
const dx=tip[0]-base[0],dy=tip[1]-base[1],ang=Math.atan2(dy,dx),nx=-Math.sin(ang),ny=Math.cos(ang),one=p.whole&&base[0]!==0;
if(!one)base=[tip[0]*0.04,tip[1]*0.04];
const bw=2*p.bow*far*(one?1:w.hind?-1:1),C=one?[(tip[0]+base[0])/2*p.through+nx*bw,(tip[1]+base[1])/2*p.through+ny*bw]:[(tip[0]+base[0])/2+nx*bw,(tip[1]+base[1])/2+ny*bw];
for(let i=0;i<=20;i++){const f=i/20,g=1-f;mid.push([g*g*base[0]+2*g*f*C[0]+f*f*tip[0],g*g*base[1]+2*g*f*C[1]+f*f*tip[1]]);}
const tang=k=>{const a=mid[Math.max(0,k-1)],b=mid[Math.min(20,k+1)];return Math.atan2(b[1]-a[1],b[0]-a[0]);};
const m=(p.veins>0?p.veins:Math.max(5,Math.round(w.n/3)))*(p.whole?2:1);
if(p.midrib)for(const e of[-1,1])s.push(...w.clipStroke(mid.map((q,k)=>{const a=tang(k);return[q[0]-Math.sin(a)*e*p.rib,q[1]+Math.cos(a)*e*p.rib];}),0.5));
for(let i=1;i<m;i++){const f=0.08+0.84*i/m,k=Math.round(f*20),b=mid[k],la=tang(k);
for(const d of[-1,1]){const L=p.reach*(1-0.45*(one?Math.abs(f-0.5)*2:f)),q=[b];let x=b[0],y=b[1];for(let j=0;j<5;j++){const a=la+d*(p.slant-p.curve*j/4);x+=Math.cos(a)*L/5;y+=Math.sin(a)*L/5;q.push([x,y]);}s.push(...w.clipStroke(q,f));}}
for(let c=0;c<p.blotches;c++){const cx=(w.rand()-0.5)*0.7*B0.w+(B0.x0+B0.x1)/2,cy=(w.rand()-0.5)*0.7*B0.h+(B0.y0+B0.y1)/2,r=far*p.blotchSize*(0.6+0.8*w.rand());if(!w.inside(cx,cy))continue;
for(let k=1;k<=3;k++){const rr=r*k/3,ph=w.rand()*6.28,q=[];for(let j=0;j<=28;j++){const a=j/28*6.2832,wob=1+0.22*Math.sin(3*a+ph)+0.12*Math.sin(5*a+2*ph);q.push([cx+Math.cos(a)*rr*wob,cy+Math.sin(a)*rr*wob]);}s.push(...w.clipStroke(q,0.7));}}
let n=0,t=0;const B=w.bounds,want=Math.round(w.n*p.specks);while(n<want&&t++<3000){const x=B.x0+B.w*w.rand(),y=B.y0+B.h*w.rand();if(w.inside(x,y)){s.push(...w.clipStroke([[x,y],[x+0.005,y+0.003]],0.8));n++;}}
return s;`,
};

// "18-26", "5" or "0-8,108-116": the butterfly indices a node touches; empty = all.
export function inRange(only: string, i: number): boolean {
  const t = String(only ?? '').trim();
  if (!t) return true;
  return t.split(',').some((part) => { const [a, b] = part.trim().split('-').map(Number); return Number.isFinite(a) && i >= a && i <= (Number.isFinite(b) ? b : a); });
}

// Run one body over every wing of every selected butterfly. layer: 'add' keeps the wing's strokes and adds the new ones,
// 'replace' swaps them (effects use 'replace' and read w.prev). Returns the JSON and any failure message.
export function applyBody(input: unknown, name: string, props: Record<string, unknown>, layer: 'add' | 'replace', density: number, only: string): { json: string; failed: string[] } {
  const code = PRE + BODIES[name], run = compile(code), failed: string[] = [];
  const list = readList(input).map((f, i) => {
    if (!inRange(only, i)) return f;
    const wings = (f.wings as Wing[] ?? []).map((wg) => {
      const prev = (wg.strokes ?? []) as Stroke[];
      const w = { ...patternInput(f, wg, density), p: props, prev, all: (f.wings as Wing[] ?? []).map((x) => ({ part: x.part, side: x.side, outline: x.outline })) };
      try {
        const v = run(w);
        if (!Array.isArray(v) || !v.length || v.length > 4000) throw new Error(`returned ${Array.isArray(v) ? v.length : typeof v} strokes`);
        const out: Stroke[] = [];
        for (const s of v as { pts?: unknown; u?: unknown }[]) { const pts = finitePts(s?.pts, 400); if (pts) out.push({ pts, u: Math.min(1, Math.max(0, Number(s.u) || 0)) }); }
        if (!out.length) throw new Error('no usable strokes');
        return { ...wg, strokes: layer === 'add' ? [...prev, ...out] : out };
      } catch (e) { failed.push(`butterfly ${i} ${wg.part}: ${String((e as Error).message ?? e)}`); return wg; }
    });
    return { ...f, wings };
  });
  return { json: JSON.stringify(list), failed: failed.slice(0, 12) };
}
