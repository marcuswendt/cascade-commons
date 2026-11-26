// ntl-type-stretch engine — "Typography: Stretch the city" for the NTL pitch (P371, 16 Nov 2026), after DIA's
// Nike Statement House (NYC, 2017): stacked full-bleed rows; each row is cut into thin horizontal slices and
// each slice is scaled sideways from the row's anchor on its own, a little later than its neighbour (a rolling
// shutter, Marcus 16 Nov), so edges shear into stacked stripes. The stretch rides a sport rhythm (sprint bursts,
// intervals, cadence) and the row surges across while it sprints.
// v3 (Marcus 16 Nov: "bring in all of our Mare Street graphics library, an ever changing pattern of logos and
// graphics moments; more high-fidelity"): every row is a ticker of items from the London graphics library
// (P371 repo graphics/: sign lines cut automatically from each sign, whole signs, strip-lights, objects, tags,
// heraldry, shopfront and street tiles). Each slice swaps to new content at the peak of its own stretch, so the
// change ripples down the row like a wipe; `variety` sets how many contents a row cycles through per loop.
// Fidelity: real alpha and the graphics' own colours, a premultiplied mipmapped atlas, 4x supersampling.
// Plain JS, shared word for word with the artifact ntl-stretch.html (the same file with `export ` stripped).
// Colour: OKLCH palettes passed as OKLab, every blend in OKLab; samples average in linear light.

export const MODES = ['library', 'signs', 'type', 'mix'];
export const RHYTHMS = ['sprint', 'intervals', 'cadence', 'still'];

// faces for the type rows: grotesk, Didone, outline black, italic serif, condensed, outline serif
export const FACES = [
  { f: '700 {S}px "Helvetica Neue", Helvetica, Arial, sans-serif' },
  { f: '400 {S}px Didot, "Bodoni 72", "Times New Roman", serif' },
  { f: '900 {S}px "Arial Black", "Helvetica Neue", sans-serif', outline: true },
  { f: 'italic 400 {S}px Georgia, "Times New Roman", serif' },
  { f: '700 {S}px "Avenir Next Condensed", "Arial Narrow", Impact, sans-serif' },
  { f: '400 {S}px "Times New Roman", Times, serif', outline: true },
];

// ink per row (cycled), tail colour the stretch blends toward (OKLab), background. `own`: the graphics keep their colours
export const PALETTES = [
  { name: 'Mono', bg: [0.0, 0, 0], ink: [[1, 0, 0]], tail: [[1, 0, 0]] },
  { name: 'Volt', bg: [0.14, 0.02, 250], ink: [[0.93, 0.21, 118]], tail: [[0.82, 0.13, 182]] },
  { name: 'Own colours', bg: [0.07, 0, 0], ink: [[0.98, 0, 0]], tail: [[0.98, 0, 0]], own: true },
  { name: 'Tube', bg: [0.11, 0, 0], ink: [[0.63, 0.23, 29], [0.50, 0.19, 262], [0.88, 0.17, 95], [0.64, 0.16, 152], [0.74, 0.16, 350], [0.97, 0, 0]], next: true },
  { name: 'Pitch white', bg: [0.96, 0.006, 95], ink: [[0.17, 0, 0]], tail: [[0.17, 0, 0]] },
  { name: 'Track orange', bg: [0.22, 0.05, 38], ink: [[0.72, 0.2, 42]], tail: [[0.93, 0.12, 88]] },
];

export const DEFAULTS = {
  mode: 'library', rhythm: 'sprint', palette: 2, rows: 8, text: 'LONDON|never still|RUN THE CITY|Mare Street|HACKNEY|on its toes|E8|KEEP MOVING',
  amount: 1, stagger: 0.17, speed: 1, surge: 0.7, stretch: 1, shutter: 0.2, slice: 7, fray: 0.5, flip: 0.25, crop: 1, fade: 0, tailMix: 1,
  grain: 0.2, period: 4, seed: 1, variety: 4, aa: 1,
  // what the library rows draw from, and spacing: gap between pieces (row heights), gap between rows (share of a row)
  include: 'lines,signs,objects,tags,tiles', gap: 0.45, rowGap: 0,
  // Twist, merged in 16 Nov from "Typography: Twist" (Marcus's pick there: Snap + Chrome). twistAt: where in the
  // period the snap starts (after the sprint's release); twistDur: how long a half-turn takes; twistLag: the
  // domino delay from one end of the row to the other; twistAmt/twistFreq: the sine wave; depth in row heights
  twist: 'snap', surface: 'chrome', twistAt: 0.72, twistDur: 0.2, twistLag: 0.15, twistAmt: 0.6, twistFreq: 1, depth: 0.2, gloss: 1,
};
export const TWISTS = ['off', 'snap', 'sine'];
export const SURFACES = ['print', 'chrome'];

// include names to the analysed kinds they switch on
export const INCLUDE = { lines: 'line', signs: 'whole', objects: 'object', tags: 'tag', tiles: 'tile' };

// names held back from the library (may match real shops elsewhere; their strip-light versions are renamed)
export const HOLD = ['marmaris-kebab', 'premier-fried-chicken'];

const TAU = Math.PI * 2;
function oklab([L, C, h]) { const r = (h * Math.PI) / 180; return [L, C * Math.cos(r), C * Math.sin(r)]; }
function rng32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function shuffled(arr, r) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const frac = (x) => x - Math.floor(x);

// a sprint: fast attack, hold, eased release, rest. Every rhythm closes exactly over the period.
function burst(u, a, h, r) {
  if (u < a) { const x = 1 - u / a; return 1 - x * x * x; }
  if (u < h) return 1;
  if (u < r) { const x = (u - h) / (r - h); return 1 - x * x * (3 - 2 * x); }
  return 0;
}
export function envelope(rhythm, u) {
  u = frac(u);
  if (rhythm === 'sprint') return burst(u, 0.08, 0.42, 0.72);
  if (rhythm === 'intervals') return burst(frac(u * 2), 0.1, 0.28, 0.48);
  if (rhythm === 'cadence') return 0.45 + 0.4 * Math.sin(TAU * u * 4);
  return 0.6;
}
// where in the period content swaps: inside the stretch peak, so the swap hides in the stripes
const SWAP = { sprint: 0.25, intervals: 0.1, cadence: 0.0625, still: 0 };

/** Drop the full-canvas dark ground an SVG in the library is drawn on (README: first <rect>, no x/y). */
export function stripGround(svg) { return String(svg).replace(/<rect width="[\d.]+" height="[\d.]+" fill="#0[0-9a-fA-F]{5}"\s*\/>/, ''); }

const IH = 200, PAD = 10, SHELF = IH + 2 * PAD, AW = 4096, AH_MAX = 4096, MAXK = 12;

function rasterise(src, makeCanvas, h) {
  const img = src.img, nw = img.naturalWidth || img.width, nh = img.naturalHeight || img.height;
  const s = Math.min(h / nh, 4096 / nw);
  const cv = makeCanvas(Math.max(1, Math.round(nw * s)), Math.max(1, Math.round(nh * s))), g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  g.drawImage(img, 0, 0, cv.width, cv.height);
  if (src.onBlack) {
    // light drawn on black: alpha is the brightest channel, colour is un-premultiplied from black
    const d = g.getImageData(0, 0, cv.width, cv.height), p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const a = Math.max(p[i], p[i + 1], p[i + 2]);
      if (a > 0) { p[i] = (p[i] * 255) / a; p[i + 1] = (p[i + 1] * 255) / a; p[i + 2] = (p[i + 2] * 255) / a; }
      p[i + 3] = a < 6 ? 0 : a;
    }
    g.putImageData(d, 0, 0);
  }
  return cv;
}

/**
 * Analyse the library once: trim every graphic to its ink, and cut each sign into its lines of lettering.
 * src: [{ name, type: 'sign'|'tile'|'tag'|'object', img, onBlack }]. Returns entries with normalised rects.
 */
export function analyseLibrary(srcs, makeCanvas) {
  const out = [];
  for (const src of srcs) {
    if (!src || !src.img || HOLD.includes(src.name)) continue;
    const cv = rasterise(src, makeCanvas, 300), W = cv.width, H = cv.height;
    const p = cv.getContext('2d').getImageData(0, 0, W, H).data;
    const rowCore = new Uint16Array(H);
    let x0 = W, x1 = -1, y0 = H, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const a = p[(y * W + x) * 4 + 3];
      if (a > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (a > 110) rowCore[y]++;
    }
    if (x1 < 0) continue;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, m = Math.round(bh * 0.015);
    const rect = (a, b, c, d) => [Math.max(0, a) / W, Math.max(0, b) / H, Math.min(W, c) / W, Math.min(H, d) / H];
    const whole = { src, name: src.name, rect: rect(x0 - m, y0 - m, x1 + 1 + m, y1 + 1 + m), kind: src.type === 'sign' ? 'whole' : INCLUDE[src.type + 's'] || 'tile' };
    whole.aspect = ((whole.rect[2] - whole.rect[0]) * W) / ((whole.rect[3] - whole.rect[1]) * H);
    out.push(whole);
    if (src.type !== 'sign') continue;
    // lines of lettering: runs of rows with solid ink, small gaps merged, tiny lines dropped
    const thr = Math.max(2, bw * 0.004), runs = [];
    let s0 = -1;
    for (let y = y0; y <= y1 + 1; y++) {
      const on = y <= y1 && rowCore[y] >= thr;
      if (on && s0 < 0) s0 = y;
      if (!on && s0 >= 0) { runs.push([s0, y]); s0 = -1; }
    }
    const merged = [];
    for (const r of runs) { const l = merged[merged.length - 1]; if (l && r[0] - l[1] < bh * 0.035) l[1] = r[1]; else merged.push(r.slice()); }
    const lines = merged.filter((r) => r[1] - r[0] >= bh * 0.14);
    if (lines.length < 2) { whole.kind = 'line'; continue; }
    for (const [a, b] of lines) {
      let lx0 = W, lx1 = -1;
      for (let y = a; y < b; y++) for (let x = x0; x <= x1; x++) if (p[(y * W + x) * 4 + 3] > 40) { if (x < lx0) lx0 = x; if (x > lx1) lx1 = x; }
      if (lx1 < 0) continue;
      const lm = Math.round((b - a) * 0.08);
      const e = { src, name: src.name, rect: rect(lx0 - lm, a - lm, lx1 + 1 + lm, b + lm), kind: 'line' };
      e.aspect = ((e.rect[2] - e.rect[0]) * W) / ((e.rect[3] - e.rect[1]) * H);
      out.push(e);
    }
  }
  return out;
}

const POOLS = {
  library: { line: 0.5, whole: 0.18, object: 0.12, tag: 0.08, tile: 0.12 },
  signs: { line: 0.75, whole: 0.25 },
};
function poolWeights(P) {
  const on = String(P.include ?? DEFAULTS.include).split(',').map((s) => INCLUDE[s.trim()]).filter(Boolean);
  const pw = {};
  for (const [k, w] of Object.entries(POOLS[P.mode === 'signs' ? 'signs' : 'library'])) if (on.includes(k)) pw[k] = w;
  return pw;
}

/** Pack the atlas for one look and write each row's item sequence per generation. */
export function buildRows(P, entries, makeCanvas) {
  const r = rng32((P.seed | 0) * 9973 + 17);
  const N = Math.max(1, Math.min(16, P.rows | 0));
  const G = Math.max(1, Math.min(8, P.variety | 0));
  const ratio = P.ratio || 16 / 9;
  const cv = makeCanvas(AW, AH_MAX), g = cv.getContext('2d');
  g.clearRect(0, 0, AW, AH_MAX);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  let sx = PAD, sy = 0, usedH = 0;
  function place(w) {
    w = Math.min(w, AW - 2 * PAD);
    if (sx + w + PAD > AW) { sx = PAD; sy += SHELF; }
    if (sy + SHELF > AH_MAX) return null;
    const at = [sx, sy + PAD, w, IH];
    sx += w + 2 * PAD; usedH = Math.max(usedH, sy + SHELF);
    return at;
  }

  // rows first: their kind, weight and motion
  const pw = poolWeights(P);
  const hasLib = entries.some((e) => pw[e.kind] > 0);
  const gap = Math.max(0, P.gap ?? 0.45);
  const rows = [];
  let wsum = 0;
  for (let i = 0; i < N; i++) {
    let kind = P.mode === 'type' ? 'type' : P.mode === 'mix' ? (i % 2 ? 'type' : 'lib') : 'lib';
    if (kind === 'lib' && !hasLib) kind = 'type';
    const weight = 0.55 + r() * 1.1; wsum += weight;
    const dir = r() < P.flip ? -1 : 1;
    rows.push({ kind, weight, dir, k: (1 + Math.floor(r() * 2)) * dir, ms: 1.6 + r() * r() * 9, an: r() * 0.4, ph: r() * 0.06, sd: r() < 0.5 ? 1 : -1, crop: r() * 0.2 });
  }
  let acc = 0;
  for (const row of rows) { row.top = acc / wsum; acc += row.weight; row.bot = acc / wsum; }

  // type words: each word in two faces, white, drawn straight into the atlas
  const words = String(P.text).split('|').map((s) => s.trim()).filter(Boolean);
  const typeItems = [];
  if (rows.some((rw) => rw.kind === 'type')) {
    const faces = shuffled(FACES, r);
    for (let wi = 0; wi < words.length; wi++) for (let fi = 0; fi < 2; fi++) {
      const face = faces[(wi * 2 + fi) % faces.length], word = words[wi];
      g.font = face.f.replace('{S}', '100');
      const m0 = g.measureText(word);
      const hh = (m0.actualBoundingBoxAscent || 72) + (m0.actualBoundingBoxDescent || 0);
      let S = (100 * IH * 0.98) / Math.max(20, hh);
      g.font = face.f.replace('{S}', S.toFixed(1));
      let wd = g.measureText(word).width;
      if (wd > AW - 4 * PAD) { S *= (AW - 4 * PAD) / wd; g.font = face.f.replace('{S}', S.toFixed(1)); wd = g.measureText(word).width; }
      const at = place(Math.ceil(wd + IH * 0.06));
      if (!at) continue;
      const m = g.measureText(word), asc = m.actualBoundingBoxAscent || S * 0.72, desc = m.actualBoundingBoxDescent || 0;
      const y = at[1] + IH / 2 + (asc - desc) / 2;
      g.save(); g.beginPath(); g.rect(at[0] - PAD / 2, at[1] - PAD / 2, at[2] + PAD, IH + PAD); g.clip();
      if (face.outline) { g.strokeStyle = '#fff'; g.lineWidth = Math.max(2, S * 0.014); g.strokeText(word, at[0] + IH * 0.03, y); }
      else { g.fillStyle = '#fff'; g.fillText(word, at[0] + IH * 0.03, y); }
      g.restore();
      typeItems.push({ at, w: at[2] / IH, own: 0, word: wi });
    }
  }

  // the library: draw entries from the pools until the atlas is full; a new seed packs a new set
  const pools = {};
  for (const k of Object.keys(pw)) pools[k] = shuffled(entries.filter((e) => e.kind === k), r);
  const packed = [];
  const cache = new Map();
  let guard = 0;
  while (rows.some((rw) => rw.kind === 'lib') && guard++ < 600) {
    const live = Object.keys(pw).filter((k) => pw[k] > 0 && pools[k].length);
    if (!live.length) break;
    let x = r() * live.reduce((s, k) => s + pw[k], 0), pick = live[0];
    for (const k of live) { x -= pw[k]; if (x <= 0) { pick = k; break; } }
    const e = pools[pick].shift();
    const w = Math.round(Math.min(e.aspect * IH, AW - 2 * PAD));
    const at = place(w);
    if (!at) { if (sy + SHELF > AH_MAX) break; continue; }
    // rasterise the source so the cropped part lands at IH tall, then copy it in
    const rh = e.rect[3] - e.rect[1];
    const key = e.src.name + '|' + (e.src.file || '') + '|' + Math.round(IH / rh);
    let src = cache.get(key);
    if (!src) { src = rasterise(e.src, makeCanvas, Math.min(4096, IH / rh)); cache.set(key, src); }
    g.drawImage(src, e.rect[0] * src.width, e.rect[1] * src.height, (e.rect[2] - e.rect[0]) * src.width, rh * src.height, at[0], at[1], at[2], at[3]);
    packed.push({ at, w: at[2] / IH, own: 1, kind: e.kind, name: e.name });
  }
  cache.clear();

  // sequences: per row and generation, items side by side until the lap is a screen wide or more
  const TW = 1 + 2 * MAXK, data = new Float32Array(TW * 4 * N * G);
  const w0 = Math.floor(r() * 97);
  for (let i = 0; i < N; i++) {
    const row = rows[i];
    const unitsPerScreen = (ratio * (1 - 2 * row.crop * (P.crop ?? 1))) / (row.bot - row.top);
    for (let gi = 0; gi < G; gi++) {
      const rec = (i * G + gi) * TW * 4;
      const seq = [];
      if (row.kind === 'type' && typeItems.length) {
        const nw = Math.max(1, words.length);
        const wi = (i + w0 + gi * 3) % nw;
        const opts = typeItems.filter((t) => t.word === wi);
        seq.push((opts.length ? opts : typeItems)[Math.floor(r() * (opts.length || typeItems.length))]);
      } else if (packed.length) {
        let len = 0, last = '';
        while (seq.length < MAXK && len < unitsPerScreen * 1.1) {
          let it = packed[Math.floor(r() * packed.length)], tries = 0;
          while ((it.name === last || seq.includes(it)) && tries++ < 8) it = packed[Math.floor(r() * packed.length)];
          seq.push(it); last = it.name; len += it.w + gap;
        }
      }
      let x = 0;
      seq.forEach((it, k) => {
        data.set([x, it.w, it.at[0], it.at[1]], rec + (1 + 2 * k) * 4);
        data.set([it.at[2], it.at[3], it.own, 0], rec + (2 + 2 * k) * 4);
        x += it.w + gap + (row.kind === 'type' ? 0.1 : 0);
      });
      data.set([Math.max(x, 0.5), seq.length, 0, 0], rec);
    }
  }
  return { cv, rows, AH: Math.max(SHELF, usedH), data, TW, G, packed: packed.length };
}

const VERT = `#version 300 es
const vec2 P[3]=vec2[3](vec2(-1.,-1.),vec2(3.,-1.),vec2(-1.,3.));
void main(){gl_Position=vec4(P[gl_VertexID],0.,1.);}`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes,uAtlas;uniform sampler2D uTex;uniform highp sampler2D uData;uniform int uN,uG,uAA;
uniform float uTop[17];uniform vec4 uA[16];uniform vec4 uB[16];uniform vec3 uInk[16];uniform vec3 uTail[16];uniform vec4 uC[16];
uniform vec3 uBg;uniform float uFray,uFade,uGrain,uSeed,uOwn,uTailMix,uT,uCyc,uSwap;
uniform float uU,uShutter,uAmount,uSliceH,uRowGap;uniform int uRhythm;
uniform int uTwist,uSurf;uniform float uTwAt,uTwDur,uTwLag,uTwAmt,uTwFreq,uDepth,uGloss;
out vec4 o;
const float PI=3.14159265,TAU=6.2831853;
float ease(float x){x=clamp(x,0.,1.);return x*x*x*(x*(x*6.-15.)+10.);}
// one atlas sample of the item at content height vc (0 top, 1 bottom)
vec4 samp(vec2 base,vec2 size,float vc,float By,float lod){float vv=mix(By,1.-By,vc);return textureLod(uTex,vec2(base.x,base.y+clamp(vv*size.y,.5,size.y-.5))/uAtlas,lod);}
float hgt(vec2 p,float lod){return textureLod(uTex,p/uAtlas,lod).a;}
vec3 lab2lin(vec3 c){float l=c.x+.3963377774*c.y+.2158037573*c.z,m=c.x-.1055613458*c.y-.0638541728*c.z,s=c.x-.0894841775*c.y-1.291485548*c.z;l=l*l*l;m=m*m*m;s=s*s*s;
 return vec3(4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s);}
vec3 lin2lab(vec3 c){float l=.4122214708*c.r+.5363325363*c.g+.0514459929*c.b,m=.2119034982*c.r+.6806995451*c.g+.1073969566*c.b,s=.0883024619*c.r+.2817188376*c.g+.6299787005*c.b;
 l=pow(max(l,0.),1./3.);m=pow(max(m,0.),1./3.);s=pow(max(s,0.),1./3.);
 return vec3(.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s);}
vec3 s2l(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
vec3 l2s(vec3 c){c=clamp(c,0.,1.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
float hash(vec2 p){p=fract(p*vec2(443.897,441.423));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x);}
float burst(float u,float a,float h,float r){if(u<a){float x=1.-u/a;return 1.-x*x*x;}if(u<h)return 1.;if(u<r){float x=(u-h)/(r-h);return 1.-x*x*(3.-2.*x);}return 0.;}
float env(float u){u=fract(u);if(uRhythm==0)return burst(u,.08,.42,.72);if(uRhythm==1)return burst(fract(u*2.),.1,.28,.48);if(uRhythm==2)return .45+.4*sin(6.2831853*u*4.);return .6;}
vec3 shade(vec2 fc){
 float px=fc.x,yF=1.-fc.y/uRes.y;
 int ri=-1;
 for(int i=0;i<16;i++){if(i>=uN)break;if(yF>=uTop[i]&&yF<uTop[i+1]){ri=i;break;}}
 if(ri<0)return lab2lin(uBg);
 vec4 A=uA[ri],B=uB[ri],Cr=uC[ri];
 // the row gap: background split above and below the row's band
 float span=(uTop[ri+1]-uTop[ri])*(1.-uRowGap);
 float v=(yF-uTop[ri]-(uTop[ri+1]-uTop[ri])*uRowGap*.5)/max(1e-5,span);
 if(v<0.||v>=1.)return lab2lin(uBg);
 float vv=mix(B.y,1.-B.y,v);
 // DIA's stretch: thin slices, each scaled sideways from the row's anchor on its own, its sprint a little
 // later than the slice above (a rolling shutter), so edges shear into stripes
 float ns=max(1.,floor(span*uRes.y/uSliceH));
 float j=floor(v*ns),jn=(j+.5)/ns;
 if(Cr.z<0.)jn=1.-jn;
 float h=hash(vec2(j*1.7+3.,float(ri)*13.1+uSeed));
 float lag=Cr.x+uShutter*jn+uFray*.008*h;
 float e=env(uU-lag);
 float sc=1.+(B.x-1.)*pow(e,1.6)*uAmount;
 sc*=1.+uFray*.08*(h-.5)*e;
 // each slice swaps to the row's next content at the peak of its own stretch: the change wipes down the row
 int gi=int(mod(floor(uCyc-lag-uSwap),float(uG)));
 // Twist (merged from the Typography: Twist direction): the row is a solid strip turning about its long axis.
 // Snap: one half-turn a period, sweeping along the row like dominoes; each half-turn shows the row's next
 // content on the face now in front (a rotating billboard). Sine: a twist wave travelling along the row.
 float th=0.;
 if(uTwist>0){
  float sx=Cr.w<0.?1.-px/uRes.x:px/uRes.x;
  if(uTwist==1){float c0=uCyc-uTwAt-Cr.x-uTwLag*sx;th=PI*(floor(c0)+ease(fract(c0)/max(.02,uTwDur)));gi=int(mod(floor(th/PI+.5),float(uG)));}
  else th=uTwAmt*.5*PI*sin(TAU*(uTwFreq*sx-uU-Cr.x));
 }
 int rec=ri*uG+gi;
 vec4 hd=texelFetch(uData,ivec2(0,rec),0);
 float L=max(hd.x,A.w);int n=int(hd.y);
 float an=A.z*uRes.x;
 float xs=an+(px-an)/max(sc,.05);
 float tf=clamp((sc-1.)/max(.001,B.x-1.),0.,1.);
 float ax=mod(xs/B.z+A.x*L,L);
 vec4 it=vec4(-1.);vec4 at=vec4(0.);
 for(int k=0;k<12;k++){if(k>=n)break;vec4 q=texelFetch(uData,ivec2(1+2*k,rec),0);if(ax>=q.x&&ax<q.x+q.y){it=q;at=texelFetch(uData,ivec2(2+2*k,rec),0);break;}}
 if(it.x<0.)return lab2lin(uBg);
 float fx=(ax-it.x)/it.y;
 vec2 base=vec2(it.z+clamp(fx*at.x,.5,at.x-.5),it.w);
 if(uTwist==0&&uSurf==0){
  vec4 tx=samp(base,at.xy,v,B.y,Cr.y);
  float a=tx.a;
  if(a<.002)return lab2lin(uBg);
  vec3 lab0=lin2lab(s2l(tx.rgb/a));
  vec3 c;
  if(uOwn>.5&&at.z>.5){c=lab0;}
  else{a*=mix(.3,1.,smoothstep(.12,.75,lab0.x));c=mix(uInk[ri],uTail[ri],tf*uTailMix);}
  a*=1.-uFade*tf;
  return lab2lin(mix(uBg,c,a));
 }
 // the strip as a solid of depth uDepth (row heights), seen straight on: march the ray through it from the
 // front face to the back; the first ink it meets is a face (front or back) or a side wall of the lettering
 float ca=cos(th),sn=sin(th),sg=ca>=0.?1.:-1.,c=sg*max(abs(ca),1e-3);
 float y=v-.5,hz=uDepth*.5;
 float af=(y+sg*hz*sn)/c,ab=(y-sg*hz*sn)/c,da=ab-af;
 float t0=0.,t1=1.;
 if(abs(da)<1e-6){if(abs(af)>.5)return lab2lin(uBg);}
 else{float ta=(-.5-af)/da,tb=(.5-af)/da;t0=max(t0,min(ta,tb));t1=min(t1,max(ta,tb));}
 if(t1<t0)return lab2lin(uBg);
 int nst=int(clamp(ceil(abs(da)*(t1-t0)*span*uRes.y/1.5)+1.,1.,40.));
 bool edge=t0>1e-4;
 vec4 tx=vec4(0.);float aH=0.,aP=af+da*t0;int hk=-1;
 for(int k=0;k<40;k++){
  if(k>=nst)break;
  float a=af+da*(nst>1?mix(t0,t1,float(k)/float(nst-1)):t0);
  // the face toward the camera reads upright: the back shows the content turned the right way up
  vec4 s=samp(base,at.xy,sg>0.?a+.5:.5-a,B.y,Cr.y);
  if(s.a>((k==0&&!edge)?.004:.5)){tx=s;aH=a;hk=k;break;}
  aP=a;
 }
 if(hk<0)return lab2lin(uBg);
 bool face=hk==0&&!edge;
 float al=face?tx.a:1.;
 vec3 lab0=lin2lab(s2l(tx.rgb/max(tx.a,1e-4)));
 vec3 cl;
 if(uOwn>.5&&at.z>.5){cl=lab0;}
 else{al*=mix(.3,1.,smoothstep(.12,.75,lab0.x));cl=mix(uInk[ri],uTail[ri],tf*uTailMix);}
 al*=1.-uFade*tf;
 vec3 ta=vec3(0.,ca,sn),tb=vec3(0.,-sn,ca);
 // world: x right, y down, camera on +z
 vec3 nrm=face?tb*sg:ta*(hk==0?sign(aH):sign(aP-aH));
 vec3 baseL=max(lab2lin(cl),0.),col;
 if(uSurf==1){
  // liquid chrome after Twist: blurred ink as a height field gives every letter a rounded bevel
  if(face){
   float lod=Cr.y+2.2,e=pow(2.,lod);
   vec2 p=vec2(base.x,base.y+clamp(mix(B.y,1.-B.y,sg>0.?aH+.5:.5-aH)*at.y,.5,at.y-.5));
   float dx=hgt(p+vec2(e,0.),lod)-hgt(p-vec2(e,0.),lod),dv=hgt(p+vec2(0.,e),lod)-hgt(p-vec2(0.,e),lod);
   nrm=normalize(nrm-1.6*(dx*vec3(1.,0.,0.)+dv*sg*ta));
  }
  vec3 r=reflect(vec3(0.,0.,-1.),nrm);
  float up=-r.y;
  float lit=smoothstep(-.15,.25,up+.18*sin(r.x*4.+3.*up));
  vec3 tint=mix(baseL,vec3(1.),.3);
  col=tint*mix(.03,1.5,lit)*mix(.2,1.,uGloss);
  col+=uGloss*(1.3*smoothstep(.55,.85,up)*smoothstep(.9,.3,abs(r.x))+.5*tint*smoothstep(.6,.85,abs(r.x))*smoothstep(.7,.2,abs(r.y)));
 }else{
  // print: the graphic's own colours, walls and turned faces shaded by a light from above
  vec3 Lf=normalize(vec3(-.2,-.35,1.));
  col=baseL*(.18+.82*min(1.1,max(dot(nrm,Lf),0.)/Lf.z));
 }
 return mix(lab2lin(uBg),col,clamp(al,0.,1.));
}
void main(){
 vec3 acc=vec3(0.);
 if(uAA>0){
  acc+=shade(gl_FragCoord.xy+vec2(.125,.375));acc+=shade(gl_FragCoord.xy+vec2(-.375,.125));
  acc+=shade(gl_FragCoord.xy+vec2(.375,-.125));acc+=shade(gl_FragCoord.xy+vec2(-.125,-.375));acc*=.25;
 }else acc=shade(gl_FragCoord.xy);
 vec3 col=l2s(acc);
 col+=(hash(gl_FragCoord.xy+uSeed+floor(uT*25.)*7.13)-.5)*uGrain*.06;
 o=vec4(col,1.);
}`;

export function createStretchEngine(canvas, opts = {}) {
  const gl = canvas.getContext && canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, premultipliedAlpha: false });
  if (!gl) return null;
  const makeCanvas = opts.makeCanvas || ((w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; });
  function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  const U = (n) => gl.getUniformLocation(prog, n);
  const vao = gl.createVertexArray();
  const tex = gl.createTexture(), dtex = gl.createTexture();
  let entries = [], key = '', built = null;

  /** srcs: [{ name, type, img, onBlack, file }] from the London graphics library */
  function setLibrary(srcs) { entries = analyseLibrary(srcs, makeCanvas); key = ''; return entries.length; }

  function render(props, t) {
    const P = { ...DEFAULTS, ...props };
    const W = P.W || canvas.width, H = P.H || canvas.height;
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    const ratio = W / H;
    const k = [P.mode, P.rows, P.text, P.seed, P.flip, P.variety, P.crop, P.include, P.gap, ratio.toFixed(2), entries.length].join('§');
    const rg = Math.min(0.9, Math.max(0, P.rowGap || 0));
    if (k !== key) {
      built = buildRows({ ...P, ratio }, entries, makeCanvas); key = k;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      const crop = makeCanvas(AW, built.AH);
      crop.getContext('2d').drawImage(built.cv, 0, 0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, crop);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, dtex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, built.TW, built.rows.length * built.G, 0, gl.RGBA, gl.FLOAT, built.data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    }
    const rows = built.rows, N = rows.length, G = built.G;
    const pal = PALETTES[((P.palette | 0) % PALETTES.length + PALETTES.length) % PALETTES.length];
    const per = Math.max(0.1, P.period);
    const u = frac(t / per);
    const top = new Float32Array(17), A = new Float32Array(64), B = new Float32Array(64), ink = new Float32Array(48), tail = new Float32Array(48), Cv = new Float32Array(64);
    for (let i = 0; i < N; i++) {
      const row = rows[i];
      top[i] = row.top; top[i + 1] = row.bot;
      const ph = frac(i * P.stagger + row.ph);
      const an = row.dir < 0 ? 1 - row.an : row.an;
      // the row surges while it sprints: scroll position warped by the integral of the envelope
      let E = 0, Et = 0; const steps = 48;
      for (let s = 0; s < steps; s++) { const x = (s + 0.5) / steps, ev = envelope(P.rhythm, x - ph); Et += ev; if (x < u) E += ev; }
      const warp = Et > 0 ? (1 - P.surge) * u + P.surge * (E / Et) : u;
      const kk = Math.round(row.k * P.speed);
      const rowPx = (row.bot - row.top) * H * (1 - rg);
      const cropF = 1 - 2 * row.crop * P.crop;
      const unitPx = rowPx / cropF;
      // a lap is at least half a screen wide, so a short word doesn't tile into wallpaper
      const minLap = (0.55 * W) / unitPx;
      A.set([frac(kk * warp), 0, an, minLap], i * 4);
      B.set([1 + (row.ms - 1) * P.stretch, row.crop * P.crop, unitPx, row.kind === 'type' ? 0 : 1], i * 4);
      // mip level from vertical minification of the atlas
      Cv.set([ph, Math.max(0, Math.log2((IH * cropF) / Math.max(1, rowPx))), row.sd, row.dir], i * 4);
      const ci = pal.ink[i % pal.ink.length];
      const ti = pal.next ? pal.ink[(i + 1) % pal.ink.length] : pal.tail[i % pal.tail.length];
      ink.set(oklab(ci), i * 3); tail.set(oklab(ti), i * 3);
    }
    gl.viewport(0, 0, W, H);
    gl.useProgram(prog); gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(U('uTex'), 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, dtex); gl.uniform1i(U('uData'), 1);
    gl.uniform2f(U('uRes'), W, H); gl.uniform2f(U('uAtlas'), AW, built.AH);
    gl.uniform1i(U('uN'), N); gl.uniform1i(U('uG'), G); gl.uniform1i(U('uAA'), P.aa ? 1 : 0);
    gl.uniform1fv(U('uTop'), top);
    gl.uniform4fv(U('uA'), A); gl.uniform4fv(U('uB'), B); gl.uniform4fv(U('uC'), Cv);
    gl.uniform1f(U('uU'), u); gl.uniform1f(U('uCyc'), t / per); gl.uniform1f(U('uSwap'), SWAP[P.rhythm] ?? 0.25);
    gl.uniform1f(U('uShutter'), P.shutter); gl.uniform1f(U('uAmount'), P.amount); gl.uniform1f(U('uRowGap'), rg);
    gl.uniform1f(U('uSliceH'), Math.max(1, (P.slice * H) / 1080)); gl.uniform1i(U('uRhythm'), Math.max(0, RHYTHMS.indexOf(P.rhythm)));
    gl.uniform3fv(U('uInk'), ink); gl.uniform3fv(U('uTail'), tail);
    gl.uniform3fv(U('uBg'), oklab(pal.bg));
    gl.uniform1f(U('uFray'), P.fray); gl.uniform1f(U('uFade'), P.fade);
    gl.uniform1f(U('uGrain'), P.grain); gl.uniform1f(U('uSeed'), P.seed); gl.uniform1f(U('uOwn'), pal.own ? 1 : 0);
    gl.uniform1f(U('uTailMix'), P.tailMix); gl.uniform1f(U('uT'), t);
    gl.uniform1i(U('uTwist'), Math.max(0, TWISTS.indexOf(P.twist))); gl.uniform1i(U('uSurf'), Math.max(0, SURFACES.indexOf(P.surface)));
    gl.uniform1f(U('uTwAt'), P.twistAt); gl.uniform1f(U('uTwDur'), P.twistDur); gl.uniform1f(U('uTwLag'), P.twistLag);
    gl.uniform1f(U('uTwAmt'), P.twistAmt); gl.uniform1f(U('uTwFreq'), P.twistFreq); gl.uniform1f(U('uDepth'), P.depth); gl.uniform1f(U('uGloss'), P.gloss);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
  }
  /** loop length in seconds: every row has cycled through all its contents */
  function loopLength(props) { const P = { ...DEFAULTS, ...props }; return Math.max(0.1, P.period) * Math.max(1, Math.min(8, P.variety | 0)); }
  return { render, setLibrary, loopLength, stats: () => ({ entries: entries.length, packed: built ? built.packed : 0, atlasH: built ? built.AH : 0 }) };
}
