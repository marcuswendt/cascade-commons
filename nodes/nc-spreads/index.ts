// nc-spreads — the eight New Conditions Vol 1 spreads as one vertical tape, printed the way the book is:
// two plates (silver and black) with tints, overprint and knockout on white stock, and between each
// spread a band of page edges (one hairline per sheet). Tape order is top 08 … bottom 01, so a tape
// that scrolls downward reads the book 01 → 08. Real plotter scans for 02, 03, 04, 05; drawn
// stand-ins (pixel-stepped like the plotter output) for 01, 06, 07, 08 until their vectors exist.
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { C, asset, canvas, savePng } from '../../lib/plotter-kit';
import { pageEdges, spread } from '../../lib/nc-smear-kit';

export const definition = {
  apiVersion: 1,
  label: 'NC Spreads Tape',
  description: 'Renders the eight New Conditions Vol 1 spreads as one vertical tape, printed in silver and black with page-edge bands between spreads.',
  category: 'project',
  tags: ['nc', 'spreads', 'tape', 'print'],
  icon: 'BookOpen',
  runsOn: 'server',
  inputs: {},
  outputs: { image: { kind: 'data', type: 'image', description: 'The tape PNG, spread 08 at the top and 01 at the bottom.' } },
  props: {
    width: { type: 'int', default: 540, label: 'Tape width = frame width (px)', description: 'Tape width in px (minimum 64); each spread is 36:25.' },
    edge: { type: 'float', default: 0.18, label: 'Page-edge band (× spread height)', description: 'Height of the page-edge band between spreads, as a fraction of spread height.' },
    seed: { type: 'int', default: 7, label: 'Seed', description: 'Random seed for the page-edge hairlines.' },
    out: { type: 'string', default: '', label: 'Output (default renders/nc-smear/_work/tape-<width>.png)', description: 'Output PNG path; empty uses renders/nc-smear/_work/tape-<width>.png.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const W = Math.max(64, P.width);
  const Hs = Math.round((W * 25) / 36);
  const E = Math.round(Hs * P.edge);
  const S = Hs + E;
  const out = P.out || `renders/nc-smear/_work/tape-${W}.png`;
  const display = await asset(['https://new-conditions.io/fonts/HelveticaNowDisplay-Md.otf'], 'display.otf');
  if (display && !C.GlobalFonts.has('NC Display')) C.GlobalFonts.registerFromPath(display, 'NC Display');
  const font = display ? '"NC Display"' : '"Helvetica Neue", Helvetica';

  const { cv, g } = canvas(W, S * 8);
  for (let i = 0; i < 8; i++) {
    const top = (7 - i) * S; // 08 at the top
    pageEdges(g, W, top + Hs, E, P.seed + i);
    await spread(g, i, 0, top, W, Hs, font);
  }
  context.outputs.image.set(savePng(cv, out) as ImageRef);
}
