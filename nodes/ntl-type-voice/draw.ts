// Street voice drawing: three sign carriers (A-board, lightbox, fly-poster) that take any line from the
// copy system and letter it by hand. Canvas 2D on purpose: hand lettering is flat paint, so it renders
// headless (cascade run, render, frames-to-video) with no GPU. Colour: OKLCH, hard edges between the
// paint and its ground; the only blends are the sky and the lightbox glow.
import { surface } from 'cascade/image';
import { oklch, type Ctx } from '../../lib/plotter-kit';

const canvas = (w: number, h: number) => { const s = surface(w, h); return { cv: s.canvas, g: s.context as Ctx }; };

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export type Fonts = { marker: string; poster: string };
export const BOARDS = ['aboard', 'lightbox', 'flyposter'] as const;
export type Board = (typeof BOARDS)[number];

export const css = (L: number, c: number, h: number, a = 1) => {
  const [r, g, b] = oklch(L, c, h).map((v) => Math.round(255 * Math.max(0, Math.min(1, v))));
  return a >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a})`;
};

// paint colours, hard and distinct (OKLCH): the marker blue of the soup board, spray blue, poster papers
export const PAINT = {
  marker: css(0.48, 0.19, 262),
  spray: css(0.5, 0.2, 260),
  ink: css(0.16, 0.01, 260),
};
const PAPERS: [number, number, number][] = [
  [0.93, 0.2, 118], // volt
  [0.97, 0.01, 95], // newsprint white
  [0.7, 0.2, 40], // safety orange
  [0.78, 0.13, 350], // pink
];

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Largest size at which every row fits maxW and the stack fits maxH. */
function fit(g: Ctx, rows: string[], family: string, maxW: number, maxH: number, lead: number) {
  let size = maxH / (rows.length * lead);
  g.font = `${size}px ${family}`;
  const widest = Math.max(...rows.map((r) => g.measureText(r).width));
  if (widest > maxW) size *= maxW / widest;
  return size;
}

/**
 * Break a line to fill its board: "/" is a hard break, spaces are soft. Tries greedy wraps at a range of
 * measures and keeps the one whose type comes out biggest, so a tall board gets more, bigger rows.
 */
export function wrap(g: Ctx, text: string, family: string, maxW: number, maxH: number, lead: number) {
  g.font = `100px ${family}`;
  const parts = text.split('/').map((p) => p.trim().split(/\s+/));
  const wordW = Math.max(...parts.flat().map((w) => g.measureText(w).width));
  const fullW = Math.max(...parts.map((p) => g.measureText(p.join(' ')).width));
  let best = text.split('/'), bestSize = 0;
  for (let i = 0; i <= 24; i++) {
    const limit = wordW + ((fullW - wordW) * i) / 24 + 0.5;
    const rows: string[] = [];
    for (const p of parts) {
      let cur = '';
      for (const w of p) {
        const next = cur ? `${cur} ${w}` : w;
        if (cur && g.measureText(next).width > limit) { rows.push(cur); cur = w; } else cur = next;
      }
      rows.push(cur);
    }
    const size = fit(g, rows, family, maxW, maxH, lead);
    g.font = `100px ${family}`;
    // fewer breaks read more like a person wrote it: a row only splits for a real gain in size
    const score = size * (1 - 0.07 * rows.length);
    if (score > bestSize * 1.001) { bestSize = score; best = rows; }
  }
  return best;
}

/**
 * Hand lettering, one glyph at a time: each letter gets its own small turn, lift and size (seeded per
 * line, so a line never boils from frame to frame). `reveal` 0..1 writes the letters on in reading order.
 */
function handLetter(g: Ctx, text: string, cx: number, cy: number, w: number, h: number, o: {
  family: string; fill: string; seed: number; reveal: number; jitter: number; lead?: number; stroke?: number;
}) {
  const lead = o.lead ?? 1.18;
  const rows = wrap(g, text, o.family, w, h, lead);
  const size = fit(g, rows, o.family, w, h, lead);
  g.font = `${size}px ${o.family}`;
  g.textBaseline = 'middle';
  g.fillStyle = o.fill;
  g.strokeStyle = o.fill;
  g.lineJoin = 'round';
  const total = rows.reduce((n, r) => n + r.replace(/ /g, '').length, 0);
  const r = rng(o.seed);
  let k = 0;
  const glyphs: { x: number; y: number; s: number }[] = [];
  rows.forEach((row, i) => {
    const y0 = cy + (i - (rows.length - 1) / 2) * size * lead;
    const rowW = g.measureText(row).width;
    // signwriters start left and drift: a small per-row offset and slope
    let x = cx - rowW / 2 + (r() - 0.5) * size * 0.25;
    const slope = (r() - 0.5) * 0.04 * o.jitter;
    for (const ch of row) {
      const cw = g.measureText(ch).width;
      if (ch !== ' ') {
        const a = Math.max(0, Math.min(1, o.reveal * total - k));
        k++;
        const rot = (r() - 0.5) * 0.16 * o.jitter, dy = (r() - 0.5) * size * 0.1 * o.jitter, sc = 1 + (r() - 0.5) * 0.14 * o.jitter;
        if (a > 0) {
          const gx = x + cw / 2, gy = y0 + dy + (x - cx) * slope;
          g.save();
          g.globalAlpha = a < 1 ? a : 1;
          g.translate(gx, gy);
          g.rotate(rot);
          g.scale(sc, sc);
          g.textAlign = 'center';
          g.fillText(ch, 0, 0);
          if (o.stroke) { g.lineWidth = size * o.stroke; g.strokeText(ch, 0, 0); }
          g.restore();
          glyphs.push({ x: gx, y: gy + size * 0.38, s: size });
        }
      }
      x += cw * (1 + (r() - 0.5) * 0.06 * o.jitter);
    }
  });
  return { size, glyphs, rows: rows.length };
}

/** Timing of one line on one carrier: in (0..1), hold, out (1..0). p is 0..1 through the line's slot. */
function phase(p: number, inEnd: number, outStart: number) {
  return { into: smoothstep(0, inEnd, p), out: 1 - smoothstep(outStart, 1, p) };
}

// ---------------------------------------------------------------------------------------------- A-board
function aboard(g: Ctx, w: number, h: number, line: string, p: number, seed: number, F: Fonts) {
  const s = Math.min(w, h);
  // pavement: flat slabs, hard joints
  g.fillStyle = css(0.74, 0.008, 250);
  g.fillRect(0, 0, w, h);
  g.strokeStyle = css(0.66, 0.008, 250);
  g.lineWidth = Math.max(1, s * 0.004);
  for (let y = h * 0.12; y < h; y += s * 0.22) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + s * 0.05); g.stroke(); }
  for (let x = -w; x < w * 2; x += s * 0.34) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + s * 0.15, h); g.stroke(); }
  // a hard sun shadow from the railing, top left
  g.fillStyle = css(0.6, 0.012, 255, 0.55);
  g.beginPath(); g.moveTo(0, 0); g.lineTo(w * 0.55, 0); g.lineTo(0, h * 0.45); g.fill();
  // the board: a white face on two legs, its shadow cast right
  const bw = w * 0.74, bh = Math.min(h * 0.62, bw * 1.25), bx = (w - bw) / 2, by = h * 0.14;
  g.fillStyle = css(0.55, 0.01, 255, 0.6);
  g.beginPath(); g.moveTo(bx + bw, by + bh * 0.05); g.lineTo(bx + bw + bw * 0.22, by + bh * 0.2); g.lineTo(bx + bw + bw * 0.12, by + bh + h * 0.06); g.lineTo(bx + bw, by + bh + h * 0.06); g.fill();
  g.strokeStyle = css(0.88, 0.005, 250);
  g.lineWidth = s * 0.012;
  g.beginPath(); g.moveTo(bx + bw * 0.03, by + bh); g.lineTo(bx + bw * 0.02, by + bh + h * 0.07); g.moveTo(bx + bw * 0.97, by + bh); g.lineTo(bx + bw * 0.98, by + bh + h * 0.07); g.stroke();
  g.fillStyle = css(0.97, 0.004, 95);
  g.fillRect(bx, by, bw, bh);
  g.strokeStyle = css(0.86, 0.006, 250);
  g.lineWidth = s * 0.008;
  g.strokeRect(bx, by, bw, bh);
  // the line, written on letter by letter, wiped off at the end
  const { into, out } = phase(p, 0.38, 0.9);
  g.save();
  g.beginPath(); g.rect(bx, by + bh * (1 - out), bw, bh * out); g.clip();
  handLetter(g, line, bx + bw / 2, by + bh / 2, bw * 0.84, bh * 0.78, { family: F.marker, fill: PAINT.marker, seed, reveal: into, jitter: 1, lead: 1.3 });
  g.restore();
}

// --------------------------------------------------------------------------------------------- lightbox
function sprayLayer(w: number, h: number, line: string, seed: number, F: Fonts) {
  const { cv, g } = canvas(w, h);
  const r = rng(seed ^ 0x9e37);
  // overspray: a soft halo under the stroke
  g.shadowColor = css(0.5, 0.2, 260, 0.55);
  g.shadowBlur = Math.min(w, h) * 0.035;
  const { size, glyphs, rows } = handLetter(g, line, w / 2, h / 2, w * 0.88, h * 0.86, { family: F.marker, fill: css(0.5, 0.2, 260, 0.35), seed, reveal: 1, jitter: 1.8, lead: 1.08, stroke: 0.09 });
  g.shadowBlur = 0;
  // the can itself: a thicker core pass, slightly offset
  handLetter(g, line, w / 2 + size * 0.01, h / 2, w * 0.88, h * 0.86, { family: F.marker, fill: PAINT.spray, seed, reveal: 1, jitter: 1.8, lead: 1.08, stroke: 0.035 });
  // speckle near the letters and drips where the can paused
  g.fillStyle = PAINT.spray;
  for (const gl of glyphs) {
    for (let i = 0; i < 26; i++) {
      const a = r() * Math.PI * 2, d = gl.s * (0.25 + r() * 0.5);
      g.globalAlpha = 0.25 + r() * 0.5;
      g.beginPath(); g.arc(gl.x + Math.cos(a) * d, gl.y - gl.s * 0.4 + Math.sin(a) * d * 0.7, 0.5 + r() * gl.s * 0.012, 0, Math.PI * 2); g.fill();
    }
    if (r() < 0.28) {
      const x = gl.x + (r() - 0.5) * gl.s * 0.4, len = gl.s * (0.15 + r() * 0.55), lw = gl.s * (0.018 + r() * 0.02);
      g.globalAlpha = 0.9;
      g.fillRect(x - lw / 2, gl.y - gl.s * 0.1, lw, len);
      g.beginPath(); g.arc(x, gl.y - gl.s * 0.1 + len, lw * 0.9, 0, Math.PI * 2); g.fill();
    }
  }
  g.globalAlpha = 1;
  return { cv, rows };
}

function lightbox(g: Ctx, w: number, h: number, line: string, p: number, seed: number, F: Fonts) {
  const s = Math.min(w, h);
  // sky: the one intended blend, OKLCH steps top to bottom
  const steps = 24;
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    g.fillStyle = css(0.62 + 0.2 * t, 0.12 - 0.07 * t, 245 - 10 * t);
    g.fillRect(0, (i * h) / steps, w, h / steps + 1);
  }
  // the building it hangs off: hard dark planes
  g.fillStyle = css(0.3, 0.01, 250);
  g.fillRect(0, 0, w * 0.18, h);
  g.fillStyle = css(0.42, 0.01, 250);
  for (let y = 0; y < h; y += s * 0.05) g.fillRect(0, y, w * 0.18, s * 0.006);
  g.fillStyle = css(0.24, 0.01, 250);
  g.fillRect(w * 0.16, h * 0.2, w * 0.06, s * 0.02);
  g.fillRect(w * 0.16, h * 0.8, w * 0.06, s * 0.02);
  // the box: aluminium frame, opal face lit from inside
  const bx = w * 0.2, by = h * 0.08, bw = w * 0.74, bh = h * 0.84, f = s * 0.025;
  g.fillStyle = css(0.55, 0.005, 250);
  g.fillRect(bx, by, bw, bh);
  // a change of line flickers the tubes: dim, then back
  const flick = p < 0.06 ? 0.75 + 0.25 * Math.round(Math.sin(p * 400) * 0.5 + 0.5) : 1;
  const ix = bx + f, iy = by + f, iw = bw - 2 * f, ih = bh - 2 * f;
  const glow = 12;
  for (let i = 0; i < glow; i++) {
    const t = i / (glow - 1), m = 1 - t;
    g.fillStyle = css((0.9 + 0.08 * m) * flick, 0.012, 95);
    g.fillRect(ix + (iw * t) / (glow * 2.4), iy + (ih * t) / (glow * 2.4), iw - (iw * t) / (glow * 1.2), ih - (ih * t) / (glow * 1.2));
  }
  // the spray goes on in passes, row by row left to right; the old line is rolled over with white
  const { into, out } = phase(p, 0.42, 0.93);
  const { cv: layer, rows } = sprayLayer(Math.round(iw), Math.round(ih), line, seed, F);
  g.save();
  g.beginPath();
  for (let i = 0; i < rows; i++) {
    const a = Math.max(0, Math.min(1, into * rows - i));
    if (a > 0) g.rect(ix, iy + (i * ih) / rows - ih * 0.04, iw * a, ih / rows + ih * 0.08);
  }
  g.clip();
  g.globalAlpha = out;
  g.drawImage(layer, ix, iy, iw, ih);
  g.restore();
  g.globalAlpha = 1;
}

// ------------------------------------------------------------------------------------------- fly-poster
function poster(g: Ctx, x: number, y: number, w: number, h: number, line: string, paper: number, seed: number, F: Fonts) {
  const r = rng(seed ^ 0x51ed);
  const [L, c, hu] = PAPERS[paper % PAPERS.length];
  // torn bottom edge, hard
  g.fillStyle = css(L, c, hu);
  g.beginPath();
  g.moveTo(x, y); g.lineTo(x + w, y);
  g.lineTo(x + w, y + h * 0.97);
  for (let t = 1; t >= 0; t -= 0.05) g.lineTo(x + w * t, y + h * (0.96 + r() * 0.04));
  g.closePath(); g.fill();
  // wheat-paste wrinkles: a few long creases, light and dark
  for (let i = 0; i < 5; i++) {
    const cx = x + r() * w;
    g.strokeStyle = r() < 0.5 ? css(L - 0.12, c, hu, 0.35) : css(Math.min(1, L + 0.05), c * 0.5, hu, 0.5);
    g.lineWidth = 1 + r() * 2;
    g.beginPath(); g.moveTo(cx, y); g.lineTo(cx + (r() - 0.5) * w * 0.3, y + h); g.stroke();
  }
  // woodtype: each row set to the full measure, like a boxing-bill
  const pad = w * 0.07, mw = w - 2 * pad, mh = h * 0.86;
  const rows = wrap(g, line, F.poster, mw, mh, 0.95);
  g.fillStyle = PAINT.ink;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  const heights = rows.map((row) => {
    g.font = `100px ${F.poster}`;
    const m = g.measureText(row);
    const k = mw / m.width;
    return { row, size: 100 * Math.min(k, 3.2), k };
  });
  const sum = heights.reduce((n, q) => n + q.size * 0.82, 0);
  const shrink = Math.min(1, mh / (sum + (rows.length - 1) * h * 0.02));
  let yy = y + (h - (sum * shrink + (rows.length - 1) * h * 0.02)) / 2;
  for (const q of heights) {
    const size = q.size * shrink;
    g.font = `${size}px ${F.poster}`;
    const rw = g.measureText(q.row).width;
    yy += size * 0.82;
    g.fillText(q.row, x + (w - rw) / 2, yy);
    yy += h * 0.02;
  }
}

function flyposter(g: Ctx, w: number, h: number, line: string, prev: string, idx: number, p: number, seed: number, F: Fonts) {
  const s = Math.min(w, h);
  // brick, hard mortar
  g.fillStyle = css(0.42, 0.09, 35);
  g.fillRect(0, 0, w, h);
  const bh = s * 0.045, bwid = bh * 2.6;
  g.fillStyle = css(0.62, 0.02, 70);
  for (let y = 0, row = 0; y < h; y += bh, row++) {
    g.fillRect(0, y, w, s * 0.006);
    for (let x = (row % 2) * bwid * 0.5; x < w; x += bwid) g.fillRect(x, y, s * 0.006, bh);
  }
  const px = w * 0.08, py = h * 0.06, pw = w * 0.84, ph = h * 0.86;
  // the previous bill stays underneath, a hair off square
  g.save();
  g.translate(w / 2, h / 2); g.rotate(-0.012); g.translate(-w / 2, -h / 2);
  poster(g, px - s * 0.012, py + s * 0.01, pw, ph, prev, idx + 3, seed - 1, F);
  g.restore();
  // the new bill is pasted down from the top: the brush pass reveals it
  const { into } = phase(p, 0.3, 1);
  if (into <= 0) return;
  g.save();
  g.beginPath(); g.rect(0, 0, w, py + ph * into + s * 0.02); g.clip();
  g.translate(w / 2, h / 2); g.rotate(0.008); g.translate(-w / 2, -h / 2);
  poster(g, px, py, pw, ph, line, idx, seed, F);
  // the wet edge of the paste brush
  if (into < 1) {
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillRect(px, py + ph * into - s * 0.02, pw, s * 0.03);
  }
  g.restore();
  // the wet leading edge casts a hard shadow on the old bill, so the two never read as one sentence
  if (into < 1) {
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.fillRect(px, py + ph * into + s * 0.02, pw, s * 0.018);
  }
}

export function drawBoard(g: Ctx, board: Board, w: number, h: number, lines: string[], idx: number, p: number, F: Fonts) {
  const n = lines.length;
  const line = lines[((idx % n) + n) % n];
  const seed = 1000 + idx * 7919;
  if (board === 'aboard') aboard(g, w, h, line, p, seed, F);
  else if (board === 'lightbox') lightbox(g, w, h, line, p, seed, F);
  else flyposter(g, w, h, line, lines[(((idx - 1) % n) + n) % n], idx, p, seed, F);
}
