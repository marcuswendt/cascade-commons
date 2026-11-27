// social-layout — a New Conditions social post: format, layout preset, paper, the plotted marks and
// the type. Type follows the nc-header node: Helvetica Now Display (Medium) for the headline, the
// site's #plot scanline mask as an optional treatment, Reenie Beanie for the handwritten credit, and
// the shipped New Conditions wordmark as an optional masthead. Paper is the HTML tool's paper
// (mottle, grain, soft vignette). Outputs four layers (base, marks, type, headline) that the foil
// node composites, so foil can replace ink on a layer instead of painting over it.
// Portable since 6 Nov 2026: fonts and the wordmark are project files read through the assets
// capability and registered with `cascade/image`, so the same body cooks under `cascade run` and in an
// exported browser editor. A missing file falls back to the system face, as offline did before; it is
// no longer fetched from the network (the server version is in _archive/2026-11-06-server-nodes).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { paperPixels } from '@field/cascade-kit/paper';
import { decodeImage, readBytes, readImage, registerFont, surface, writeImage } from 'cascade/image';
import { clamp01, ease, refPath, type Ctx } from '../../lib/plotter-pure';

function canvas(w: number, h: number) { const s = surface(w, h); return { cv: s.canvas, g: s.context as Ctx }; }

function formatSize(format: string): [number, number] {
  switch (format) {
    case 'li-square': return [1080, 1080];
    case 'ig-story': return [1080, 1920];
    default: return [1080, 1350]; // ig-portrait and li-portrait (4:5)
  }
}

export const definition = {
  apiVersion: 1,
  label: 'Social Layout',
  description: 'Lays out a New Conditions social post: format, layout preset, paper, the plotted marks and the type, output as four layers (base, marks, type, headline) for a finishing node to composite.',
  category: 'layout',
  tags: ['social', 'instagram', 'linkedin', 'post', 'story', 'headline', 'typography', 'poster', 'new conditions'],
  icon: 'LayoutTemplate',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {
    marks: { kind: 'data', type: 'image', description: 'The plotted marks (for example from the plotter node), fitted into the layout image box.' },
    source: { kind: 'data', type: 'image', description: 'Optional source photo, multiplied under the marks at the Photo amount.' },
  },
  outputs: {
    base: { kind: 'data', type: 'image', description: 'Paper (and the source photo when Photo > 0), full format size.' },
    marks: { kind: 'data', type: 'image', description: 'The marks alone on transparent, cleared around the type by Knockout.' },
    type: { kind: 'data', type: 'image', description: 'Subline and credit on transparent.' },
    headline: { kind: 'data', type: 'image', description: 'Headline and masthead wordmark on transparent, so a foil pass can replace their ink.' },
  },
  props: {
    format: { type: 'string', control: 'select', options: ['ig-portrait', 'li-portrait', 'li-square', 'ig-story'], default: 'ig-portrait', label: 'Format', description: 'Post size: ig-portrait and li-portrait 1080 x 1350, li-square 1080 x 1080, ig-story 1080 x 1920.' },
    layout: { type: 'string', control: 'select', options: ['title-top', 'title-over', 'stacked', 'corner', 'centre'], default: 'title-top', label: 'Layout', description: 'Layout preset: where the headline, image box and credit sit.' },
    headline: { type: 'string', default: 'Human First', label: 'Headline (\\n for a line break)', description: 'Headline text; \\n breaks the line.' },
    subline: { type: 'string', default: 'Conversations about what stays human while everything around us changes.', label: 'Subline', description: 'Smaller line under the headline; empty for none.' },
    credit: { type: 'string', default: 'New Conditions · Volume 01 · by FIELD.IO', label: 'Small credit', description: 'Small credit line; empty for none.' },
    masthead: { type: 'string', control: 'select', options: ['wordmark', 'none'], default: 'wordmark', label: 'Masthead', description: 'wordmark draws the New Conditions wordmark from the Wordmark file; none leaves it out.' },
    headlineSize: { type: 'float', default: 0, label: 'Headline size (px; 0 = layout default)', description: 'Headline font size in pixels; 0 uses the layout default.' },
    headlineStroke: { type: 'float', default: 0, label: 'Headline stroke (px added to the stems; centre layout)', description: 'Extra stroke weight in pixels drawn round the headline glyphs in the same ink, so the stems grow by this many pixels; 0 = the font\'s own Medium. Centre layout only.' },
    treatment: { type: 'string', control: 'select', options: ['solid', 'scanline'], default: 'solid', label: 'Headline treatment', description: 'solid ink, or scanline (the site\'s horizontal line mask through the headline).' },
    scanline: { type: 'float', default: 5, label: 'Scanline period (px)', description: 'Scanline repeat in pixels when the treatment is scanline.' },
    creditFace: { type: 'string', control: 'select', options: ['hand', 'plain'], default: 'plain', label: 'Credit face', description: 'hand sets the credit in the hand font (Reenie Beanie); plain in the display face.' },
    fit: { type: 'string', control: 'select', options: ['auto', 'contain', 'cover'], default: 'auto', label: 'Image fit', description: 'How marks and photo fill the image box: contain, cover, or auto (cover for title-over, else contain).' },
    photo: { type: 'float', default: 0, label: 'Source photo under the marks (0..1)', description: 'Opacity 0..1 of the source photo multiplied into the base; 0 = off.' },
    typeInk: { type: 'string', default: '#171513', label: 'Type ink (hex)', description: 'Type colour as a hex string.' },
    paper: { type: 'string', default: '#efece3', label: 'Paper (hex)', description: 'Paper colour as a hex string.' },
    grain: { type: 'float', default: 0.5, label: 'Paper grain', description: 'Paper mottle and grain strength, 0 = flat.' },
    knockout: { type: 'float', default: 12, label: 'Clear marks around type (px; 0 = off)', description: 'Clears the marks within this many pixels of the glyphs so type stays readable; 0 = off.' },
    // type plot-in
    frame: { type: 'float', default: 0, label: 'Frame (drive with $F)', description: 'Timeline frame for the type plot-in; drive with $F.' },
    textStart: { type: 'float', default: 54, label: 'Type plots in from frame', description: 'Frame at which the type starts plotting in.' },
    textDuration: { type: 'float', default: 30, label: 'Type plot duration (frames; 0 = always shown)', description: 'Frames the type takes to plot in; 0 shows it fully at once.' },
    // project files (fetched once into _assets by the server version of this node)
    displayFont: { type: 'string', default: 'renders/plotter-social/_assets/display.otf', label: 'Display font file (empty or missing = Helvetica Neue)', description: 'Project font file for the headline (Helvetica Now Display Medium); empty or missing falls back to Helvetica Neue.' },
    handFont: { type: 'string', default: 'renders/plotter-social/_assets/hand.ttf', label: 'Hand font file (Reenie Beanie)', description: 'Project font file for the handwritten credit; missing falls back to a system face.' },
    wordmarkFile: { type: 'string', default: 'renders/plotter-social/_assets/wordmark.webp', label: 'Wordmark image file', description: 'Project image of the New Conditions wordmark for the masthead; missing leaves it out.' },
  },
} as const satisfies NodeDefinition;

type Props = NodeExecutionContext<typeof definition>['props'];
type Box = { x: number; y: number; w: number; h: number };

type Context = NodeExecutionContext<typeof definition>;

/** A project file through the assets capability, or null when it is not there (unset, not shipped). */
async function optional(context: Context, path: string): Promise<Uint8Array | null> {
  if (!path) return null;
  try { return await readBytes(context, path); } catch { return null; }
}

async function fonts(context: Context) {
  const P = context.props;
  const display = await optional(context, P.displayFont);
  const hand = await optional(context, P.handFont);
  if (display) await registerFont('NC Display', display);
  if (hand) await registerFont('NC Hand', hand);
  return {
    display: display ? '"NC Display"' : '"Helvetica Neue", Helvetica',
    hand: hand ? '"NC Hand"' : 'SignPainter, "Helvetica Neue"',
  };
}

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const [W, H] = formatSize(P.format);
  const F = await fonts(context);
  const m = Math.round(W * 0.065);
  const marks = refPath(context.inputs.marks) ? await readImage(context, refPath(context.inputs.marks)) : null;
  const source = refPath(context.inputs.source) ? await readImage(context, refPath(context.inputs.source)) : null;
  let wordmark: unknown = null;
  if (P.masthead === 'wordmark') {
    const wm = await optional(context, P.wordmarkFile);
    if (wm) try { wordmark = await decodeImage(wm); } catch { wordmark = null; }
  }

  // ---- type layer (alpha = ink) and headline-only layer, laid out per preset ----
  const type = canvas(W, H), head = canvas(W, H);
  const ink = P.typeInk;
  const tg: Ctx = type.g, hg: Ctx = head.g;
  for (const g of [tg, hg]) { g.fillStyle = ink; g.textBaseline = 'alphabetic'; try { g.letterSpacing = '0px'; } catch { /* older canvas */ } }
  const sub = W * 0.03, cred = W * 0.021;
  const lines = (text: string, font: string, size: number, maxW: number) => wrap(tg, text, `500 ${size}px ${font}`, maxW);
  let box: Box;
  const headline = (P.headline || '').replace(/\\n/g, '\n');
  const drawHead = (txt: string[], size: number, x: number, y: number, lh: number, align: 'left' | 'right' = 'left') => {
    hg.font = `500 ${size}px ${F.display}`; hg.textAlign = align;
    try { hg.letterSpacing = `${(-0.025 * size).toFixed(2)}px`; } catch { /* */ }
    txt.forEach((t, i) => hg.fillText(t, x, y + i * lh));
    return y + (txt.length - 1) * lh;
  };
  const drawText = (txt: string[], font: string, size: number, x: number, y: number, lh: number, align: 'left' | 'right' = 'left', weight = 500) => {
    tg.font = `${weight} ${size}px ${font}`; tg.textAlign = align;
    txt.forEach((t, i) => tg.fillText(t, x, y + i * lh));
    return y + (txt.length - 1) * lh;
  };
  const creditFont = P.creditFace === 'hand' ? F.hand : F.display;
  const creditSize = P.creditFace === 'hand' ? cred * 1.9 : cred;
  const drawMasthead = (x: number, y: number, w: number, align: 'left' | 'right') => {
    if (!wordmark) return 0;
    const wm = wordmark as { width: number; height: number };
    const h = (w * wm.height) / wm.width;
    tintInto(hg, wordmark, align === 'right' ? x - w : x, y, w, h, ink);
    return h;
  };

  if (P.layout === 'centre') {
    // one element dead centre: the headline (or the masthead when the headline is empty) centred on
    // both axes over a full-bleed image; credit centred at the foot. Added 25 Nov 2026 (heads opener).
    const size = P.headlineSize || W * 0.14;
    const hl = wrapHead(hg, headline, size, F.display, W - 2 * m);
    const lh = size * 0.94, capH = size * 0.72;
    if (headline) {
      hg.font = `500 ${size}px ${F.display}`; hg.textAlign = 'center';
      try { hg.letterSpacing = `${(-0.025 * size).toFixed(2)}px`; } catch { /* */ }
      const y0 = (H - ((hl.length - 1) * lh + capH)) / 2 + capH;
      hl.forEach((t, i) => hg.fillText(t, W / 2, y0 + i * lh));
      if (P.headlineStroke > 0) {
        // v32 (Marcus, 26 Nov: bolder, close to the masthead): the same ink stroked round the glyphs
        hg.strokeStyle = ink; hg.lineWidth = P.headlineStroke; hg.lineJoin = 'round'; hg.miterLimit = 2;
        hl.forEach((t, i) => hg.strokeText(t, W / 2, y0 + i * lh));
      }
    } else if (P.masthead === 'wordmark' && wordmark) {
      const wm = wordmark as { width: number; height: number };
      const w = W - 2 * m, h = (w * wm.height) / wm.width;
      tintInto(hg, wordmark, m, (H - h) / 2, w, h, ink);
    }
    if (P.credit) { tg.font = `500 ${creditSize}px ${creditFont}`; tg.textAlign = 'center'; tg.fillText(P.credit, W / 2, H - m); }
    box = { x: 0, y: 0, w: W, h: H };
  } else if (P.layout === 'stacked') {
    // big stacked type, one word per line, fitted to the width; the image sits below and under it
    const words = headline.includes('\n') ? headline.split('\n') : headline.split(/\s+/);
    let size = P.headlineSize || W * 0.3;
    hg.font = `500 ${size}px ${F.display}`;
    const widest = Math.max(...words.map((w) => hg.measureText(w).width * 0.975));
    if (!P.headlineSize) size *= (W - 2 * m) / Math.max(1, widest);
    const lh = size * 0.86;
    const y0 = m + size * 0.74;
    const last = drawHead(words, size, m - size * 0.04, y0, lh);
    // the image tucks up under the last line of type, as on the cover; subline and credit sit at the foot
    const top = Math.min(H * 0.5, last - size * 0.1);
    const subL = P.subline ? lines(P.subline, F.display, sub, W * 0.42) : [];
    const lastBase = H - m * 0.8 - creditSize * 1.3;
    if (subL.length) drawText(subL, F.display, sub, m, lastBase - (subL.length - 1) * sub * 1.22, sub * 1.22);
    box = { x: m, y: top, w: W - 2 * m, h: H - top - m * 1.7 };
    drawText([P.credit], creditFont, creditSize, m, H - m * 0.8, 0);
    if (P.masthead === 'wordmark') drawMasthead(W - m, H - m * 0.8 - W * 0.034, W * 0.26, 'right');
  } else if (P.layout === 'corner') {
    // small corner type, the image takes the page
    const size = P.headlineSize || W * 0.058;
    const capH = size * 0.72;
    const hl = wrapHead(hg, headline, size, F.display, W * 0.55);
    const subL = P.subline ? lines(P.subline, F.display, sub * 0.82, W * 0.55) : [];
    const gapSub = size * 0.24 + sub * 0.9;
    const blockH = (hl.length - 1) * size * 1.0 + capH + (subL.length ? gapSub + (subL.length - 1) * sub * 0.82 * 1.25 : 0);
    const yTop = H - m - blockH;
    drawHead(hl, size, m, yTop + capH, size * 1.0);
    if (subL.length) drawText(subL, F.display, sub * 0.82, m, yTop + capH + (hl.length - 1) * size + gapSub, sub * 0.82 * 1.25);
    drawText([P.credit], creditFont, creditSize, W - m, H - m, 0, 'right');
    if (P.masthead === 'wordmark') drawMasthead(m, m, W * 0.34, 'left');
    const top = P.masthead === 'wordmark' ? m * 2.2 : m;
    box = { x: m, y: top, w: W - 2 * m, h: yTop - top - m * 0.6 };
  } else {
    // title-top and title-over: headline top-left, subline, credit along the foot
    const size = P.headlineSize || W * (P.layout === 'title-over' ? 0.125 : 0.112);
    let y = m;
    if (P.masthead === 'wordmark') y += drawMasthead(m, m, W * 0.3, 'left') + m * 0.55;
    const hl = wrapHead(hg, headline, size, F.display, W - 2 * m);
    const last = drawHead(hl, size, m - size * 0.03, y + size * 0.74, size * 0.94);
    y = last + size * 0.26;
    if (P.subline) y = drawText(lines(P.subline, F.display, sub, W * 0.7), F.display, sub, m, y + sub, sub * 1.22) + sub * 0.4;
    drawText([P.credit], creditFont, creditSize, m, H - m * 0.8, 0);
    box = P.layout === 'title-over' ? { x: 0, y: 0, w: W, h: H } : { x: m, y: y + m * 0.5, w: W - 2 * m, h: H - y - m * 2.1 };
  }

  // ---- type plot-in: scanline rows grow left to right in sequence ----
  const rt = P.textDuration > 0 ? ease('in-out', (P.frame - P.textStart) / P.textDuration) : 1;
  const textRaw = canvas(W, H);
  textRaw.g.drawImage(type.cv, 0, 0);
  textRaw.g.drawImage(head.cv, 0, 0);
  if (P.treatment === 'scanline') scanlines(head.g, W, H, P.scanline);
  if (rt < 1) { reveal(type.g, W, H, rt, P.scanline, textRaw.g); reveal(head.g, W, H, rt, P.scanline, textRaw.g); }

  // ---- layers for the finishing pass: base (paper + optional photo), marks, type, headline ----
  const base = canvas(W, H);
  const bg: Ctx = base.g;
  paper(bg, W, H, P.paper, P.grain);
  const fit = P.fit === 'auto' ? (P.layout === 'title-over' ? 'cover' : 'contain') : P.fit;
  if (source && P.photo > 0) {
    bg.save(); bg.globalCompositeOperation = 'multiply'; bg.globalAlpha = clamp01(P.photo);
    place(bg, source, box, fit); bg.restore();
  }
  const marksLayer = canvas(W, H);
  if (marks) place(marksLayer.g, marks, box, fit);
  if (marks && P.knockout > 0) {
    // keep type readable where it sits on marks: clear the marks within `knockout` px of the glyphs
    const k = canvas(W, H);
    const steps = 16, r = P.knockout;
    for (const ring of [r, r * 0.7, r * 0.4]) for (let s = 0; s < steps; s++) {
      const a = (s / steps) * Math.PI * 2;
      for (const layer of [type.cv, head.cv]) k.g.drawImage(layer, Math.cos(a) * ring, Math.sin(a) * ring);
    }
    k.g.drawImage(type.cv, 0, 0); k.g.drawImage(head.cv, 0, 0);
    const kd = k.g.getImageData(0, 0, W, H);
    for (let i = 3; i < kd.data.length; i += 4) kd.data[i] = kd.data[i] > 24 ? 255 : 0; // hard-edged knockout
    k.g.putImageData(kd, 0, 0);
    marksLayer.g.save(); marksLayer.g.globalCompositeOperation = 'destination-out';
    marksLayer.g.drawImage(k.cv, 0, 0); marksLayer.g.restore();
  }

  const id = context.nodeId;
  context.outputs.base.set(await writeImage(context, base.cv, `${id}-base.png`));
  context.outputs.marks.set(await writeImage(context, marksLayer.cv, `${id}-marks.png`));
  context.outputs.type.set(await writeImage(context, type.cv, `${id}-type.png`));
  context.outputs.headline.set(await writeImage(context, head.cv, `${id}-headline.png`));
}

function wrap(g: Ctx, text: string, font: string, maxW: number) {
  g.font = font;
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let cur = '';
    for (const w of para.split(/\s+/).filter(Boolean)) {
      const t = cur ? cur + ' ' + w : w;
      if (g.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t;
    }
    out.push(cur);
  }
  return out;
}
function wrapHead(g: Ctx, text: string, size: number, face: string, maxW: number) {
  try { g.letterSpacing = `${(-0.025 * size).toFixed(2)}px`; } catch { /* */ }
  return wrap(g, text, `500 ${size}px ${face}`, maxW);
}

/** Draw an image's alpha (the wordmark) as solid ink. */
function tintInto(g: Ctx, im: unknown, x: number, y: number, w: number, h: number, ink: string) {
  const t = canvas(Math.ceil(w), Math.ceil(h));
  t.g.drawImage(im, 0, 0, w, h);
  t.g.globalCompositeOperation = 'source-in';
  t.g.fillStyle = ink; t.g.fillRect(0, 0, w, h);
  g.drawImage(t.cv, x, y);
}

function place(g: Ctx, im: { width: number; height: number }, b: Box, fit: string) {
  const sa = im.width / im.height, ba = b.w / b.h;
  const cover = fit === 'cover';
  const w = cover === sa > ba ? b.h * sa : b.w, h = cover === sa > ba ? b.h : b.w / sa;
  g.save(); g.beginPath(); g.rect(b.x, b.y, b.w, b.h); g.clip();
  g.drawImage(im, b.x + (b.w - w) / 2, b.y + (b.h - h) / 2, w, h);
  g.restore();
}

/** nc-header's scanline mask: keep 69 % of every period, clear the rest. Hard edges. */
function scanlines(g: Ctx, W: number, H: number, period: number) {
  g.save(); g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
  const p = Math.max(2, period), gap = p * 0.31;
  for (let y = p - gap; y < H; y += p) g.fillRect(0, Math.round(y), W, Math.max(1, Math.round(gap)));
  g.restore();
}

/** Plot the type in: rows (one scanline period tall) inside the type's bounding box each grow
 * left to right, top row first, the next starting while the previous is still drawing. */
function reveal(g: Ctx, W: number, H: number, rt: number, period: number, all: Ctx) {
  const a = all.getImageData(0, 0, W, H).data as Uint8ClampedArray;
  let x0 = W, x1 = 0, y0 = H, y1 = 0;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (a[(y * W + x) * 4 + 3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 <= x0) return;
  const p = Math.max(2, period), soft = 0.18;
  // only rows that carry ink take time, so blank space between masthead, headline and credit is skipped
  const inked: Array<[number, number, number]> = [];
  for (let ry = y0; ry <= y1; ry += p) {
    let lx = W, hx = -1;
    for (let y = Math.floor(ry); y < Math.min(H, ry + p); y++) for (let x = x0; x <= x1; x += 2) if (a[(y * W + x) * 4 + 3] > 0) { if (x < lx) lx = x; if (x > hx) hx = x; }
    if (hx >= 0) inked.push([ry, lx, hx]);
  }
  const rows = Math.max(1, inked.length);
  g.save(); g.globalCompositeOperation = 'destination-in';
  const m = canvas(W, H); m.g.fillStyle = '#fff';
  inked.forEach(([ry, lx, hx], r) => {
    const f = clamp01((rt * (1 + soft) - r / rows) / soft);
    if (f > 0) m.g.fillRect(0, ry - 1, lx + f * (hx - lx + 4), p + 1.5);
  });
  g.drawImage(m.cv, 0, 0);
  g.restore();
}

/** The HTML tool's paper: base colour, low mottle, fine grain, soft vignette. */
/** The HTML tool's paper with its five-octave mottle: @field/cascade-kit/paper
 *  (the old copy is in _archive/nodes/social-layout/index.ts). */
function paper(g: Ctx, W: number, H: number, colour: string, grain: number) {
  const img = g.createImageData(W, H);
  paperPixels(img.data as Uint8ClampedArray, W, H, { colour, grain, octaves: 5 });
  g.putImageData(img, 0, 0);
}
