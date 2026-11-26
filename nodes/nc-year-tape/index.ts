// nc-year-tape — the New Conditions year as one vertical tape for the Edge Smear hero (6 Nov brief
// update: a year of research growing into the book). Play order, bottom of the tape first:
//   an empty sheet (Nov 2025) → 22 fortnightly research boards (Dec 2025 → Sep 2026) → the 8 spreads →
//   the cover. Each board is a sheet of research files plotted in ink: early on scattered, black and
//   silver, after the spark; then each article's topic starts and takes its pen colour, and the files
//   drift into the eight places they will hold in the book. Every board also carries the boards before
//   it as silver tint layers underneath, so the sheet thickens through the year (Marcus's layer stack).
// Writes <out>.json beside the tape: the play schedule edge-smear reads (segment rows, frames, hold).
// Counts are placeholders (≈1,000 files) until data/nc-timeline.json lands; pass its path in `timeline`.
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { C, abs, asset, canvas, hash1, loadImage, savePng } from '../../lib/plotter-kit';
import { BLACK, PAPER, PEN_RGB, SILVER, css, pageEdges, scanInk, spread, stepped, tint } from '../../lib/nc-smear-kit';
import { SCANS, START, fromTimeline, items, label } from '../../lib/nc-year-kit';

export const definition = {
  apiVersion: 1,
  label: 'NC Year Tape',
  description: 'Renders the New Conditions research year as one vertical tape of fortnightly boards, the eight spreads and the cover, plus a JSON play schedule for Edge Smear.',
  category: 'project',
  tags: ['nc', 'tape', 'year', 'smear'],
  icon: 'Layers',
  runsOn: 'server',
  inputs: {},
  outputs: { image: { kind: 'data', type: 'image', description: 'The tape PNG; its play schedule is written beside it as <file>.json.' } },
  props: {
    width: { type: 'int', default: 540, label: 'Tape width = frame width (px)', description: 'Tape width in px (minimum 64), equal to the film frame width.' },
    format: { type: 'string', control: 'select', options: ['9:16', '4:5'], default: '9:16', label: 'Format (sets board height)', description: 'Film frame format; sets the research board height.' },
    scanAt: { type: 'float', default: 0.66, label: 'Scan line height (must match edge-smear)', description: 'Scan line height as a 0..1 fraction of the frame; must match Edge Smear.' },
    counts: { type: 'string', default: '3,38,52,47,40,35,44,50,46,38,30,34,42,48,55,60,58,62,66,64,58,52', label: 'Files per fortnight (placeholder)', description: 'Comma-separated research file counts, one per fortnightly board (placeholder data).' },
    timeline: { type: 'string', default: '', label: 'nc-timeline.json (overrides counts when present)', description: 'Path to nc-timeline.json; when the file exists its counts replace Counts.' },
    ghosts: { type: 'int', default: 8, label: 'Earlier boards shown underneath', description: 'How many earlier boards show through as silver tint under each board.' },
    boardFrames: { type: 'int', default: 6, label: 'Frames per research board', description: 'Frames each research board plays for in the schedule.' },
    spreadFrames: { type: 'int', default: 14, label: 'Frames per spread', description: 'Frames each spread plays for in the schedule.' },
    coverFrames: { type: 'int', default: 42, label: 'Frames on the cover', description: 'Frames the cover plays for in the schedule.' },
    seed: { type: 'int', default: 11, label: 'Seed', description: 'Random seed for file placement and page-edge hairlines.' },
    out: { type: 'string', default: '', label: 'Output (default renders/nc-smear/_work/year-<format>-<width>.png)', description: 'Output PNG path; empty uses renders/nc-smear/_work/year-<format>-<width>.png.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const W = Math.max(64, P.width);
  const FH = Math.round(P.format === '4:5' ? (W * 5) / 4 : (W * 16) / 9);
  const ys = Math.round(FH * P.scanAt);
  const BCUT = 0.86, HB = Math.round(ys / BCUT) + 6, EB = Math.round(W * 0.07);
  const HS = Math.round((W * 25) / 36), ES = Math.round(HS * 0.18);
  const cell = Math.max(2, Math.round(W / 270));
  const out = P.out || `renders/nc-smear/_work/year-${P.format.replace(':', 'x')}-${W}.png`;

  let counts = P.counts.split(',').map((s) => Math.max(0, parseInt(s.trim(), 10) || 0));
  if (P.timeline && existsSync(abs(P.timeline))) counts = fromTimeline(JSON.parse(readFileSync(abs(P.timeline), 'utf8')), counts.length) ?? counts;
  const NB = counts.length;

  const display = await asset(['https://new-conditions.io/fonts/HelveticaNowDisplay-Md.otf'], 'display.otf');
  if (display && !C.GlobalFonts.has('NC Display')) C.GlobalFonts.registerFromPath(display, 'NC Display');
  const font = display ? '"NC Display"' : '"Helvetica Neue", Helvetica';
  const masks = await Promise.all(SCANS.map((s) => { const f = abs(`renders/nc-smear/_assets/${s}.png`); return existsSync(f) ? scanInk(f, BLACK, W, W, 'cover') : null; }));
  const cover = existsSync(abs('renders/nc-smear/_assets/cover.png')) ? await loadImage('renders/nc-smear/_assets/cover.png') : null;

  // the play schedule (bottom of tape first)
  type Seg = { kind: 'blank' | 'board' | 'spread' | 'cover'; i: number; h: number; e: number; frames: number; hold: number; cut: number; pen: number; top?: number };
  const segs: Seg[] = [{ kind: 'blank', i: -1, h: HB, e: EB, frames: 14, hold: 0.7, cut: BCUT, pen: -1 }];
  for (let j = 0; j < NB; j++) {
    const act = START.map((s, k) => [s, k]).filter(([s]) => s <= j).sort((a, b) => b[0] - a[0]);
    segs.push({ kind: 'board', i: j, h: HB, e: EB, frames: P.boardFrames, hold: 0.35, cut: BCUT, pen: act.length ? act[0][1] : -1 });
  }
  for (let k = 0; k < 8; k++) segs.push({ kind: 'spread', i: k, h: HS, e: ES, frames: P.spreadFrames, hold: 0.55, cut: 0.8, pen: k });
  const cw = Math.round(W * 0.84), ch = cover ? Math.round((cw * cover.height) / cover.width) : Math.round(cw * 1.39);
  const ctop = Math.round(W * 0.09);
  segs.push({ kind: 'cover', i: 0, h: ctop + ch + Math.round(W * 0.05), e: EB, frames: P.coverFrames, hold: 0.8, cut: (ctop + ch * 0.8) / (ctop + ch + Math.round(W * 0.05)), pen: -1 });

  const L = segs.reduce((a, s) => a + s.h + s.e, 0);
  const { cv, g } = canvas(W, L);
  g.fillStyle = css(PAPER); g.fillRect(0, 0, W, L);
  let y = 0;
  for (let k = segs.length - 1; k >= 0; k--) { segs[k].top = y; y += segs[k].h + segs[k].e; }

  const small = (txt: string, x: number, yy: number, colour: [number, number, number], align: 'left' | 'right' = 'left') => {
    g.fillStyle = css(colour); g.font = `500 ${Math.max(7, W * 0.019)}px ${font}`; g.textBaseline = 'top'; g.textAlign = align; g.fillText(txt, x, yy);
  };
  const snap = (v: number) => Math.round(v / cell) * cell;

  for (const s of segs) {
    const top = s.top!;
    pageEdges(g, W, top + s.h, s.e, P.seed + top);
    if (s.kind === 'spread') { await spread(g, s.i, 0, top, W, s.h, font); continue; }
    g.save(); g.translate(0, top); g.beginPath(); g.rect(0, 0, W, s.h); g.clip();
    g.fillStyle = css(PAPER); g.fillRect(0, 0, W, s.h);
    const m = W * 0.05;
    if (s.kind === 'blank') {
      small('Nov 2025', m, m * 0.7, BLACK);
    } else if (s.kind === 'cover') {
      if (cover) g.drawImage(cover, Math.round((W - cw) / 2), ctop, cw, ch);
      small('Nov 2026', m, m * 0.7, BLACK);
    } else {
      const j = s.i;
      // the layers underneath: earlier boards' files as silver tint, older ones paler
      for (let p = Math.max(0, j - P.ghosts); p < j; p++) {
        const age = (j - p) / (P.ghosts + 1);
        g.fillStyle = css(tint(0.2 * (1 - age) + 0.05));
        for (const it of items(p, counts[p], NB, P.seed)) {
          if (it.s * 7.13 % 1 > 0.4) continue; // only some files of each layer show through
          const x0 = snap(it.x * W), y0 = snap(it.y * s.h);
          g.fillRect(x0, y0, Math.max(cell, snap(it.w * W)), Math.max(cell, snap(it.h * s.h * (it.type === 0 ? 0.25 : 1))));
        }
      }
      if (j === 0) { // the spark: a stepped burst, the only thing on the sheet
        g.drawImage(stepped(W, s.h, cell, PEN_RGB[0] as [number, number, number], (c, w, h) => {
          c.lineWidth = 1.1;
          for (let k = 0; k < 28; k++) { const a = (k / 28) * Math.PI * 2 + hash1(k) * 0.2, r0 = h * 0.012, r1 = h * (0.03 + 0.05 * hash1(k * 3.3)); c.beginPath(); c.moveTo(w * 0.5 + Math.cos(a) * r0, h * 0.62 + Math.sin(a) * r0); c.lineTo(w * 0.5 + Math.cos(a) * r1, h * 0.62 + Math.sin(a) * r1); c.stroke(); }
        }), 0, 0);
      }
      g.globalCompositeOperation = 'multiply'; // ink overprints ink
      for (const it of items(j, counts[j], NB, P.seed)) {
        const iw = Math.max(cell * 2, snap(it.w * W)), ih = Math.max(cell * 2, snap(it.h * s.h));
        const x0 = snap(it.x * W), y0 = snap(it.y * s.h);
        const col = (it.art >= 0 ? PEN_RGB[it.art] : it.s > 0.45 ? BLACK : SILVER) as [number, number, number];
        switch (it.type) {
          case 0: { // a note: lines of set type as solid bars
            g.fillStyle = css(it.art >= 0 && it.s > 0.5 ? col : BLACK);
            for (let r = 0; r * cell * 2.5 < ih; r++) { const lw = iw * (0.45 + 0.55 * hash1(r * 3.1 + it.s * 99)); g.fillRect(x0, y0 + snap(r * cell * 2.5), snap(lw), cell); }
            break;
          }
          case 1: case 2: { // a plotter drawing, cropped from one of the four scans, in the topic's pen
            const mk = masks[Math.floor(it.s * 4)];
            if (!mk) break;
            const t = canvas(iw, ih);
            t.g.drawImage(mk, Math.floor(hash1(it.s * 7) * (W - iw)), Math.floor(hash1(it.s * 13) * (W - ih)), iw, ih, 0, 0, iw, ih);
            t.g.globalCompositeOperation = 'source-in'; t.g.fillStyle = css(col); t.g.fillRect(0, 0, iw, ih);
            g.drawImage(t.cv, x0, y0);
            break;
          }
          case 3: { // rings
            g.drawImage(stepped(iw, ih, cell, col, (c, w, h) => { c.lineWidth = 1; for (let r = 2; r < Math.max(w, h) * 0.7; r += 2.4) { c.beginPath(); c.arc(w * 0.5, h * 0.5, r, 0, Math.PI * 2); c.stroke(); } }), x0, y0);
            break;
          }
          case 4: { // waves
            g.drawImage(stepped(iw, ih, cell, col, (c, w, h) => { c.lineWidth = 1; for (let k = 2; k < h; k += 3) { c.beginPath(); for (let x = 0; x <= w; x++) { const yy = k + Math.sin(x * 0.3 + k * 0.5 + it.s * 9) * 1.4; x ? c.lineTo(x, yy) : c.moveTo(x, yy); } c.stroke(); } }), x0, y0);
            break;
          }
          default: { // a solid block or tint swatch
            g.fillStyle = css(it.art >= 0 ? col : tint(0.25 + 0.75 * it.s));
            g.fillRect(x0, y0, Math.max(cell, snap(iw * 0.6)), Math.max(cell, snap(ih * 0.3)));
          }
        }
      }
      g.globalCompositeOperation = 'source-over';
      small(label(j), m, m * 0.7, BLACK);
    }
    small('New Conditions', W - m, m * 0.7, SILVER, 'right');
    g.restore();
  }

  const ref = savePng(cv, out);
  writeFileSync(abs(out) + '.json', JSON.stringify({ length: L, segments: segs.map((s) => ({ top: s.top, h: s.h, frames: s.frames, hold: s.hold, cut: s.cut, pen: s.pen, kind: s.kind })) }));
  context.outputs.image.set(ref as ImageRef);
}

