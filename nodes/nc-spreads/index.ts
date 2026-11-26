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
  icon: 'BookOpen',
  runsOn: 'server',
  inputs: {},
  outputs: { image: { kind: 'data', type: 'image' } },
  props: {
    width: { type: 'int', default: 540, label: 'Tape width = frame width (px)' },
    edge: { type: 'float', default: 0.18, label: 'Page-edge band (× spread height)' },
    seed: { type: 'int', default: 7, label: 'Seed' },
    out: { type: 'string', default: '', label: 'Output (default renders/nc-smear/_work/tape-<width>.png)' },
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
