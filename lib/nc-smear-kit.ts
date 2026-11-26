// nc-smear-kit — shared state-free helpers for nodes/nc-spreads and nodes/edge-smear (the NC Vol 1
// Edge Smear motion direction): the 8 pieces, the two plates, the spread layouts, the tape cache.
import { existsSync } from 'node:fs';
import { abs, canvas, clamp01, hash1, loadImage, oklch, vn, type Ctx } from './plotter-kit';

export const PIECES = [
  { n: '01', title: 'Human First', kind: 'Editorial', pen: [0.78, 0.15, 85] },
  { n: '02', title: 'Being Human Now', kind: 'Conversation', pen: [0.5, 0.19, 265] },
  { n: '03', title: 'Resonant Spaces', kind: 'Project', pen: [0.58, 0.15, 150] },
  { n: '04', title: 'Agency', kind: 'Essay', pen: [0.58, 0.2, 27] },
  { n: '05', title: 'Material Library', kind: 'Research', pen: [0.55, 0.11, 115] },
  { n: '06', title: 'Being There', kind: 'Essay', pen: [0.64, 0.17, 45] },
  { n: '07', title: 'Leave More Gaps', kind: 'Essay', pen: [0.6, 0.19, 0] },
  { n: '08', title: 'Cloud Observatory', kind: 'Essay', pen: [0.64, 0.11, 225] },
] as const;

export const css = (c: [number, number, number], a = 1) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`;
export const PAPER = oklch(0.965, 0.004, 95);
export const SILVER = oklch(0.74, 0.006, 250);
export const BLACK = oklch(0.19, 0.004, 260);
export const tint =(pct: number) => oklch(0.965 - (0.965 - 0.74) * pct, 0.005, 250); // silver tint ladder, % of solid

/** One hairline per sheet, as the edge of a closed book: white with grey seams and the odd pen colour. */
export function pageEdges(g: Ctx, W: number, y0: number, h: number, seed: number) {
  for (let y = 0; y < h; y++) {
    const r = hash1(y * 17.3 + seed * 91.1);
    const L = 0.93 - 0.18 * Math.pow(r, 6) - 0.04 * (y % 2);
    g.fillStyle = css(oklch(L, 0.003, 250));
    g.fillRect(0, y0 + y, W, 1);
    if (r > 0.94) { // a printed page edge shows its ink
      const p = PIECES[Math.floor(hash1(y * 3.7 + seed) * 8)].pen;
      const x0 = Math.floor(hash1(y + seed * 5) * W * 0.6);
      g.fillStyle = css(oklch(p[0], p[1] * 0.7, p[2]));
      g.fillRect(x0, y0 + y, Math.floor(W * (0.2 + 0.5 * hash1(y * 9 + seed))), 1);
    }
  }
}

/** Scan → ink layer in one plate colour, fitted into a box. */
export async function scanInk(file: string, colour: [number, number, number], w: number, h: number, fit: 'contain' | 'cover' = 'contain') {
  const im = await loadImage(file);
  const s = fit === 'contain' ? Math.min(w / im.width, h / im.height) : Math.max(w / im.width, h / im.height);
  const dw = Math.round(im.width * s), dh = Math.round(im.height * s);
  const { cv, g } = canvas(w, h);
  g.drawImage(im, Math.round((w - dw) / 2), Math.round((h - dh) / 2), dw, dh);
  const d = g.getImageData(0, 0, w, h);
  const p = d.data as Uint8ClampedArray;
  for (let i = 0; i < p.length; i += 4) {
    const lum = (p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11) / 255;
    const a = p[i + 3] === 0 ? 0 : clamp01((0.72 - lum) / 0.3);
    p[i] = colour[0] * 255; p[i + 1] = colour[1] * 255; p[i + 2] = colour[2] * 255; p[i + 3] = a * 255;
  }
  g.putImageData(d, 0, 0);
  return cv;
}

/** Draw `fn` at 1/cell resolution, threshold to hard pen coverage, scale back nearest-neighbour: the plotter's pixel step. */
export function stepped(w: number, h: number, cell: number, colour: [number, number, number], fn: (g: Ctx, w: number, h: number) => void) {
  const lw = Math.max(1, Math.round(w / cell)), lh = Math.max(1, Math.round(h / cell));
  const lo = canvas(lw, lh);
  lo.g.strokeStyle = '#000'; lo.g.fillStyle = '#000';
  fn(lo.g, lw, lh);
  const d = lo.g.getImageData(0, 0, lw, lh);
  const p = d.data as Uint8ClampedArray;
  for (let i = 0; i < p.length; i += 4) {
    const on = p[i + 3] > 110;
    p[i] = colour[0] * 255; p[i + 1] = colour[1] * 255; p[i + 2] = colour[2] * 255; p[i + 3] = on ? 255 : 0;
  }
  lo.g.putImageData(d, 0, 0);
  const hi = canvas(w, h);
  hi.g.imageSmoothingEnabled = false;
  hi.g.drawImage(lo.cv, 0, 0, w, h);
  return hi.cv;
}

const A = (name: string) => abs(`renders/nc-smear/_assets/${name}.png`);

export async function spread(g: Ctx, i: number, x0: number, y0: number, W: number, H: number, font: string) {
  const pw = W / 2, m = pw * 0.07, piece = PIECES[i];
  const cell = Math.max(2, Math.round(W / 270));
  g.save();
  g.translate(x0, y0);
  g.beginPath(); g.rect(0, 0, W, H); g.clip(); // nothing prints off the sheet
  g.fillStyle = css(PAPER); g.fillRect(0, 0, W, H);

  const title = (txt: string, x: number, y: number, size: number, colour: [number, number, number], maxW = pw - 2 * m) => {
    g.fillStyle = css(colour); g.font = `500 ${size}px ${font}`; g.textBaseline = 'top'; g.textAlign = 'left';
    const words = txt.split(' '); let line = '', yy = y;
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (g.measureText(t).width > maxW && line) { g.fillText(line, x, yy); line = w; yy += size * 0.98; } else line = t;
    }
    g.fillText(line, x, yy);
  };
  const small = (txt: string, x: number, y: number, colour: [number, number, number], align: 'left' | 'right' = 'left') => {
    g.fillStyle = css(colour); g.font = `500 ${Math.max(6, pw * 0.028)}px ${font}`; g.textBaseline = 'top'; g.textAlign = align; g.fillText(txt, x, y);
  };
  const T = pw * 0.15;
  const draw = (cv: unknown, x: number, y: number) => g.drawImage(cv, Math.round(x), Math.round(y));

  switch (i) {
    case 0: { // Human First — editorial: title black, concentric rings in silver across the right page
      title('Human First', m, m * 1.6, T * 1.1, BLACK);
      draw(stepped(pw * 1.1, H, cell, SILVER, (c, w, h) => { c.lineWidth = 1.1; for (let r = 3; r < w; r += 3.2) { c.beginPath(); c.arc(w * 0.55, h * 0.55, r, 0, Math.PI * 2); c.stroke(); } }), pw * 0.9, 0);
      break;
    }
    case 1: { // Being Human Now — left page a 40% silver tint, title overprinted black; drawing in black on the right
      g.fillStyle = css(tint(0.4)); g.fillRect(0, 0, pw, H);
      title('Being Human Now', m, m * 1.6, T, BLACK);
      if (existsSync(A('being-human-now'))) draw(await scanInk(A('being-human-now'), BLACK, pw - m, H - 2 * m), pw + m * 0.5, m);
      break;
    }
    case 2: { // Resonant Spaces — sound waves in solid silver across the gutter
      if (existsSync(A('resonant-spaces'))) draw(await scanInk(A('resonant-spaces'), SILVER, W * 0.9, H * 1.25, 'cover'), W * 0.08, -H * 0.12);
      title('Resonant Spaces', m, m * 1.6, T, BLACK, pw * 0.8);
      break;
    }
    case 3: { // Agency — left page solid black, title knocked out to paper; fingerprint in silver
      g.fillStyle = css(BLACK); g.fillRect(0, 0, pw, H);
      title('Agency', m, m * 1.6, T * 1.3, PAPER);
      if (existsSync(A('agency'))) draw(await scanInk(A('agency'), SILVER, pw - 2 * m, H - 2 * m), pw + m, m);
      break;
    }
    case 4: { // Material Library — silver tint ladder on the left, pattern in black on the right
      const steps = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 1];
      steps.forEach((s, k) => { g.fillStyle = css(tint(s)); g.fillRect(0, H * 0.42 + (k * H * 0.58) / steps.length, pw, Math.ceil((H * 0.58) / steps.length)); });
      title('Material Library', m, m * 1.6, T, BLACK);
      if (existsSync(A('material-library'))) draw(await scanInk(A('material-library'), BLACK, pw, H, 'cover'), pw, 0);
      break;
    }
    case 5: { // Being There — a sunburst rising out of the foot of the spread, black
      draw(stepped(W, H, cell, BLACK, (c, w, h) => {
        c.lineWidth = 1.2;
        for (let k = 0; k <= 64; k++) { const a = Math.PI + (k / 64) * Math.PI; c.beginPath(); c.moveTo(w / 2 + Math.cos(a) * h * 0.24, h + Math.sin(a) * h * 0.24); c.lineTo(w / 2 + Math.cos(a) * w, h + Math.sin(a) * w); c.stroke(); }
      }), 0, H * 0.32);
      g.fillStyle = css(PAPER); g.fillRect(0, 0, W, H * 0.4);
      title('Being There', m, m * 1.6, T, BLACK);
      break;
    }
    case 6: { // Leave More Gaps — sparse rows of silver dashes (solid strokes with gaps), lots of white
      draw(stepped(pw - m, H * 0.7, cell, SILVER, (c, w, h) => {
        for (let r = 0; r < h; r += 4) { let x = vn(r, 3) * 6; while (x < w) { const len = 3 + vn(x * 0.3, r) * 10; if (vn(x * 0.1, r * 0.2) > 0.35) c.fillRect(x, r, len, 1.4); x += len + 2 + vn(r, x) * 8; } }
      }), pw + m * 0.5, H * 0.2);
      title('Leave More Gaps', m, m * 1.6, T * 0.9, BLACK);
      break;
    }
    case 7: { // Cloud Observatory — silver tint under the lower half, black waves overprinted
      g.fillStyle = css(tint(0.3)); g.fillRect(0, H * 0.45, W, H * 0.55);
      draw(stepped(W, H * 0.6, cell, BLACK, (c, w, h) => {
        c.lineWidth = 1.1;
        for (let k = 0; k < 16; k++) { c.beginPath(); for (let x = 0; x <= w; x += 2) { const y = 4 + k * (h / 17) + Math.sin(x * 0.035 + k * 0.4) * 3 + Math.sin(x * 0.011 - k * 0.2) * 4; x ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke(); }
      }), 0, H * 0.4);
      title('Cloud Observatory', m, m * 1.6, T, BLACK, pw * 1.4);
      break;
    }
  }
  // furniture: number and kind top-left, folio at the foot, both in black / silver
  small(`${piece.n}  ${piece.kind}`, m, m * 0.7, i === 3 ? PAPER : BLACK);
  small('New Conditions · Human First', W - m, H - m * 0.9, SILVER, 'right');
  // the gutter: a soft fold shadow, the only shading on the sheet
  const gr = g.createLinearGradient(pw - pw * 0.06, 0, pw + pw * 0.06, 0);
  gr.addColorStop(0, 'rgba(40,40,45,0)'); gr.addColorStop(0.5, 'rgba(40,40,45,0.10)'); gr.addColorStop(1, 'rgba(40,40,45,0)');
  g.fillStyle = gr; g.fillRect(pw - pw * 0.06, 0, pw * 0.12, H);
  g.restore();
}

/* ---- edge-smear ---- */
export const PEN_RGB = PIECES.map((p) => oklch(p.pen[0], p.pen[1], p.pen[2]));
export const tapeCache: { cur: { path: string; w: number; h: number; d: Uint8ClampedArray } | null } = { cur: null };
export const inOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const mod = (a: number, n: number) => ((a % n) + n) % n;
