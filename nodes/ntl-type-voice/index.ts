// ntl-type-voice — "Typography: Street voice" for the NTL pitch (P371, 16 Nov 2026). A copy system first,
// a look second: deadpan shopkeeper lines (lines.ts, PLACEHOLDERS) lettered by hand on three street
// carriers, an A-board (marker caps, after the "Eat soup!" board), a lightbox (spray, after the Blue
// Oyster Bar sign) and a fly-poster (woodtype boxing bill), with the line cycling. Jack's messaging
// framework: the lines are plain text, so any other look can carry them too.
// Canvas 2D, not WebGL: flat paint needs no GPU, so this one renders headless, frames and all.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { registerFont, surface, writeImage } from 'cascade/image';
import { readFileSync } from 'node:fs';
import { asset } from '../../lib/plotter-kit';
import { BOARDS, drawBoard, type Board, type Fonts } from './draw';
import { LINES } from './lines';

export const definition = {
  apiVersion: 1,
  label: 'NTL Type: Street voice',
  icon: 'Type',
  runsOn: 'server',
  capabilities: ['assets'],
  inputs: {},
  outputs: { image: { kind: 'data', type: 'image' } },
  props: {
    board: { type: 'string', control: 'select', options: ['all', 'aboard', 'lightbox', 'flyposter'], default: 'all', label: 'Carrier (all = the three side by side)' },
    line: { type: 'int', default: -1, label: 'Line (0-11; -1 = cycle with the frame)' },
    lines: { type: 'string', default: '', label: 'Own lines, one per row, "/" breaks (empty = the placeholder set)' },
    hold: { type: 'float', default: 2.4, label: 'Seconds per line' },
    perBoard: { type: 'int', default: 4, label: 'Lines per carrier in "all" (loop = perBoard x hold)' },
    width: { type: 'int', default: 960, label: 'Width (960 = 50% of 1920)' },
    height: { type: 'int', default: 540, label: 'Height' },
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F)' },
    fps: { type: 'float', default: 25, label: 'Frames per second' },
  },
} as const satisfies NodeDefinition;

/** Placeholder faces: Permanent Marker and Anton (OFL, fetched once into renders/), else the Mac's own Marker Felt and Impact. */
async function fonts(): Promise<Fonts> {
  const gf = 'https://github.com/google/fonts/raw/main';
  const load = async (url: string, file: string, name: string) => {
    const path = await asset([url], file);
    if (!path) return false;
    await registerFont(name, new Uint8Array(readFileSync(path)));
    return true;
  };
  const marker = await load(`${gf}/apache/permanentmarker/PermanentMarker-Regular.ttf`, '../../ntl-type-voice/_assets/PermanentMarker.ttf', 'Voice Marker');
  const poster = await load(`${gf}/ofl/anton/Anton-Regular.ttf`, '../../ntl-type-voice/_assets/Anton.ttf', 'Voice Poster');
  return {
    marker: marker ? '"Voice Marker"' : '"Marker Felt", "Chalkboard SE", sans-serif',
    poster: poster ? '"Voice Poster"' : 'Impact, "Arial Black", sans-serif',
  };
}

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const F = await fonts();
  const W = Math.max(64, P.width), H = Math.max(64, P.height);
  const lines = P.lines.trim() ? P.lines.split('\n').map((l) => l.trim()).filter(Boolean) : LINES;
  const t = (P.frame - 1) / Math.max(1, P.fps);
  const hold = Math.max(0.2, P.hold);
  const out = surface(W, H);
  const g = out.context;
  // which line a carrier shows and how far through it is; carriers are staggered by a third of a slot
  const at = (k: number, base: number) => {
    if (P.line >= 0) return { idx: P.line + base, p: 0.6 };
    const u = t / hold + k / 3, n = Math.floor(u);
    const per = Math.max(1, P.perBoard);
    return { idx: base + (((n % per) + per) % per), p: u - n };
  };
  if (P.board === 'all') {
    const pw = Math.round(W / 3);
    BOARDS.forEach((b, k) => {
      const { idx, p } = at(k, P.line >= 0 ? k * 4 : k * Math.max(1, P.perBoard));
      g.save();
      g.beginPath(); g.rect(k * pw, 0, k === 2 ? W - 2 * pw : pw, H); g.clip();
      g.translate(k * pw, 0);
      drawBoard(g, b, k === 2 ? W - 2 * pw : pw, H, lines, idx, p, F);
      g.restore();
    });
    // hard gutters: the carriers stay three distinct things
    g.fillStyle = 'rgb(18,18,20)';
    g.fillRect(pw - 2, 0, 4, H);
    g.fillRect(2 * pw - 2, 0, 4, H);
  } else {
    const { idx, p } = at(0, 0);
    drawBoard(g, P.board as Board, W, H, lines, idx, p, F);
  }
  context.outputs.image.set(await writeImage(context, out.canvas, `${context.nodeId}.png`));
}
