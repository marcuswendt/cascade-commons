// nc-flip-spreads — the curated run of real New Conditions Vol 1 spreads for the book flip.
// Source: the Figma "MW Preview" export (37 frames, 1920×1080, same order as the printed v4 PDF);
// each frame shows the spread on a grey card, so the spread (or the single cover page) is cropped
// out and written to renders/page-nc-flip/spreads/. Cached: a crop already on disk is reused.
//
// PRIVACY (hard rule, Marcus 12 Nov 2026): spreads 21, 23 and 25 (Cloud Observatory: body readings,
// sleep figures, a home-area caption, a family mention) never enter this node's output. Asking for
// one fails the cook rather than silently dropping it.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { abs, canvas, exists, loadImage, savePng } from '../../lib/plotter-kit';
import { PRIVATE_SPREADS, type SpreadSet } from '../../lib/nc-flip';

export const definition = {
  apiVersion: 1,
  label: 'NC Flip: Spreads',
  description: 'Crops the chosen New Conditions Vol 1 spreads out of the Figma export or v4 PDF pages for the book flip, caching the crops. Private spreads 21, 23 and 25 are refused.',
  category: 'project',
  tags: ['nc', 'flip', 'spreads', 'crop'],
  icon: 'BookOpen',
  runsOn: 'server',
  inputs: {},
  outputs: { spreads: { kind: 'data', type: 'object', description: 'Spread set: page files in flip order with cover flags and titles, total count and page size in cm.' } },
  props: {
    source: { type: 'string', default: '/Users/marcus/Documents/Substrate/Work/Projects/New Conditions/source-files/figma/419 Human First/59 MW Preview', label: 'Figma spread export folder', description: 'Folder of the Figma spread export (1920×1080 frames); also used for the cover and titles.' },
    picks: { type: 'string', default: '0,1,3,4,6,8,13,14,16,18,20', label: 'Spreads in flip order (index numbers; 0 = cover)', description: 'Comma-separated spread indexes in flip order, 0 = cover; private spreads fail the cook.' },
    total: { type: 'int', default: 37, label: 'Spreads in the whole book', description: 'Number of spreads in the whole book; the last one is treated as the back cover.' },
    crop: { type: 'string', default: '326,119,1268,842', label: 'Spread rect in a frame (x,y,w,h)', description: 'Spread rectangle inside a Figma frame as "x,y,w,h" px; also sets the texture size.' },
    coverCrop: { type: 'string', default: '645,119,630,842', label: 'Cover page rect (x,y,w,h)', description: 'Cover page rectangle inside a Figma frame as "x,y,w,h" px.' },
    pageW: { type: 'float', default: 18.8, label: 'Page width (cm)', description: 'Physical page width in cm.' },
    pageH: { type: 'float', default: 25, label: 'Page height (cm)', description: 'Physical page height in cm.' },
    pdfPages: { type: 'string', default: '/Users/marcus/Documents/Substrate/Work/Projects/New Conditions/source-files/pdf/2026-11-11 v4 pages', label: 'v4 PDF page folder (p-NN.png = spread NN-1); empty uses the Figma export', description: 'Folder of v4 PDF page PNGs (p-NN.png is spread NN-1) used for inner spreads; empty uses the Figma export.' },
    out: { type: 'string', default: 'renders/page-nc-flip/spreads-v4', label: 'Crop folder', description: 'Folder the cached crops are written to; an existing crop is reused.' },
  },
} as const satisfies NodeDefinition;

function fileFor(dir: string, idx: number): string {
  const files = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.png') && !/src\.png$/i.test(f));
  if (idx === 0) return 'Cover.png';
  if (idx === 1) return '1.png';
  const f = files.find((n) => n.startsWith(`${String(idx).padStart(2, '0')} `));
  if (!f) throw new Error(`nc-flip-spreads: no export for spread ${idx}`);
  return f;
}

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const picks = String(P.picks).split(',').map((s) => parseInt(s.trim(), 10)).filter((n) => Number.isFinite(n));
  const bad = picks.filter((n) => PRIVATE_SPREADS.includes(n));
  if (bad.length) throw new Error(`nc-flip-spreads: spreads ${bad.join(', ')} are private (Cloud Observatory personal data) and never used`);
  const rect = (s: string) => String(s).split(',').map((v) => parseInt(v, 10));
  const set: SpreadSet = { pages: [], total: P.total, pageW: P.pageW, pageH: P.pageH };
  const usePdf = String(P.pdfPages || '').trim() !== '';
  for (const idx of picks) {
    const name = fileFor(P.source, idx);
    const cover = idx === 0 || idx === P.total - 1;
    const title = name.replace(/\.png$/i, '').replace(/^\d+ /, '');
    const rel = `${P.out}/${String(idx).padStart(2, '0')}.png`;
    if (!exists(rel)) {
      const [x, y, w, h] = rect(cover ? P.coverCrop : P.crop);
      const { cv, g } = canvas(w, h);
      if (usePdf && idx !== 0) {
        // (The v4 PDF is the inner book only: its page 1 is blank, so the cover stays the Figma foil render.)
        // v4 print PDF: page idx+1 is spread idx, already trimmed; scale to the same texture size.
        const pdfFile = join(P.pdfPages, `p-${String(idx + 1).padStart(2, '0')}.png`);
        if (!existsSync(pdfFile)) throw new Error(`nc-flip-spreads: no v4 PDF page for spread ${idx} (${pdfFile})`);
        g.drawImage(await loadImage(pdfFile), 0, 0, w, h);
      } else {
        g.drawImage(await loadImage(join(P.source, name)), x, y, w, h, 0, 0, w, h);
      }
      savePng(cv, rel);
    }
    set.pages.push({ idx, file: abs(rel), cover, title });
  }
  context.outputs.spreads.set(set);
}
