// ntl-type-stretch — "Typography: Stretch the city" for the NTL pitch (P371, 16 Nov 2026), after DIA's Nike
// Statement House (2017): stacked full-bleed rows, each cut into thin horizontal slices that scale sideways
// one by one (a rolling shutter), so edges shear into stripes, on a sport rhythm.
// v3: rows are tickers of the London graphics library (the P371 repo's graphics/, read in place through its
// manifest.json, never edited): sign lines cut automatically, whole signs, strip-lights, objects, tags, heraldry,
// shopfront and street tiles. Each slice swaps to the row's next content at the peak of its stretch. Anything
// licensed `reference` and every `sheet` is skipped, and two names that may match real shops are held back.
// Without a library path it falls back to the six invented signs in nodes/ntl-twist/signs.
// The engine (engine.js) is WebGL2 and shared word for word with the live sketch pad artifact ntl-stretch.html.
// Headless `cascade run` has no WebGL2 yet and fails with a clear message.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { surface, writeImage } from 'cascade/image';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { C, abs } from '../../lib/plotter-kit';
// @ts-ignore plain JS engine shared with the artifact
import { createStretchEngine, stripGround, HOLD } from './engine.js';

const FALLBACK = ['cinema', 'empire', 'goldas', 'kembles', 'kove', 'kravo'];

export const definition = {
  apiVersion: 1,
  label: 'NTL Type Stretch (GPU)',
  description: 'Renders one frame of stacked full-bleed rows of signs or type, sliced into strips that stretch sideways in a rolling shutter on a sport rhythm. Needs WebGL2 (Studio or the exported editor), so it fails in headless runs; free.',
  category: 'project',
  tags: ['ntl', 'typography', 'stretch', 'ticker'],
  icon: 'Type',
  runsOn: 'portable',
  inputs: {},
  outputs: { image: { kind: 'data', type: 'image', description: 'The rendered frame as a PNG.' } },
  props: {
    mode: { type: 'string', control: 'select', options: ['library', 'signs', 'type', 'mix'], default: 'library', label: 'Rows (library = the whole Mare Street graphics library)', description: 'What fills the rows: the graphics library, signs only, type, or a mix.' },
    library: { type: 'string', default: '', label: 'Path to a P371 graphics/ checkout (has manifest.json); empty = the six ntl-twist signs', description: 'Folder of a P371 graphics checkout with manifest.json; empty uses the six NTL Twist signs.' },
    rhythm: { type: 'string', control: 'select', options: ['sprint', 'intervals', 'cadence', 'still'], default: 'sprint', label: 'Rhythm of the stretch point', description: 'Timing pattern that drives the stretch.' },
    palette: { type: 'int', default: 2, label: 'Palette (0 Mono, 1 Volt, 2 Own colours, 3 Tube, 4 Pitch white, 5 Track orange)', description: 'Palette index 0..5 (Mono, Volt, own colours, Tube, Pitch white, Track orange).' },
    rows: { type: 'int', default: 8, label: 'Rows (1..16)', description: 'Number of stacked rows, 1..16.' },
    variety: { type: 'int', default: 4, label: 'Contents per row per loop (loop = period x variety)', description: 'Different contents each row shows per loop; the loop lasts period x variety.' },
    include: { type: 'string', default: 'lines,signs,objects,tags,tiles', label: 'Library parts to draw from, comma list of lines, signs, objects, tags, tiles', description: 'Comma list of library parts to draw from: lines, signs, objects, tags, tiles.' },
    gap: { type: 'float', default: 0.45, label: 'Gap between pieces in a row (row heights)', description: 'Gap between pieces in a row, in row heights.' },
    rowGap: { type: 'float', default: 0, label: 'Gap between rows (share of each row, 0..0.9)', description: 'Gap between rows as a share of each row, 0..0.9.' },
    twist: { type: 'string', control: 'select', options: ['off', 'snap', 'sine'], default: 'snap', label: 'Twist (from Typography: Twist): snap = a half-turn each period revealing the next content; sine = a travelling twist wave', description: 'Strip twist: off, snap (a half-turn each period) or sine (a travelling wave).' },
    surface: { type: 'string', control: 'select', options: ['print', 'chrome'], default: 'chrome', label: 'Surface of the solid strips', description: 'Surface of the solid strips when twisting: print or chrome.' },
    twistAt: { type: 'float', default: 0.72, label: 'Snap start (period fraction; 0.72 = after the sprint lets go)', description: 'When the snap twist starts, as a fraction of the period.' },
    twistDur: { type: 'float', default: 0.2, label: 'Snap half-turn length (period fraction)', description: 'Length of the snap half-turn as a fraction of the period.' },
    twistLag: { type: 'float', default: 0.15, label: 'Snap domino delay along the row (period fraction)', description: 'Domino delay of the snap along the row, as a fraction of the period.' },
    twistAmt: { type: 'float', default: 0.6, label: 'Sine twist amount (1 = ±90°)', description: 'Sine twist amount; 1 is plus or minus 90 degrees.' },
    twistFreq: { type: 'float', default: 1, label: 'Sine waves across the screen', description: 'Number of sine twist waves across the screen.' },
    depth: { type: 'float', default: 0.2, label: 'Solid depth (row heights)', description: 'Depth of the solid strips in row heights.' },
    gloss: { type: 'float', default: 1, label: 'Chrome gloss', description: 'Gloss of the chrome surface 0..1.' },
    text: { type: 'string', default: 'LONDON|never still|RUN THE CITY|Mare Street|HACKNEY|on its toes|E8|KEEP MOVING', label: 'Words for type rows, a bar between', description: 'Words for type rows, separated by |.' },
    amount: { type: 'float', default: 1, label: 'How far a sprint pulls the stretch (0..1)', description: 'How far a sprint pulls the stretch, 0..1.' },
    stagger: { type: 'float', default: 0.17, label: 'Stagger between rows (period fraction)', description: 'Timing offset between rows as a fraction of the period.' },
    speed: { type: 'float', default: 1, label: 'Scroll speed (rounded to whole laps per period)', description: 'Scroll speed, rounded to whole laps per period so it loops.' },
    surge: { type: 'float', default: 0.7, label: 'Surge, how much a row speeds up in a sprint (0..1)', description: 'How much a row speeds up during a sprint, 0..1.' },
    stretch: { type: 'float', default: 1, label: 'Stretch, scales each row\'s peak (rows peak at 1.6x..10x)', description: 'Scales each row\'s peak stretch (rows peak between 1.6x and 10x).' },
    shutter: { type: 'float', default: 0.2, label: 'Shutter, delay from the first slice to the last (period fraction)', description: 'Rolling-shutter delay from first slice to last, as a fraction of the period.' },
    slice: { type: 'float', default: 7, label: 'Slice height (px at 1080)', description: 'Slice height in pixels at 1080 high.' },
    fray: { type: 'float', default: 0.5, label: 'Fray, slice-to-slice jitter', description: 'Random jitter between neighbouring slices.' },
    flip: { type: 'float', default: 0.25, label: 'Share of rows anchored on the right', description: 'Share of rows that stretch from the right edge.' },
    crop: { type: 'float', default: 1, label: 'Crop rows tighter (0..1)', description: 'How tightly row contents are cropped, 0..1.' },
    fade: { type: 'float', default: 0, label: 'Fade the stretch toward the edge', description: 'Fades the stretched tail toward the edge.' },
    tailMix: { type: 'float', default: 1, label: 'Tail colour blend (OKLab)', description: 'Colour blend along the stretched tail, in OKLab.' },
    grain: { type: 'float', default: 0.2, label: 'Grain', description: 'Film grain amount 0..1.' },
    aa: { type: 'int', default: 1, label: 'Supersampling (1 = 4 samples a pixel)', description: 'Antialiasing level; 1 takes 4 samples a pixel.' },
    period: { type: 'float', default: 4, label: 'Sprint period (s)', description: 'Length of one sprint cycle in seconds.' },
    seed: { type: 'int', default: 1, label: 'Seed', description: 'Random seed for row contents and jitter.' },
    width: { type: 'int', default: 960, label: 'Width (960 = 50% of 1920)', description: 'Output width in pixels (minimum 16).' },
    height: { type: 'int', default: 540, label: 'Height', description: 'Output height in pixels (minimum 16).' },
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F)', description: 'Frame number to render, 1-based; drive with $F.' },
    fps: { type: 'float', default: 25, label: 'Frames per second', description: 'Frame rate used to turn frame into time.' },
  },
} as const satisfies NodeDefinition;

type Src = { name: string; type: string; file: string; img: unknown; onBlack: boolean };

async function loadLibrary(dir: string): Promise<Src[]> {
  const man = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const out: Src[] = [];
  for (const a of man.assets as { name: string; type: string; files: string[]; licence: string }[]) {
    if (a.licence === 'reference' || a.type === 'sheet') continue;
    const svgs = a.files.filter((f) => f.endsWith('.svg'));
    if (svgs.length) {
      for (const f of svgs) {
        if (HOLD.includes(a.name) && !f.includes('.striplight')) continue;
        const svg = stripGround(readFileSync(join(dir, f), 'utf8'));
        out.push({ name: a.name, type: a.type, file: f, img: await C.loadImage(Buffer.from(svg)), onBlack: false });
      }
    } else {
      // PNG-only tiles are light drawn on black: the engine turns brightness into alpha
      const f = a.files.find((x) => x.endsWith('.png') && !/\.(v1|v2|tile)\.png$/.test(x));
      if (f && !HOLD.includes(a.name)) out.push({ name: a.name, type: a.type, file: f, img: await C.loadImage(readFileSync(join(dir, f))), onBlack: true });
    }
  }
  return out;
}

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const W = Math.max(16, P.width), H = Math.max(16, P.height);
  const gpu = surface(W, H).canvas;
  const engine = createStretchEngine(gpu, { makeCanvas: (w: number, h: number) => surface(w, h).canvas });
  if (!engine) throw new Error('ntl-type-stretch renders on the GPU (WebGL2): open it in Studio or the exported editor; headless cascade run has no WebGL2 yet');
  let srcs: Src[];
  if (P.library && existsSync(join(P.library, 'manifest.json'))) srcs = await loadLibrary(P.library);
  else {
    srcs = [];
    for (const s of FALLBACK) {
      const svg = readFileSync(abs(`nodes/ntl-twist/signs/${s}.svg`), 'utf8');
      srcs.push({ name: s, type: s === 'kove' || s === 'kravo' ? 'tag' : 'sign', file: s, img: await C.loadImage(Buffer.from(stripGround(svg))), onBlack: false });
    }
  }
  engine.setLibrary(srcs);
  engine.render({ ...P, W, H }, (P.frame - 1) / Math.max(1, P.fps));
  const out = surface(W, H);
  out.context.drawImage(gpu, 0, 0);
  context.outputs.image.set(await writeImage(context, out.canvas, `${context.nodeId}.png`));
}
