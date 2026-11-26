// nc-spread — the press separations (silver, black) of one New Conditions Vol 1 spread, as tint
// arrays. Shared by nodes/nc-makeready-year (copied from nodes/nc-makeready, which keeps its own copy
// so the 6 Nov preview still reproduces).
import { existsSync } from 'node:fs';
import { C, abs, canvas, clamp01, hash1, savePng } from './plotter-kit';
import { MR_SEP_VERSION as SEP_VERSION, MR_WORK as WORK, sepCache, type Piece, type Seps } from './nc-makeready';

// constants for nodes/nc-makeready-year (nodes may not hold module-level values)
export const YEAR_VERSION = 4;
export const SCANS = ['plot-being-human-now-drawing.jpg', 'plot-resonant-spaces-sound-waves.jpg', 'plot-agency-fingerprint.jpg', 'plot-material-library-pattern.jpg'];
// placeholder topic words until data/nc-topics.json lands (inferred, not from the dataset)
export const PLACEHOLDER_WORDS = ['Claude Code', 'agents', 'taste', 'attention', 'presence', 'craft', 'listening', 'rooms', 'light', 'sound', 'material', 'weather', 'care', 'gaps', 'agency', 'slow', 'touch', 'trust', 'tools', 'Human First', 'judgement', 'play', 'memory', 'hands'];
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export async function buildSpreadSeps(pc: Piece, Sw: number, Sh: number, scanDir: string): Promise<Seps> {
  const key = `${pc.n}-${Sw}x${Sh}-v${SEP_VERSION}`;
  const hit = sepCache.get(key);
  if (hit) return hit;
  const file = abs(`${WORK}/sep-${key}.png`);
  if (existsSync(file)) {
    const im = await C.loadImage(file);
    const { g } = canvas(Sw, Sh); g.drawImage(im, 0, 0);
    const px = g.getImageData(0, 0, Sw, Sh).data as Uint8ClampedArray;
    const S = new Float32Array(Sw * Sh), K = new Float32Array(Sw * Sh);
    for (let i = 0; i < Sw * Sh; i++) { S[i] = px[i * 4] / 255; K[i] = px[i * 4 + 1] / 255; }
    const r = { S, K }; sepCache.set(key, r); return r;
  }
  const s = Sw / 454;
  const FONT = C.GlobalFonts.has('NCD') ? 'NCD' : 'Helvetica';
  const S = canvas(Sw, Sh), K = canvas(Sw, Sh);
  for (const g of [S.g, K.g]) { g.fillStyle = '#000'; g.fillRect(0, 0, Sw, Sh); g.globalCompositeOperation = 'lighten'; }
  const gray = (t: number) => { const v = Math.round(clamp01(t) * 255); return `rgb(${v},${v},${v})`; };
  const plate = (p: 'S' | 'K') => (p === 'S' ? S.g : K.g);
  const other = (p: 'S' | 'K') => (p === 'S' ? 'K' : 'S');

  const sx0 = 0.06 * Sw, spW = 0.88 * Sw, spH = (spW * 25) / 36, sy0 = 0.075 * Sh, sy1 = sy0 + spH;
  const Lp = { x: sx0, y: sy0, w: spW / 2, h: spH }, Rp = { x: sx0 + spW / 2, y: sy0, w: spW / 2, h: spH };
  const m = Lp.w * 0.08;

  if (pc.gS > 0) { S.g.fillStyle = gray(pc.gS); S.g.fillRect(Lp.x, Lp.y, Lp.w, Lp.h * 0.62); }
  const tSize = Math.round(Lp.w * (pc.title.some((t) => t.length > 8) ? 0.13 : 0.16));
  const tt = canvas(Sw, Sh);
  tt.g.fillStyle = '#fff'; tt.g.font = `500 ${tSize}px ${FONT}`; tt.g.textBaseline = 'alphabetic';
  pc.title.forEach((line, li) => tt.g.fillText(line, Lp.x + m, Lp.y + Lp.h * 0.2 + tSize * (0.8 + li * 0.92)));
  const stripes = canvas(Sw, Sh);
  stripes.g.fillStyle = '#fff';
  const hp = Math.max(3, Math.round(3 * s));
  for (let y = 0; y < Sh; y += hp) stripes.g.fillRect(0, y, Sw, hp - 1);
  tt.g.globalCompositeOperation = 'destination-in';
  tt.g.drawImage(stripes.cv, 0, 0);
  K.g.drawImage(tt.cv, 0, 0);
  K.g.fillStyle = '#fff';
  const small = Math.max(6, Math.round(6.5 * s));
  K.g.font = `500 ${small}px ${FONT}`;
  K.g.fillText(pc.n, Lp.x + m, Lp.y + m + small);
  K.g.textAlign = 'right'; K.g.fillText(pc.kind, Lp.x + Lp.w - m, Lp.y + m + small); K.g.textAlign = 'left';
  const words = pc.line.split(' ');
  let ln = '', ly = Lp.y + Lp.h * 0.2 + tSize * (0.8 + pc.title.length * 0.92) + small * 1.6;
  for (const w of words) {
    const tryLn = ln ? `${ln} ${w}` : w;
    if (K.g.measureText(tryLn).width > Lp.w - 2 * m) { K.g.fillText(ln, Lp.x + m, ly); ly += small * 1.3; ln = w; } else ln = tryLn;
  }
  if (ln) K.g.fillText(ln, Lp.x + m, ly);
  K.g.fillRect(Lp.x + m, Lp.y + Lp.h - m, Lp.w * 0.25, Math.max(1, Math.round(s)));

  if (pc.under > 0) { const g = plate(other(pc.artPlate)); g.fillStyle = gray(pc.under); g.fillRect(Rp.x, Rp.y, Rp.w, Rp.h); }
  const ag = plate(pc.artPlate);
  ag.save(); ag.beginPath(); ag.rect(Rp.x, Rp.y, Rp.w, Rp.h); ag.clip();
  ag.strokeStyle = '#fff'; ag.fillStyle = '#fff'; ag.lineCap = 'butt';
  const cx = Rp.x + Rp.w / 2, cy = Rp.y + Rp.h / 2;
  if (pc.art === 'scan' && pc.scan && existsSync(`${scanDir}/${pc.scan}`)) {
    const im = await C.loadImage(`${scanDir}/${pc.scan}`);
    const tw = Math.round(Rp.w), th2 = Math.round(Rp.h);
    const tc = canvas(tw, th2);
    const sc = Math.max(tw / im.width, th2 / im.height) * (pc.n === '04' ? 0.92 : 1.0);
    tc.g.fillStyle = '#fff'; tc.g.fillRect(0, 0, tw, th2);
    tc.g.drawImage(im, (tw - im.width * sc) / 2, (th2 - im.height * sc) / 2, im.width * sc, im.height * sc);
    const id = tc.g.getImageData(0, 0, tw, th2); const p = id.data as Uint8ClampedArray;
    for (let i = 0; i < tw * th2; i++) {
      const lum = 0.3 * p[i * 4] + 0.59 * p[i * 4 + 1] + 0.11 * p[i * 4 + 2];
      const on = lum < 150;
      p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = on ? 255 : 0; p[i * 4 + 3] = on ? 255 : 0;
    }
    tc.g.putImageData(id, 0, 0);
    ag.drawImage(tc.cv, Rp.x, Rp.y);
  } else if (pc.art === 'rings') {
    ag.lineWidth = 2.2 * s;
    for (let r = 4 * s; r < Rp.h; r += 6 * s) {
      ag.beginPath();
      for (let a = 0; a <= 64; a++) {
        const t = (a / 64) * Math.PI * 2, w = 1 + 0.06 * Math.sin(t * 3 + r * 0.05) + 0.04 * Math.sin(t * 5 - r * 0.03);
        const px = cx + Math.cos(t) * r * w * 0.82, py = cy + Math.sin(t) * r * w;
        if (a === 0) ag.moveTo(px, py); else ag.lineTo(px, py);
      }
      ag.stroke();
    }
  } else if (pc.art === 'rays') {
    const hy = Rp.y + Rp.h * 0.5;
    S.g.fillStyle = gray(1); S.g.fillRect(Rp.x, hy, Rp.w, Rp.h * 0.5);
    ag.lineWidth = 2.4 * s;
    for (let a = 0; a < 11; a++) {
      const t = Math.PI * (0.08 + (0.84 * a) / 10);
      ag.beginPath(); ag.moveTo(cx - Math.cos(t) * Rp.w * 0.12, hy - Math.sin(t) * Rp.w * 0.12); ag.lineTo(cx - Math.cos(t) * Rp.w, hy - Math.sin(t) * Rp.w); ag.stroke();
    }
    for (let y = hy + 6 * s; y < Rp.y + Rp.h; y += 9 * s) { ag.beginPath(); ag.moveTo(Rp.x, y); ag.lineTo(Rp.x + Rp.w, y); ag.stroke(); }
  } else if (pc.art === 'bars') {
    const bt = 3 * s;
    for (let y = Rp.y + 10 * s, row = 0; y < Rp.y + Rp.h; y += 9 * s, row++) {
      let x = Rp.x - 10 * s;
      while (x < Rp.x + Rp.w) {
        const len = (20 + 90 * hash1(row * 9.1 + x * 0.37)) * s, gap = (12 + 60 * hash1(row * 3.3 + x * 0.11)) * s;
        if (hash1(row * 1.7 + x) > 0.35) ag.fillRect(x, y, len, bt);
        x += len + gap;
      }
    }
    K.g.fillStyle = '#fff'; K.g.beginPath(); K.g.arc(Rp.x + Rp.w * 0.62, Rp.y + Rp.h * 0.6, Rp.w * 0.08, 0, Math.PI * 2); K.g.fill();
  } else if (pc.art === 'waves') {
    ag.lineWidth = 2.3 * s;
    for (let y = Rp.y + 4 * s, row = 0; y < Rp.y + Rp.h + 10 * s; y += 7 * s, row++) {
      ag.beginPath();
      for (let x = Rp.x; x <= Rp.x + Rp.w; x += 2) {
        const amp = 4 * s * (0.6 + 0.4 * Math.sin(row * 0.4));
        const yy = y + amp * Math.sin((x - Rp.x) * 0.035 / s + row * 0.35) + 2 * s * Math.sin((x - Rp.x) * 0.011 / s - row * 0.2);
        if (x === Rp.x) ag.moveTo(x, yy); else ag.lineTo(x, yy);
      }
      ag.stroke();
    }
  }
  ag.restore();

  const barY = sy1 + 0.035 * Sh, barH = 0.04 * Sh, pw = spW / 21;
  for (let j = 0; j < 10; j++) {
    S.g.fillStyle = gray((j + 1) / 10); S.g.fillRect(sx0 + j * pw, barY, pw - 1, barH);
    K.g.fillStyle = gray((j + 1) / 10); K.g.fillRect(sx0 + (10 + j) * pw, barY, pw - 1, barH);
  }
  S.g.fillStyle = gray(1); K.g.fillStyle = gray(1);
  S.g.fillRect(sx0 + 20 * pw, barY, pw, barH); K.g.fillRect(sx0 + 20 * pw + pw * 0.25, barY + barH * 0.25, pw * 0.5, barH * 0.5);
  const lw = Math.max(1, Math.round(s));
  for (const g of [S.g, K.g]) {
    g.strokeStyle = '#fff'; g.lineWidth = lw;
    const cross = (x: number, y: number) => {
      const r = 5 * s;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(x - r * 1.8, y); g.lineTo(x + r * 1.8, y); g.moveTo(x, y - r * 1.8); g.lineTo(x, y + r * 1.8); g.stroke();
    };
    cross(Sw * 0.03, sy0 + spH / 2); cross(Sw * 0.97, sy0 + spH / 2); cross(Sw / 2, sy0 * 0.45);
    const L = 8 * s, o = 3 * s;
    for (const [x, y, dx, dy] of [[sx0, sy0, -1, -1], [sx0 + spW, sy0, 1, -1], [sx0, sy1, -1, 1], [sx0 + spW, sy1, 1, 1]] as const) {
      g.beginPath(); g.moveTo(x + dx * o, y); g.lineTo(x + dx * (o + L), y); g.moveTo(x, y + dy * o); g.lineTo(x, y + dy * (o + L)); g.stroke();
    }
  }

  const sd = S.g.getImageData(0, 0, Sw, Sh).data as Uint8ClampedArray, kd = K.g.getImageData(0, 0, Sw, Sh).data as Uint8ClampedArray;
  const Sa = new Float32Array(Sw * Sh), Ka = new Float32Array(Sw * Sh);
  const cache = canvas(Sw, Sh); const ci = cache.g.createImageData(Sw, Sh); const cp = ci.data as Uint8ClampedArray;
  for (let i = 0; i < Sw * Sh; i++) {
    Sa[i] = sd[i * 4] / 255; Ka[i] = kd[i * 4] / 255;
    cp[i * 4] = sd[i * 4]; cp[i * 4 + 1] = kd[i * 4]; cp[i * 4 + 2] = 0; cp[i * 4 + 3] = 255;
  }
  cache.g.putImageData(ci, 0, 0);
  savePng(cache.cv, `${WORK}/sep-${key}.png`);
  const r = { S: Sa, K: Ka }; sepCache.set(key, r); return r;
}

/** Seps -> two greyscale canvases (white = ink), for cropping into make-ready sheets. */
export function sepCanvases(sep: Seps, Sw: number, Sh: number) {
  const out = [canvas(Sw, Sh), canvas(Sw, Sh)];
  [sep.S, sep.K].forEach((A, p) => {
    const id = out[p].g.createImageData(Sw, Sh); const d = id.data as Uint8ClampedArray;
    for (let i = 0; i < Sw * Sh; i++) { const v = Math.round(A[i] * 255); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
    out[p].g.putImageData(id, 0, 0);
  });
  return { S: out[0].cv, K: out[1].cv };
}

/** A plot scan thresholded to ink (white on transparent), cached per process. */
export const scanCache = new Map<string, any>();
export async function inkScan(path: string, maxW: number) {
  const key = `${path}@${maxW}`;
  const hit = scanCache.get(key); if (hit) return hit;
  if (!existsSync(path)) return null;
  const im = await C.loadImage(path);
  const sc = Math.min(1, maxW / im.width), w = Math.round(im.width * sc), h = Math.round(im.height * sc);
  const tc = canvas(w, h);
  tc.g.fillStyle = '#fff'; tc.g.fillRect(0, 0, w, h); tc.g.drawImage(im, 0, 0, w, h);
  const id = tc.g.getImageData(0, 0, w, h); const p = id.data as Uint8ClampedArray;
  for (let i = 0; i < w * h; i++) {
    const on = 0.3 * p[i * 4] + 0.59 * p[i * 4 + 1] + 0.11 * p[i * 4 + 2] < 150;
    p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = on ? 255 : 0; p[i * 4 + 3] = on ? 255 : 0;
  }
  tc.g.putImageData(id, 0, 0);
  scanCache.set(key, tc.cv); return tc.cv;
}
