// raking-light — New Conditions Vol 1, motion direction 5 (Raking Light). The book never moves; only
// the light does. One spotlight sits low behind the book and travels across it, so the beam rakes the
// paper at a grazing angle: fibres and cockle throw relief, the silver ink and the cover foil flash
// where the reflection lines up with the camera, and page edges show as ridges.
//
// Three shots, each a small ray-cast scene in millimetres (an orthographic camera at elevation E over
// a table; the book is a box carrying a printed top face and leaf-stacked sides):
//   cover  — the closed book: plotter wordmark and HUMAN FIRST in holo foil, the rock in black.
//   spread — Agency open: the title and the fingerprint plot in 100% silver, black caption.
//   edge   — the fore-edge in macro, 70 leaves in 8 bands; a slit of light picks one band at a time
//            (the page's scroll behaviour).
// `scene: loop` plays cover → spread → edge in one seamless loop. Between shots the light is out and
// the next shot dithers in through an ordered 2-px Bayer pattern (never an alpha fade).
// Lighting is linear, tone-mapped once; colour only where a material makes it (foil thin film, OKLCH).
// The renderer lives in lib (node modules may not hold module state; this keeps the per-shot caches).
import { C, abs, canvas, fbm, hash2, loadImage, oklch, smoothstep, vn } from './plotter-kit';

export type Props = {
  scene: string; width: number; height: number; frame: number; fps: number; loopSeconds: number; time: number; band: number;
  intensity: number; ambient: number; elevation: number; distance: number; beam: number; relief: number; flake: number; exposure: number; seed: number;
};
type V3 = [number, number, number];

const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGam = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const linOk = (L: number, c: number, h: number): V3 => { const s = oklch(L, c, h); return [toLin(s[0]), toLin(s[1]), toLin(s[2])]; };
const norm = (x: number, y: number, z: number): V3 => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
const fract = (x: number) => x - Math.floor(x);

// Materials (linear albedo). Paper is a warm uncoated white; black is offset ink; silver is a metallic
// ink (dark diffuse, broad bright lobe with flakes); foil is the cover's holo foil (narrow lobe, thin film).
const PAPER = linOk(0.94, 0.009, 85);
const PAPER_EDGE = linOk(0.9, 0.01, 85);
const BLACK = linOk(0.2, 0.004, 60);
const SILVER = linOk(0.6, 0.004, 250);
const GROUND = linOk(0.2, 0.005, 60);
const SPEC_SILVER: V3 = linOk(0.97, 0.006, 240);

// The 8 pieces: placeholder page counts from the 5 Nov data give 70 leaves, the brief's "about 70".
const PIECES = [
  { t: 'Human First', pages: 6, ink: 'black' },
  { t: 'Being Human Now', pages: 28, ink: 'black' },
  { t: 'Resonant Spaces', pages: 20, ink: 'silver' },
  { t: 'Agency', pages: 16, ink: 'silver' },
  { t: 'Material Library', pages: 24, ink: 'black' },
  { t: 'Being There', pages: 16, ink: 'none' },
  { t: 'Leave More Gaps', pages: 12, ink: 'none' },
  { t: 'Cloud Observatory', pages: 18, ink: 'silver' },
];
const LEAVES = PIECES.reduce((s, p) => s + p.pages / 2, 0); // 70
const leafBand: number[] = [];
const bandStart: number[] = [];
PIECES.forEach((p, i) => { bandStart.push(leafBand.length); for (let k = 0; k < p.pages / 2; k++) leafBand.push(i); });
bandStart.push(LEAVES);

/* ---------------- paper relief ---------------- */
function paperH(u: number, v: number, s: number) {
  const m = fbm(u * 0.32 + 11 + s, v * 0.32 + 3, 3);
  const w = fbm(u * 0.7 + s, v * 0.7 - s, 2) * 3.2;
  const r = 1 - Math.abs(2 * vn(u * 0.9 + w, v * 0.35 + w * 0.8) - 1);
  const fine = vn(u * 2.2 + 40, v * 2.2);
  return m * 0.55 + r * r * r * 0.55 + fine * 0.14;
}
function paperN(u: number, v: number, s: number, amp: number): V3 {
  const e = 0.14;
  const gx = (paperH(u + e, v, s) - paperH(u - e, v, s)) / (2 * e);
  const gy = (paperH(u, v + e, s) - paperH(u, v - e, s)) / (2 * e);
  return norm(-gx * amp, -gy * amp, 1);
}

/* ---------------- printed faces (texture space, mm) ---------------- */
type Tex = { w: number; h: number; tpm: number; d: Uint8ClampedArray };
const texCache = new Map<string, Tex>();

function fonts() {
  const dir = abs('renders/plotter-social/_assets');
  if (!C.GlobalFonts.has('NC Display')) C.GlobalFonts.registerFromPath(`${dir}/display.otf`, 'NC Display');
  if (!C.GlobalFonts.has('NC Hand')) C.GlobalFonts.registerFromPath(`${dir}/hand.ttf`, 'NC Hand');
}

/** R = black ink, G = silver, B = foil, each 0..255 coverage. */
async function coverTex(tpm: number): Promise<Tex> {
  const key = `cover@${tpm}`;
  if (texCache.has(key)) return texCache.get(key)!;
  fonts();
  const Wmm = 180, Hmm = 250, w = Math.round(Wmm * tpm), h = Math.round(Hmm * tpm);
  const out = new Uint8ClampedArray(w * h * 4);
  // rock: black ink with paper-white veins, like the cover's printed stone
  const rot = (35 * Math.PI) / 180, cx = 98, cy = 150;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / tpm, v = y / tpm;
    const dx = u - cx, dy = v - cy;
    const a = dx * Math.cos(rot) + dy * Math.sin(rot), b = -dx * Math.sin(rot) + dy * Math.cos(rot);
    const r = Math.hypot(a / 52, b / 96) + (fbm(u * 0.05 + 3, v * 0.05, 4) - 0.5) * 0.35;
    if (r > 1) continue;
    // fine white veins in solid black, like the cover's printed stone
    const warp = fbm(u * 0.05, v * 0.05, 3) * 4;
    const ridge = 1 - Math.abs(2 * fbm(u * 0.16 + warp, v * 0.16 - warp, 4) - 1);
    const ridge2 = 1 - Math.abs(2 * vn(u * 0.5 + warp * 2, v * 0.5) - 1);
    const vein = smoothstep(0.94, 0.99, ridge) * 0.9 + smoothstep(0.96, 0.995, ridge2) * 0.45 + fbm(u * 0.3, v * 0.3, 2) * 0.08;
    const k = (y * w + x) * 4;
    out[k] = Math.round((1 - vein) * 255 * smoothstep(1, 0.97, r));
  }
  // foil: wordmark, plotter square marks on the rock, HUMAN FIRST
  const { cv, g } = canvas(w, h);
  const wm = await loadImage('renders/plotter-social/_assets/wordmark.webp');
  const ww = 164 * tpm, wh = (ww * wm.height) / wm.width;
  g.drawImage(wm, 8 * tpm, 20 * tpm, ww, wh);
  const wmd = g.getImageData(0, 0, w, h).data as Uint8ClampedArray;
  for (let i = 0; i < w * h; i++) if (wmd[i * 4 + 3] > 0) {
    const lum = (wmd[i * 4] + wmd[i * 4 + 1] + wmd[i * 4 + 2]) / 3;
    out[i * 4 + 2] = Math.max(out[i * 4 + 2], wmd[i * 4 + 3] * (lum < 250 ? 1 : 0));
  }
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#fff';
  const cell = 2.4;
  for (let row = 0; row < 40; row++) {
    const vy = 85 + row * cell * 1.9;
    let ux = 30;
    while (ux < 170) {
      const on = hash2(row * 7.1 + 3, Math.floor(ux / 6) * 1.3) > 0.62 && fbm(ux * 0.03, vy * 0.03 + 9, 2) > 0.45;
      const run = 2 + Math.floor(hash2(row + 0.3, ux * 0.11) * 7);
      if (on) {
        for (let q = 0; q < run; q++) {
          const px = ux + q * cell;
          const dx = px - cx, dy = vy - cy;
          const a = dx * Math.cos(rot) + dy * Math.sin(rot), b = -dx * Math.sin(rot) + dy * Math.cos(rot);
          if (Math.hypot(a / 50, b / 92) < 1) g.fillRect(px * tpm, vy * tpm, cell * 0.78 * tpm, cell * 0.72 * tpm);
        }
      }
      ux += run * cell + 3 + hash2(row * 1.7, ux) * 10;
    }
  }
  g.font = `${11 * tpm}px "NC Hand"`;
  g.textBaseline = 'alphabetic';
  g.fillText('HUMAN', 96 * tpm, 205 * tpm);
  g.fillText('FIRST', 101 * tpm, 218 * tpm);
  const fd = g.getImageData(0, 0, w, h).data as Uint8ClampedArray;
  for (let i = 0; i < w * h; i++) out[i * 4 + 2] = Math.max(out[i * 4 + 2], fd[i * 4 + 3]);
  // small black type: Volume 01, turned
  g.clearRect(0, 0, w, h);
  g.save(); g.translate(171 * tpm, 238 * tpm); g.rotate(-Math.PI / 2);
  g.font = `${3.6 * tpm}px "NC Display"`; g.fillStyle = '#fff'; g.fillText('Volume 01', 0, 0); g.restore();
  const bd = g.getImageData(0, 0, w, h).data as Uint8ClampedArray;
  for (let i = 0; i < w * h; i++) out[i * 4] = Math.max(out[i * 4], bd[i * 4 + 3]);
  void cv;
  const t = { w, h, tpm, d: out };
  texCache.set(key, t);
  return t;
}

async function spreadTex(tpm: number): Promise<Tex> {
  const key = `spread@${tpm}`;
  if (texCache.has(key)) return texCache.get(key)!;
  fonts();
  const Wmm = 360, Hmm = 250, w = Math.round(Wmm * tpm), h = Math.round(Hmm * tpm);
  const out = new Uint8ClampedArray(w * h * 4);
  const { g } = canvas(w, h);
  // right page: the Agency fingerprint plot in 100% silver
  const fp = await loadImage('renders/raking-light/_assets/plot-agency-fingerprint.jpg');
  const ph = 196, pw = (ph * fp.width) / fp.height, px = 270 - pw / 2, py = 27;
  g.drawImage(fp, px * tpm, py * tpm, pw * tpm, ph * tpm);
  const fd = g.getImageData(0, 0, w, h).data as Uint8ClampedArray;
  for (let i = 0; i < w * h; i++) {
    if (fd[i * 4 + 3] === 0) continue;
    const lum = (fd[i * 4] + fd[i * 4 + 1] + fd[i * 4 + 2]) / 765;
    out[i * 4 + 1] = Math.round(smoothstep(0.62, 0.38, lum) * 255);
  }
  // left page: title in silver, number and kind in black
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
  g.font = `${30 * tpm}px "NC Display"`;
  g.fillText('Agency', 16 * tpm, 64 * tpm);
  const sd = g.getImageData(0, 0, w, h).data as Uint8ClampedArray;
  for (let i = 0; i < w * h; i++) out[i * 4 + 1] = Math.max(out[i * 4 + 1], sd[i * 4 + 3]);
  g.clearRect(0, 0, w, h);
  g.font = `${4.2 * tpm}px "NC Display"`;
  g.fillText('04', 17 * tpm, 24 * tpm);
  g.fillText('Essay', 17 * tpm, 76 * tpm);
  g.fillText('New Conditions', 17 * tpm, 236 * tpm);
  g.fillText('Human First', 132 * tpm, 236 * tpm);
  const bd = g.getImageData(0, 0, w, h).data as Uint8ClampedArray;
  for (let i = 0; i < w * h; i++) out[i * 4] = Math.max(out[i * 4], bd[i * 4 + 3]);
  const t = { w, h, tpm, d: out };
  texCache.set(key, t);
  return t;
}

/** Box-filtered lookup over k×k texels (the texture is built finer than the screen), so a fine plot
 * prints as coverage instead of aliasing into sparkle. */
function texAt(t: Tex, u: number, v: number, k = 4): V3 {
  const x0 = Math.floor(u * t.tpm - k / 2), y0 = Math.floor(v * t.tpm - k / 2);
  let r = 0, g = 0, b = 0, c = 0;
  for (let y = y0; y < y0 + k; y++) for (let x = x0; x < x0 + k; x++) {
    if (x < 0 || y < 0 || x >= t.w || y >= t.h) { c++; continue; }
    const q = (y * t.w + x) * 4;
    r += t.d[q]; g += t.d[q + 1]; b += t.d[q + 2]; c++;
  }
  return [r / c / 255, g / c / 255, b / c / 255];
}

/* ---------------- ray-cast shots ---------------- */
type Shot = { name: 'cover' | 'spread'; E: number; theta: number; view: number; cx: number; cy: number; hw: number; hh: number; T: number };
const SHOTS: Record<'cover' | 'spread', Shot> = {
  cover: { name: 'cover', E: 54, theta: -14, view: 236, cx: 0, cy: 4, hw: 90, hh: 125, T: 7 },
  spread: { name: 'spread', E: 62, theta: -24, view: 330, cx: 14, cy: -12, hw: 180, hh: 125, T: 5 },
};

// G-buffer: what each pixel sees, computed once per shot and size; frames only relight it.
type GB = {
  W: number; H: number;
  pos: Float32Array; nrm: Float32Array; sn: Float32Array; alb: Float32Array;
  ks: Float32Array; sh: Float32Array; foil: Float32Array; hue: Float32Array; kind: Uint8Array;
};
const gbCache = new Map<string, GB>();

function boxHit(o: V3, d: V3, hw: number, hh: number, T: number): { t: number; ax: number; sg: number } | null {
  let tmin = -Infinity, tmax = Infinity, ax = -1, sg = 0;
  const lo = [-hw, -hh, 0], hi = [hw, hh, T];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) { if (o[i] < lo[i] || o[i] > hi[i]) return null; continue; }
    let t1 = (lo[i] - o[i]) / d[i], t2 = (hi[i] - o[i]) / d[i], s = -1;
    if (t1 > t2) { const q = t1; t1 = t2; t2 = q; s = 1; }
    if (t1 > tmin) { tmin = t1; ax = i; sg = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (tmax < 0) return null;
  return { t: tmin, ax, sg };
}

async function buildGB(shot: Shot, W: number, H: number, P: Props): Promise<GB> {
  const key = `${shot.name}@${W}x${H}:${P.relief}:${P.flake}:${P.seed}`;
  if (gbCache.has(key)) return gbCache.get(key)!;
  const n = W * H;
  const gb: GB = {
    W, H, pos: new Float32Array(n * 3), nrm: new Float32Array(n * 3), sn: new Float32Array(n * 3), alb: new Float32Array(n * 3),
    ks: new Float32Array(n), sh: new Float32Array(n), foil: new Float32Array(n), hue: new Float32Array(n), kind: new Uint8Array(n),
  };
  const ppm = W / shot.view;
  const tex = shot.name === 'cover' ? await coverTex(Math.max(3, ppm * 2.5)) : await spreadTex(Math.max(3, ppm * 2.5));
  const E = (shot.E * Math.PI) / 180, th = (shot.theta * Math.PI) / 180;
  const cE = Math.cos(E), sE = Math.sin(E), ct = Math.cos(th), st = Math.sin(th);
  const D: V3 = [0, cE, -sE];
  const dl: V3 = [D[0] * ct + D[1] * st, -D[0] * st + D[1] * ct, D[2]]; // Rz(-θ)
  const rotW = (x: number, y: number, z: number): V3 => [x * ct - y * st, x * st + y * ct, z]; // Rz(θ)
  const s = P.seed * 13.7;
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const i = py * W + px;
    const sx = (px + 0.5 - W / 2) / ppm + shot.cx, su = -(py + 0.5 - H / 2) / ppm + shot.cy;
    const O: V3 = [sx - 2000 * D[0], su * sE - 2000 * D[1], su * cE - 2000 * D[2]];
    const ol: V3 = [O[0] * ct + O[1] * st, -O[0] * st + O[1] * ct, O[2]];
    const hit = boxHit(ol, dl, shot.hw, shot.hh, shot.T);
    let pw: V3, nw: V3, snw: V3, alb: V3 = GROUND, ks = 0.04, sh = 6, foil = 0, hue = 0, kind = 0;
    if (!hit) {
      const t = -O[2] / D[2];
      pw = [O[0] + D[0] * t, O[1] + D[1] * t, 0];
      const gx = pw[0], gy = pw[1];
      const m = fbm(gx * 0.02 + 5, gy * 0.02, 4);
      const nn = paperN(gx * 0.5, gy * 0.5, s + 50, 0.12);
      nw = nn; snw = nn;
      const a = 0.75 + 0.5 * m;
      alb = [GROUND[0] * a, GROUND[1] * a, GROUND[2] * a];
    } else {
      const t = hit.t;
      const pl: V3 = [ol[0] + dl[0] * t, ol[1] + dl[1] * t, ol[2] + dl[2] * t];
      pw = rotW(pl[0], pl[1], pl[2]);
      if (hit.ax === 2) {
        // top face: printed surface. Texture coords from the top-left corner, in mm.
        kind = 1;
        const u = pl[0] + shot.hw, v = shot.hh - pl[1];
        let nl = paperN(u, v, s, P.relief);
        if (shot.name === 'spread') {
          // the gutter: pages dip into the spine and roll at the outer edges
          const ax = Math.abs(pl[0]), sgn = Math.sign(pl[0]) || 1;
          const dz = sgn * (0.42 * Math.exp(-ax / 16) - 0.05 * smoothstep(150, 180, ax));
          nl = norm(nl[0] - dz, nl[1], nl[2]);
        }
        const [kb, ksil, kf] = texAt(tex, u, v);
        const pa = PAPER;
        alb = [pa[0], pa[1], pa[2]];
        let sn = nl;
        ks = 0.03; sh = 8;
        if (kb > 0) {
          const f = kb;
          for (let c = 0; c < 3; c++) alb[c] = alb[c] * (1 - f) + BLACK[c] * f * 0.25;
          nl = norm(nl[0] * (1 - 0.5 * f), nl[1] * (1 - 0.5 * f), nl[2]); sn = nl;
          ks = 0.03 + 0.09 * f; sh = 8 + 24 * f;
        }
        const metal = Math.max(ksil, kf);
        if (metal > 0) {
          // the ink film follows the sheet's cockle: smooth tilts a few mm across, so the flash moves in
          // patches as the lamp travels; a few pigment flakes catch on their own
          const base = norm(nl[0] * 0.5, nl[1] * 0.5, nl[2]);
          const tu = (fbm(u * 0.45 + s, v * 0.45, 3) - 0.5) * 2, tv = (fbm(u * 0.45, v * 0.45 + s + 7, 3) - 0.5) * 2;
          const cu = Math.floor(u * 5), cv = Math.floor(v * 5);
          const flake = hash2(cu + s, cv) > 0.94 ? 1 : 0;
          const fa = hash2(cv + 0.37, cu + s) * Math.PI * 2;
          const amp = P.flake * (kf > ksil ? 1.4 : 1);
          sn = norm(base[0] + tu * amp + flake * Math.cos(fa) * 0.2, base[1] + tv * amp + flake * Math.sin(fa) * 0.2, base[2]);
          for (let c = 0; c < 3; c++) alb[c] = alb[c] * (1 - metal) + SILVER[c] * 0.42 * metal;
          ks = ks * (1 - metal) + metal * (kf > ksil ? 7 : 3) * (1 + flake * 2);
          sh = sh * (1 - metal) + metal * (kf > ksil ? 50 : 70);
          foil = kf > ksil ? kf : 0;
          hue = fract(u * 0.004 + v * 0.0025);
          nl = base;
        }
        nw = rotW(nl[0], nl[1], nl[2]);
        snw = rotW(sn[0], sn[1], sn[2]);
      } else {
        // sides: leaf edges stacked in z (spine side, -x on the closed book, is cover board)
        kind = 2;
        const face: V3 = [0, 0, 0]; face[hit.ax] = hit.sg;
        const along = hit.ax === 0 ? pl[1] : pl[0];
        const spine = shot.name === 'cover' && hit.ax === 0 && hit.sg < 0;
        let nl: V3, a: V3;
        if (spine) {
          nl = norm(face[0], face[1], (paperH(along, pl[2] * 3, s) - 0.5) * 0.2);
          a = PAPER; ks = 0.03; sh = 8;
        } else {
          const z = pl[2] / shot.T * LEAVES, leaf = Math.min(LEAVES - 1, Math.floor(z)), f = z - leaf;
          const k = (f - 0.5) * 1.3 + (hash2(leaf + s, 1.7) - 0.5) * 0.3;
          nl = norm(face[0], face[1], k);
          const crev = 1 - 0.65 * smoothstep(0.2, 0, Math.min(f, 1 - f));
          a = [PAPER_EDGE[0] * crev, PAPER_EDGE[1] * crev, PAPER_EDGE[2] * crev];
          ks = 0.02; sh = 8;
        }
        nw = rotW(nl[0], nl[1], nl[2]); snw = nw; alb = a;
      }
    }
    gb.pos.set(pw, i * 3); gb.nrm.set(nw, i * 3); gb.sn.set(snw, i * 3); gb.alb.set(alb, i * 3);
    gb.ks[i] = ks; gb.sh[i] = sh; gb.foil[i] = foil; gb.hue[i] = hue; gb.kind[i] = kind;
  }
  gbCache.set(key, gb);
  return gb;
}

/** The lamp sits `distance` behind the book at `elevation`, at x = sweep; the beam aims forward and
 * down, so it lands as a long raking pool. Returns linear radiance into `out`. */
function lightShot(shot: Shot, gb: GB, P: Props, sweep: number, on: number, out: Float32Array) {
  const E = (shot.E * Math.PI) / 180;
  const V: V3 = [0, -Math.cos(E), Math.sin(E)];
  const Lp: V3 = [sweep, P.distance, P.elevation];
  const A = norm(0, -P.distance * 1.15, -P.elevation);
  const cosO = Math.cos((P.beam * Math.PI) / 180), cosI = Math.cos((P.beam * 0.35 * Math.PI) / 180);
  const th = (shot.theta * Math.PI) / 180, ct = Math.cos(th), st = Math.sin(th);
  const n = gb.W * gb.H;
  for (let i = 0; i < n; i++) {
    const j = i * 3;
    const px = gb.pos[j], py = gb.pos[j + 1], pz = gb.pos[j + 2];
    const ar = gb.alb[j], ag = gb.alb[j + 1], ab = gb.alb[j + 2];
    let r = ar * P.ambient, g = ag * P.ambient, b = ab * P.ambient;
    if (on > 0) {
      let lx = Lp[0] - px, ly = Lp[1] - py, lz = Lp[2] - pz;
      const dist = Math.hypot(lx, ly, lz); lx /= dist; ly /= dist; lz /= dist;
      const ca = -(lx * A[0] + ly * A[1] + lz * A[2]);
      const spot = smoothstep(cosO, cosI, ca);
      if (spot > 0) {
        let vis = 1;
        if (gb.kind[i] !== 1) {
          // shadow ray toward the lamp against the book box
          const o: V3 = [px + lx * 0.05, py + ly * 0.05, pz + lz * 0.05];
          const ol: V3 = [o[0] * ct + o[1] * st, -o[0] * st + o[1] * ct, o[2]];
          const dl: V3 = [lx * ct + ly * st, -lx * st + ly * ct, lz];
          const h = boxHit(ol, dl, shot.hw, shot.hh, shot.T);
          if (h && h.t > 0.01 && h.t < dist) vis = 0;
        }
        if (vis > 0) {
          const nx = gb.nrm[j], ny = gb.nrm[j + 1], nz = gb.nrm[j + 2];
          const ndl = Math.max(0, (nx * lx + ny * ly + nz * lz + 0.12) / 1.12); // a little wrap: paper scatters
          const I = P.intensity * spot * on;
          r += ar * ndl * I; g += ag * ndl * I; b += ab * ndl * I;
          const hx0 = lx + V[0], hy0 = ly + V[1], hz0 = lz + V[2];
          const hl = Math.hypot(hx0, hy0, hz0);
          const sx = gb.sn[j], sy = gb.sn[j + 1], sz = gb.sn[j + 2];
          const ndh = Math.max(0, (sx * hx0 + sy * hy0 + sz * hz0) / hl);
          const sdl = Math.max(0, sx * lx + sy * ly + sz * lz);
          if (ndh > 0 && sdl > 0) {
            // metals get a broad forward sheen as well as the flake lobe
            const spec = (gb.ks[i] * ndh ** gb.sh[i] + (gb.ks[i] > 0.5 ? 0.09 * gb.ks[i] * ndh ** 5 : 0)) * I * Math.min(1, sdl * 5);
            let cr = 1, cg = 1, cb = 1;
            if (gb.foil[i] > 0) {
              // thin film: hue runs with the half-angle and position, high key
              const hc = linOk(0.86, 0.14, 360 * fract(ndh * 2.6 + gb.hue[i] + lx * 0.6));
              const f = gb.foil[i];
              cr = SPEC_SILVER[0] * (1 - f) + hc[0] * f; cg = SPEC_SILVER[1] * (1 - f) + hc[1] * f; cb = SPEC_SILVER[2] * (1 - f) + hc[2] * f;
            } else if (gb.ks[i] > 0.5) { cr = SPEC_SILVER[0]; cg = SPEC_SILVER[1]; cb = SPEC_SILVER[2]; }
            r += spec * cr; g += spec * cg; b += spec * cb;
          }
        }
      }
    }
    out[j] = r; out[j + 1] = g; out[j + 2] = b;
  }
}

/** The fore-edge in macro, face on: x along the edge, y through the thickness. A horizontal slit of
 * light picks a band of leaves; `yc` is its centre in leaves, `half` its half-height in leaves. */
function edgeShot(W: number, H: number, P: Props, yc: number, half: number, on: number, out: Float32Array) {
  const viewH = 10.2, T = 7, ppm = H / viewH, s = P.seed * 5.1;
  const L = norm(0.18, 0.92, 0.34), V: V3 = [0, 0, 1];
  const hx0 = L[0] + V[0], hy0 = L[1] + V[1], hz0 = L[2] + V[2], hl = Math.hypot(hx0, hy0, hz0);
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const j = (py * W + px) * 3;
    // the edge sits a few degrees off level; leaves pinch and spread along their length (never ruled)
    const sx0 = (px + 0.5 - W / 2) / ppm, sy0 = -(py + 0.5 - H / 2) / ppm;
    const x = sx0 * 0.996 + sy0 * 0.087, yr = -sx0 * 0.087 + sy0 * 0.996 + T / 2;
    const y = yr + (fbm(x * 0.12 + s, yr * 0.5, 3) - 0.5) * 0.5; // y = 0 at the bottom cover
    let a: V3, nx = 0, ny = 0, nz = 1, ks = 0.02, sh = 8, leafPos = -10;
    if (y < -0.35 || y > T + 0.35) {
      const m = fbm(x * 0.4 + 9, y * 0.4, 3);
      a = [GROUND[0] * 0.35 * (0.7 + 0.6 * m), GROUND[1] * 0.35 * (0.7 + 0.6 * m), GROUND[2] * 0.35 * (0.7 + 0.6 * m)];
      out[j] = a[0] * P.ambient; out[j + 1] = a[1] * P.ambient; out[j + 2] = a[2] * P.ambient;
      continue;
    } else if (y < 0 || y > T) {
      // cover board, top and bottom: a smoother, slightly greyer edge
      const f = y < 0 ? (y + 0.35) / 0.35 : (y - T) / 0.35;
      a = [PAPER[0] * 0.9, PAPER[1] * 0.9, PAPER[2] * 0.9];
      const k = (f - 0.5) * 0.9 * (y < 0 ? 1 : 1);
      [nx, ny, nz] = norm((vn(x * 3 + s, y * 9) - 0.5) * 0.3, k, 1);
      leafPos = y < 0 ? -0.5 : LEAVES + 0.5;
    } else {
      const z = (y / T) * LEAVES, leaf = Math.min(LEAVES - 1, Math.floor(z)), f = z - leaf;
      leafPos = leaf + 0.5;
      const band = leafBand[leaf];
      const first = leaf === bandStart[band];
      // each leaf edge: rounded, slightly tilted, wavy along its length, fibrous
      const wav = (fbm(x * 0.35 + leaf * 3.1, leaf * 1.7 + s, 3) - 0.5) * 0.5;
      const k = (f - 0.5) * 1.1 + wav + (hash2(leaf + s, 2.3) - 0.5) * 0.25;
      const fib = 1 - Math.abs(2 * vn(x * 9 + fbm(x * 3, y * 30 + s, 2) * 3, y * 26 + leaf * 7) - 1);
      const fx = (vn(x * 22 + leaf * 13, y * 60) - 0.5) * 0.35 + (fib - 0.5) * 0.5 + (fbm(x * 2.2, leaf * 0.9 + s, 2) - 0.5) * 0.3;
      [nx, ny, nz] = norm(fx, k, 1);
      const gap = first ? 0.3 : 0.14;
      let crev = 1 - 0.8 * smoothstep(gap, 0, Math.min(f, 1 - f));
      // leaves are never trimmed flush: each stands proud by a slowly varying amount, and the one above
      // throws a sliver of shadow onto this one when the light comes from above
      const proud = (q: number) => (fbm(x * 0.28 + q * 5.3, q * 2.1 + s, 3) - 0.3) * 0.09 + (q === bandStart[leafBand[Math.min(LEAVES - 1, q)]] ? -0.03 : 0);
      if (leaf + 1 < LEAVES) {
        const over = proud(leaf + 1) - proud(leaf);
        const fromTop = (1 - f) * (T / LEAVES);
        if (over > 0 && fromTop < over * (L[1] / L[2])) crev *= 0.18;
      }
      a = [PAPER_EDGE[0] * crev, PAPER_EDGE[1] * crev, PAPER_EDGE[2] * crev];
      // full-bleed pages: ink runs onto the leaf edge, in the piece's ink
      const ink = PIECES[band].ink;
      if (ink !== 'none' && hash2(leaf * 1.31 + s, 7.7) < 0.42) {
        const cover = smoothstep(0.48, 0.56, fbm(x * 0.22 + leaf * 2.3, leaf * 0.7, 3)) * smoothstep(0.42, 0.3, Math.abs(f - 0.5));
        if (cover > 0) {
          if (ink === 'black') { for (let c = 0; c < 3; c++) a[c] = a[c] * (1 - cover) + BLACK[c] * 0.25 * cover; ks = 0.02 + 0.08 * cover; sh = 20; }
          else { for (let c = 0; c < 3; c++) a[c] = a[c] * (1 - cover) + SILVER[c] * 0.3 * cover; ks = 0.02 + 6 * cover; sh = 34;
            const ang = vn(x * 6 + leaf, leaf * 0.3) * 6.283, t = vn(x * 6, leaf + 0.5) * P.flake;
            [nx, ny, nz] = norm(nx * 0.5 + Math.cos(ang) * t, ny * 0.5 + Math.sin(ang) * t, 1); }
        }
      }
    }
    // the slit: a soft-edged band of light across the thickness, plus a little spill
    const dy = Math.abs(leafPos - yc);
    const along = Math.exp(-(((x + 0.6) / 4.2) ** 2)); // the slit is a cone too: brightest mid-frame
    const spot = on * (smoothstep(half + 1.6, half - 0.2, dy) * 0.9 * (0.25 + 0.75 * along) + 0.01 * (0.4 + 0.6 * along)); // plus a little spill
    let r = a[0] * P.ambient, g = a[1] * P.ambient, b = a[2] * P.ambient;
    if (spot > 0) {
      const I = P.intensity * spot;
      const ndl = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
      r += a[0] * ndl * I; g += a[1] * ndl * I; b += a[2] * ndl * I;
      const ndh = Math.max(0, (nx * hx0 + ny * hy0 + nz * hz0) / hl);
      const sp = ks * ndh ** sh * I * Math.min(1, ndl * 5);
      r += sp * SPEC_SILVER[0]; g += sp * SPEC_SILVER[1]; b += sp * SPEC_SILVER[2];
    }
    out[j] = r; out[j + 1] = g; out[j + 2] = b;
  }
}

/* ---------------- timeline ---------------- */
const BAYER8 = (() => {
  const m = [[0, 2], [3, 1]];
  let b = m;
  for (let n = 2; n < 8; n *= 2) {
    const nb: number[][] = [];
    for (let y = 0; y < n * 2; y++) { nb.push([]); for (let x = 0; x < n * 2; x++) nb[y].push(4 * b[y % n][x % n] + m[Math.floor(y / n)][Math.floor(x / n)]); }
    b = nb;
  }
  return b.map((r) => r.map((v) => (v + 0.5) / 64));
})();

const ACTS: Array<'cover' | 'spread' | 'edge'> = ['cover', 'spread', 'edge'];
const easeS = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));

/** Light state for a shot at local time u (0..1): beam on-ness and position. */
function shotLight(name: 'cover' | 'spread' | 'edge', u: number, P: Props) {
  const on = smoothstep(0.02, 0.1, u) * smoothstep(0.98, 0.9, u);
  if (name === 'edge') {
    // the slit climbs band by band: dwell on each, move between
    const centres = PIECES.map((_, i) => (bandStart[i] + bandStart[i + 1]) / 2);
    const halves = PIECES.map((_, i) => (bandStart[i + 1] - bandStart[i]) / 2);
    if (P.band > 0) { const k = Math.min(8, P.band) - 1; return { on: 1, yc: centres[k], half: halves[k], sweep: 0 }; }
    const c = [-12, ...centres, LEAVES + 12], hv = [3, ...halves, 3];
    const g = Math.min(8.999, Math.max(0, (u - 0.04) / 0.92 * 9));
    const i = Math.floor(g), e = easeS(smoothstep(0.45, 1, g - i));
    return { on: 1, yc: c[i] + (c[i + 1] - c[i]) * e, half: hv[i] + (hv[i + 1] - hv[i]) * e, sweep: 0 };
  }
  const shot = SHOTS[name];
  const reach = shot.view / 2 + P.beam * 14;
  return { on, yc: 0, half: 0, sweep: -reach + 2 * reach * easeS((u - 0.02) / 0.96), };
}

/** Render one frame of the shot or loop the props ask for; returns the canvas. */
export async function renderFrame(P: Props) {
  const W = Math.max(16, P.width), H = Math.max(16, P.height), n = W * H;
  const frames = Math.max(1, Math.round(P.loopSeconds * P.fps));
  const f = ((Math.round(P.frame) % frames) + frames) % frames;
  const T = P.time >= 0 ? P.time : f / frames;

  const render = async (name: 'cover' | 'spread' | 'edge', u: number) => {
    const out = new Float32Array(n * 3);
    const st = shotLight(name, u, P);
    if (name === 'edge') edgeShot(W, H, P, st.yc, st.half, st.on, out);
    else lightShot(SHOTS[name], await buildGB(SHOTS[name], W, H, P), P, st.sweep, st.on, out);
    return out;
  };

  let img: Float32Array;
  if (P.scene !== 'loop') {
    img = await render(P.scene as 'cover' | 'spread' | 'edge', T);
  } else {
    // three acts; each act's light goes out at its end and the next shot dithers in during the dark
    const k = Math.min(2, Math.floor(T * 3)), u = T * 3 - k;
    img = await render(ACTS[k], u);
    const win = 0.07;
    // q: share of the Bayer cells already showing the later shot; continuous across the cut
    let other = -1, q = 0, late = false;
    if (u > 1 - win) { other = (k + 1) % 3; q = smoothstep(1 - win, 1, u) * 0.5; late = false; }
    else if (u < win) { other = (k + 2) % 3; q = 0.5 + smoothstep(0, win, u) * 0.5; late = true; }
    if (other >= 0 && (late ? q < 1 : q > 0)) {
      const alt = await render(ACTS[other], late ? 1 : 0); // the neighbour with its light out
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const th = BAYER8[(y >> 1) & 7][(x >> 1) & 7];
        const useAlt = late ? th >= q : th < q;
        if (useAlt) { const j = (y * W + x) * 3; img[j] = alt[j]; img[j + 1] = alt[j + 1]; img[j + 2] = alt[j + 2]; }
      }
    }
  }

  const { cv, g } = canvas(W, H);
  const id = g.createImageData(W, H);
  const d = id.data as Uint8ClampedArray;
  for (let i = 0; i < n; i++) {
    const dn = (hash2(i * 0.0137 + 0.5, f * 0.71 + 0.3) - 0.5) / 255;
    for (let c = 0; c < 3; c++) {
      const x = img[i * 3 + c];
      d[i * 4 + c] = Math.round(Math.min(1, Math.max(0, toGam(1 - Math.exp(-x * P.exposure)) + dn)) * 255);
    }
    d[i * 4 + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  return cv;
}
