// inflate-scene — the inflating letters of ntl-inflate as a shape, shared by ntl-inflate (CPU raymarch)
// and ntl-inflate-pt (WebGPU path tracer). Moved here verbatim from nodes/ntl-inflate on 16 Nov 2026, since
// a node may not import another node. scene() gives everything the surface needs at one frame.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { abs, asset, canvas, C } from './plotter-kit';

function smooth(e0: number, e1: number, x: number) { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }
interface Letters { mask: Uint8Array; lab: Int32Array; W: number; H: number; s: number; wordH: number; ox: number; oy: number }
export interface Field { sd: Float32Array; hf: Float32Array; W: number; H: number; s: number; rc: number; hMax: number; ox: number; oy: number }
// --- the shape at one frame, shared with ntl-inflate-pt (the path-traced render) --------------------
// Everything the surface needs: the letter field F (signed distance sd, height hf), the stretch sX/sY,
// the frame walls hw/hh, depth, puff radius pr, wrinkles wr, the step scale lip and the depth bound zMax.
export interface SceneProps {
  src: string; threshold: number; res: number; minLetter: number; frame: number; frames: number;
  inflate: number; fill: number; margin: number; stretch: number; swell: number; push: number; spread: number;
  fillEnd: number; vary: number; compete: number; jostle: number; pressure: number; walls: boolean;
  bulge: number; puff: number; crumple: number; zoom: number; seed: number;
  text?: string; font?: string; rim?: number;
}
export async function scene(P: SceneProps, aspect: number) {
  const t = ((((P.frame - 1) % P.frames) + P.frames) % P.frames) / P.frames;
  // the frame box in object units (the word spans x -1..1), and how far the fill stretches it
  const cw = 2 * (1 + P.margin), ch = cw / aspect;
  const L0 = await letters(P.text ? await typeset(P.text, P.font ?? 'titan') : P.src, P.threshold, P.res, cw, ch, P.minLetter);

  // each letter: its own pressure w (-1..1), pop delay and jostle phase; strong letters inflate
  // higher and push into their neighbours' space, weak ones give way
  let nL = 0;
  for (let i = 0; i < L0.lab.length; i++) if (L0.lab[i] >= nL) nL = L0.lab[i] + 1;
  const amps = new Float64Array(nL), grows = new Float64Array(nL);
  let aSum = 0, fSum = 0;
  for (let i = 0; i < nL; i++) {
    const w0 = 2 * hash1(P.seed * 31 + i * 7.3) - 1;
    const delay = P.vary * 0.09 * hash1(P.seed * 17 + i * 3.1);
    const ai = P.inflate >= 0 ? P.inflate : inflation(Math.max(0, t - delay));
    const fi = P.fill >= 0 ? P.fill : filling(Math.max(0, t - delay * 1.4), P.fillEnd);
    const w = P.vary * (w0 + P.jostle * fi * Math.sin(2 * Math.PI * 3 * t + i * 2.4));
    amps[i] = Math.max(0.015, ai) * (1 + 0.4 * w);
    grows[i] = fi * (P.swell + P.compete * w);
    aSum += ai; fSum += fi;
  }
  const a = nL ? aSum / nL : 0;
  const fl = nL ? fSum / nL : 0;
  // fill = stretch (capped, so long names don't turn into stripes) + swell + the camera pushing in
  // until the stretched word fills the frame height; the ends then run off the sides
  // with walls the word may stretch until it meets the top and bottom (plus a little, so it presses)
  // with walls: the word grows evenly until it meets the side walls, then keeps pressurising; held
  // sideways, it gives upward and downward with its area kept (sx * sy = G^2), up to the frame's height
  let sX: number, sY: number;
  if (P.walls) {
    const touch = (1 + P.margin) * 1.03;
    const G = 1 + (touch * P.pressure - 1) * fl;
    sX = Math.min(G, touch);
    sY = Math.min((G * G) / sX, (ch * 1.03) / L0.wordH);
  } else {
    const sMax = Math.max(1, Math.min(P.stretch, (ch * 0.95) / L0.wordH));
    sY = 1 + (sMax - 1) * fl;
    sX = 1 + P.spread * P.margin * 1.02 * fl;
  }
  const zEnd = Math.max(1, Math.min(P.push, (ch * 0.97) / (L0.wordH * Math.max(1, Math.min(P.stretch, (ch * 0.95) / L0.wordH)) + 2 * P.swell)));
  const zoom = P.zoom * (1 + (zEnd - 1) * fl);
  const halfY = ch / 2 / zoom / sY; // the visible frame's half-height in the unstretched letter field
  const F = footprint(L0, grows, amps, cw / 2 / sX, halfY, P.rim ?? 1);
  const hw = cw / 2 / zoom, hh = ch / 2 / zoom; // the frame's walls, in object units

  const rc = F.rc;
  const amt = Math.max(0.015, a);
  const depth = P.bulge * 1.5; // each letter's inflation is baked into the height field
  const pr = P.puff * rc * amt * (1 - 0.5 * fl);
  const wr = P.crumple * (1 - smooth(0, 0.8, a));
  const lip = (0.5 / Math.max(1, sY)) * ((P.rim ?? 1) < 1 ? 0.5 : 1); // the balloon profile is steeper at the seam
  const sq = Math.sqrt(rc);
  const zMax = depth * F.hMax * sq + pr + 0.02;
  return { t, a, fl, sX, sY, zoom, F, hw, hh, cw, ch, rc, depth, pr, wr, lip, sq, zMax };
}

// --- the loop: flat, pop with an overshoot, hold, swell to fill the frame, hold --------------------
function inflation(t: number) {
  if (t < 0.1) return 0;
  const x = Math.min(1, (t - 0.1) / 0.22);
  const breath = t > 0.32 ? 0.025 * Math.sin((t - 0.32) * Math.PI * 6) : 0;
  return 1 - Math.pow(2, -10 * x) * Math.cos(x * 11) + breath;
}
function filling(t: number, end = 0.78) {
  if (t < 0.48) return 0;
  const x = Math.min(1, (t - 0.48) / Math.max(0.05, end - 0.48));
  const e = x < 1 ? 1 - Math.pow(1 - x, 3) : 1;
  return Math.min(1, e * (1 + 0.04 * Math.sin(x * Math.PI)));
}

// --- the sign split into letters, on a grid that covers the whole frame box -----------------------
// Real type instead of a sign (Marcus, 16 Nov: "remove any borders around the logos, use real type …
// short letters, big letters, bold + round shapes"): the word set in a heavy rounded face (OFL, fetched
// once from Google Fonts), white on transparent, so there is no plate and no outline to inflate.
async function typeset(text: string, font: string): Promise<Buffer> {
  const faces: Record<string, [string, string]> = {
    titan: ['ofl/titanone/TitanOne-Regular.ttf', 'Inflate Titan'],
    chango: ['ofl/chango/Chango-Regular.ttf', 'Inflate Chango'],
    modak: ['ofl/modak/Modak-Regular.ttf', 'Inflate Modak'],
    lilita: ['ofl/lilitaone/LilitaOne-Regular.ttf', 'Inflate Lilita'],
    rammetto: ['ofl/rammettoone/RammettoOne-Regular.ttf', 'Inflate Rammetto'],
  };
  const [path, name] = faces[font] ?? faces.titan;
  const file = await asset([`https://github.com/google/fonts/raw/main/${path}`], `fonts/${basename(path)}`);
  if (!file) throw new Error(`ntl-inflate: could not fetch the font ${font}`);
  if (!C.GlobalFonts.has(name)) C.GlobalFonts.registerFromPath(file, name);
  const size = 400, lines = text.split('|');
  const m = canvas(8, 8);
  m.g.font = `${size}px "${name}"`;
  const w = Math.max(...lines.map((l) => m.g.measureText(l).width));
  const lead = size * 0.95;
  const r = canvas(Math.ceil(w + size), Math.ceil(lead * lines.length + size));
  r.g.font = `${size}px "${name}"`;
  r.g.fillStyle = '#fff';
  r.g.textAlign = 'center';
  r.g.textBaseline = 'middle';
  lines.forEach((l, i) => r.g.fillText(l, r.cv.width / 2, size / 2 + lead * (i + 0.5)));
  return r.cv.toBuffer('image/png');
}

async function letters(src: string | Buffer, thr: number, res: number, cw: number, ch: number, minLetter: number): Promise<Letters> {
  const file = typeof src === 'string' ? abs(src) : '';
  let buf: Buffer = typeof src === 'string' ? readFileSync(file) : src;
  if (file.toLowerCase().endsWith('.svg')) {
    // the rebuilds carry a glow filter and a dark plate; keep only the letter fills
    buf = Buffer.from(buf.toString('utf8').replace(/\sfilter="url\([^)]*\)"/g, ''));
  }
  const img = await C.loadImage(buf);
  const RW = 1600, RH = Math.max(8, Math.round((img.height * RW) / img.width));
  const r = canvas(RW, RH);
  r.g.drawImage(img, 0, 0, RW, RH);
  const px = r.g.getImageData(0, 0, RW, RH).data as Uint8ClampedArray;
  const T = thr * 255;
  // PNG masks are colour on transparent: alpha decides; SVG plates are opaque: brightest channel decides
  let hasAlpha = false;
  for (let k = 3; k < px.length; k += 4 * 97) if (px[k] < 250) { hasAlpha = true; break; }
  const ink = (k: number) => (hasAlpha ? px[k + 3] > T : Math.max(px[k], px[k + 1], px[k + 2]) > T);
  let x0 = RW, x1 = -1, y0 = RH, y1 = -1;
  for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
    if (!ink((y * RW + x) * 4)) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) throw new Error(`ntl-inflate: no letters found in ${src} (threshold ${thr})`);
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const s = 2 / res; // units per grid pixel
  const pad = 0.12;
  const W = Math.ceil((cw + 2 * pad) / s), H = Math.ceil((Math.max(ch, (2 * bh) / bw) + 2 * pad) / s);
  const k = res / bw; // grid px per raster px
  const g = canvas(W, H);
  g.g.imageSmoothingQuality = 'high';
  g.g.drawImage(r.cv, x0, y0, bw, bh, W / 2 - (bw * k) / 2, H / 2 - (bh * k) / 2, bw * k, bh * k);
  const gp = g.g.getImageData(0, 0, W, H).data as Uint8ClampedArray;
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const q = i * 4;
    mask[i] = hasAlpha ? (gp[q + 3] > T ? 1 : 0) : (Math.max(gp[q], gp[q + 1], gp[q + 2]) > T ? 1 : 0);
  }
  // letters = connected shapes (8-neighbour)
  const lab = new Int32Array(W * H).fill(-1);
  const stack = new Int32Array(W * H);
  let n = 0;
  for (let i = 0; i < W * H; i++) {
    if (!mask[i] || lab[i] >= 0) continue;
    let sp = 0; stack[sp++] = i; lab[i] = n;
    while (sp) {
      const c = stack[--sp], cx = c % W, cy = (c - cx) / W;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const q = ny * W + nx;
        if (mask[q] && lab[q] < 0) { lab[q] = n; stack[sp++] = q; }
      }
    }
    n++;
  }
  // drop the small print, then measure and centre what is left
  const area = new Int32Array(n);
  for (let i = 0; i < W * H; i++) if (lab[i] >= 0) area[lab[i]]++;
  let big = 0;
  for (let i = 0; i < n; i++) big = Math.max(big, area[i]);
  let ya = H, yb = -1, xa = W, xb = -1;
  for (let i = 0; i < W * H; i++) {
    if (lab[i] < 0) continue;
    if (area[lab[i]] < minLetter * big) { mask[i] = 0; lab[i] = -1; continue; }
    const x = i % W, y = (i - x) / W;
    if (y < ya) ya = y; if (y > yb) yb = y; if (x < xa) xa = x; if (x > xb) xb = x;
  }
  return { mask, lab, W, H, s, wordH: (yb - ya + 1) * s, ox: ((xa + xb + 1) / 2 - W / 2) * s, oy: (H / 2 - (ya + yb + 1) / 2) * s };
}

// --- each letter grown into its own cell, clipped by the frame; then the distance and depth fields ---
// letters compete: a pixel belongs to the letter with the least (distance - that letter's growth), a
// power diagram, so a strong letter claims space from a weak neighbour and a negative growth erodes
function footprint(L: Letters, grows: Float64Array, amps: Float64Array, halfX: number, halfY: number, rim: number): Field {
  const { W, H, s, lab } = L;
  const N = W * H;
  const cx = W / 2 + L.ox / s, cy = H / 2 - L.oy / s, hx = halfX / s, hy = halfY / s;
  const best = new Float64Array(N).fill(1e9);
  const cellLab = new Int32Array(N).fill(-1);
  const m = new Uint8Array(N);
  for (let k = 0; k < grows.length; k++) {
    let any = false;
    for (let i = 0; i < N; i++) { m[i] = lab[i] === k ? 1 : 0; if (m[i]) any = true; }
    if (!any) continue;
    const dOut = edt(m, W, H, 1, false).d;
    const dIn = grows[k] < 0 ? edt(m, W, H, 0, false).d : null;
    const g = grows[k];
    for (let i = 0; i < N; i++) {
      const v = (m[i] ? (dIn ? -(Math.sqrt(dIn[i]) - 0.5) * s : -s) : (Math.sqrt(dOut[i]) - 0.5) * s) - g;
      if (v < best[i]) { best[i] = v; cellLab[i] = k; }
    }
  }
  const F = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const inBox = Math.abs(x + 0.5 - cx) <= hx && Math.abs(y + 0.5 - cy) <= hy;
    F[i] = inBox && best[i] <= 0 ? 1 : 0;
  }
  // a pixel is inside only if its neighbours belong to the same letter: the seam between two cells
  const I = new Uint8Array(N);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (!F[i]) continue;
    const l = cellLab[i];
    if (F[i - 1] && F[i + 1] && F[i - W] && F[i + W] && cellLab[i - 1] === l && cellLab[i + 1] === l && cellLab[i - W] === l && cellLab[i + W] === l) I[i] = 1;
  }
  const dIn = edt(I, W, H, 0, false).d, dOut = edt(I, W, H, 1, false).d;
  const sd = new Float32Array(N);
  for (let i = 0; i < N; i++) sd[i] = I[i] ? -(Math.sqrt(dIn[i]) - 0.5) * s : (Math.sqrt(dOut[i]) - 0.5) * s;
  const ins: number[] = [];
  for (let i = 0; i < N; i += 5) if (I[i]) ins.push(-sd[i]);
  ins.sort((p, q) => p - q);
  const rc = Math.max(4 * s, ins.length ? ins[Math.floor(ins.length * 0.97)] : 4 * s);
  const hf = new Float32Array(N);
  for (let i = 0; i < N; i++) hf[i] = sd[i] < 0 ? Math.sqrt(-sd[i]) : 0;
  const raw = hf.slice();
  const r = Math.max(1, Math.round((0.7 * rc) / s));
  for (let pass = 0; pass < 3; pass++) { boxBlur(hf, W, H, r, true); boxBlur(hf, W, H, r, false); }
  // the balloon profile: the inside blurred, then sqrt(2(m - 1/2)), zero exactly on the seam and rising
  // steeply like a circle, smooth inside (no ridge down the stroke); thin parts stay lower, as in a real one
  let bal: Float32Array | null = null;
  if (rim < 1) {
    bal = new Float32Array(N);
    for (let i = 0; i < N; i++) bal[i] = sd[i] < 0 ? 1 : 0;
    for (let pass = 0; pass < 3; pass++) { boxBlur(bal, W, H, r, true); boxBlur(bal, W, H, r, false); }
    // starts just under the seam's blur value (corners included) and eases in, so the sides stay finite
    const k = 1.15 * Math.sqrt(rc), e = 0.03, n0 = Math.sqrt(e), n1 = Math.sqrt(1 + e) - n0;
    // the dome comes from the blurred mask, the fall to the seam from each letter's own edge distance, so
    // two letters that touch meet in a soft crease instead of two cliffs
    const R = 0.55 * rc;
    for (let i = 0; i < N; i++) {
      if (sd[i] >= 0) { bal[i] = 0; continue; }
      const x = Math.max(0, Math.min(1, (bal[i] - 0.3) / 0.7));
      const dome = (k * (Math.sqrt(x + e) - n0)) / n1;
      const edge = k * Math.sqrt(Math.min(1, -sd[i] / R));
      bal[i] = smin(dome, edge, 0.12 * k);
    }
  }
  let hMax = 0;
  for (let i = 0; i < N; i++) {
    // rim 1: the steep edge meets the blurred dome in a crease (a stitched sign); rim 0: one smooth balloon
    const sign = smin(raw[i] * 1.25, hf[i] * 1.1, 0.25 * Math.sqrt(rc));
    const h = bal ? bal[i] + (sign - bal[i]) * rim : sign;
    hf[i] = sd[i] < 0 ? h * (cellLab[i] >= 0 ? amps[cellLab[i]] : 0) : 0;
    if (hf[i] > hMax) hMax = hf[i];
  }
  return { sd, hf, W, H, s, rc, hMax, ox: L.ox, oy: L.oy };
}

// squared distance to the nearest pixel whose flag equals `target`, with that pixel's index (Felzenszwalb)
function edt(m: Uint8Array, W: number, H: number, target: number, feat: boolean) {
  const INF = 1e20, n = Math.max(W, H), N = W * H;
  const d = new Float64Array(N);
  const nearY = feat ? new Int32Array(N) : null, near = new Int32Array(feat ? N : 0);
  const f = new Float64Array(n), o = new Float64Array(n), arg = new Int32Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = m[y * W + x] === target ? 0 : INF;
    dt1(f, H, o, arg, v, z);
    for (let y = 0; y < H; y++) { d[y * W + x] = o[y]; if (nearY) nearY[y * W + x] = arg[y]; }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) f[x] = d[y * W + x];
    dt1(f, W, o, arg, v, z);
    for (let x = 0; x < W; x++) { d[y * W + x] = o[x]; if (nearY) near[y * W + x] = nearY[y * W + arg[x]] * W + arg[x]; }
  }
  return { d, near };
}
function dt1(f: Float64Array, n: number, d: Float64Array, arg: Int32Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; arg[q] = v[k]; }
}
function boxBlur(a: Float32Array, W: number, H: number, r: number, horiz: boolean) {
  const n = horiz ? W : H, m = horiz ? H : W, st = horiz ? 1 : W, line = new Float32Array(n);
  for (let o = 0; o < m; o++) {
    const b = horiz ? o * W : o;
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += a[b + Math.min(n - 1, Math.max(0, i)) * st];
    for (let i = 0; i < n; i++) {
      line[i] = acc / (2 * r + 1);
      acc += a[b + Math.min(n - 1, i + r + 1) * st] - a[b + Math.max(0, i - r) * st];
    }
    for (let i = 0; i < n; i++) a[b + i * st] = line[i];
  }
}
function hash1(n: number) { const v = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return v - Math.floor(v); }
function smin(a: number, b: number, k: number) {
  const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (b - a)) / k));
  return b + (a - b) * h - k * h * (1 - h);
}
function gridXY(F: Field, x: number, y: number): [number, number] {
  return [(x + F.ox) / F.s + F.W / 2 - 0.5, F.H / 2 - (y + F.oy) / F.s - 0.5];
}
export function sampleH(F: Field, x: number, y: number) {
  const [fx, fy] = gridXY(F, x, y);
  if (fx < 0 || fy < 0 || fx > F.W - 1.001 || fy > F.H - 1.001) return 0;
  const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
  const k = iy * F.W + ix, S = F.hf;
  return (S[k] * (1 - tx) + S[k + 1] * tx) * (1 - ty) + (S[k + F.W] * (1 - tx) + S[k + F.W + 1] * tx) * ty;
}
export function sample(F: Field, x: number, y: number) {
  const [fx, fy] = gridXY(F, x, y);
  const cx = Math.min(F.W - 1.001, Math.max(0, fx)), cy = Math.min(F.H - 1.001, Math.max(0, fy));
  const ix = Math.floor(cx), iy = Math.floor(cy), tx = cx - ix, ty = cy - iy;
  const k = iy * F.W + ix, S = F.sd;
  const v = (S[k] * (1 - tx) + S[k + 1] * tx) * (1 - ty) + (S[k + F.W] * (1 - tx) + S[k + F.W + 1] * tx) * ty;
  return v + Math.hypot(fx - cx, fy - cy) * F.s;
}

