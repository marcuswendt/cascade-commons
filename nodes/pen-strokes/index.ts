// pen-strokes — vector pen work drawn as a pen would: a compass rose, paths from a centre, growth rings,
// or single-stroke type. Output is a transparent ink layer (feed it to pen-paper for the sheet).
// Even line weight, strokes overlap darker, a small pool where the pen lands and lifts, and the same
// draw-on timeline as the plotter node: strokes are drawn in order, the last one part-way.
// Credit: the scanline / outline / quadtree marks are Jack Grafton's HTML plotter tool (nodes/plotter);
// the single-stroke Helvetica is from Daan Rongen's Portrait Plotter (field/419-New-Conditions-Portrait-Plotter).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { readBytes, surface, writeImage } from 'cascade/image';
import { clamp01, ease, hex, type Ctx } from '../../lib/plotter-pure';
import { circle, compass, parseFont, rays, rings, strokeLength, textWidth, writeText, type Glyph, type Stroke } from '../../lib/pen-geometry';

export const definition = {
  apiVersion: 1,
  label: 'Pen Strokes',
  description: 'Draws vector pen work (compass rose, wandering rays, growth rings or single-stroke text) as a transparent ink layer, optionally drawing itself on over frames.',
  category: 'generate',
  tags: ['plotter', 'pen', 'compass', 'rings', 'hershey', 'single-stroke', 'draw-on'],
  icon: 'PenTool',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {},
  outputs: { image: { kind: 'data', type: 'image', description: 'The transparent ink layer.' } },
  props: {
    kind: { type: 'string', control: 'select', options: ['compass', 'rays', 'rings', 'text'], default: 'compass', label: 'What the pen draws', description: 'What the pen draws: compass, rays, rings or text.' },
    width: { type: 'int', default: 1080, label: 'Width (px)', description: 'Layer width in pixels.' },
    height: { type: 'int', default: 1350, label: 'Height (px)', description: 'Layer height in pixels.' },
    seed: { type: 'int', default: 7, label: 'Seed', description: 'Random seed for rays and rings.' },
    ink: { type: 'string', default: '#171513', label: 'Pen colour (hex)', description: 'Pen colour as hex.' },
    pen: { type: 'float', default: 2.6, label: 'Pen width (px per 1000)', description: 'Pen line width in pixels per 1000 px of width.' },
    pool: { type: 'float', default: 0.6, label: 'Ink pool where the pen lands and lifts', description: 'Size of the ink pool where the pen lands and lifts (0 = none).' },
    // placement
    centreX: { type: 'float', default: 0.5, label: 'Centre x (0..1)', description: 'Horizontal centre as a fraction of the width (0-1).' },
    centreY: { type: 'float', default: 0.5, label: 'Centre y (0..1)', description: 'Vertical centre as a fraction of the height (0-1).' },
    size: { type: 'float', default: 0.4, label: 'Radius / text cap height (fraction of width)', description: 'Radius, or text cap height, as a fraction of the width.' },
    // compass
    needleDeg: { type: 'float', default: 24, label: 'Compass: needle angle (deg from up)', description: 'Compass needle angle in degrees from up.' },
    hatch: { type: 'int', default: 14, label: 'Compass: hatching lines on the north half', description: 'Number of hatching lines on the compass needle’s north half.' },
    // rays + rings
    count: { type: 'int', default: 64, label: 'Rays / rings: how many', description: 'Number of rays or rings.' },
    inner: { type: 'float', default: 0.04, label: 'Rays / rings: inner radius (fraction of width)', description: 'Inner radius of rays or rings as a fraction of the width.' },
    meander: { type: 'float', default: 1.4, label: 'Rays: how much the paths wander', description: 'How much the ray paths wander (0 = straight).' },
    amp: { type: 'float', default: 0.35, label: 'Rings: wobble', description: 'Wobble of the rings (0 = circles).' },
    // text
    text: { type: 'string', default: 'What lasts?', label: 'Text (\\n for a new line)', description: 'Text to write; \\n starts a new line.' },
    lineGap: { type: 'float', default: 1.5, label: 'Text: line height (x cap)', description: 'Line height as a multiple of the cap height.' },
    tracking: { type: 'float', default: 1.2, label: 'Text: tracking (glyph units)', description: 'Letter spacing in glyph units.' },
    fontFile: { type: 'string', default: 'assets/human-first/hershey-helvetica.json', label: 'Single-stroke font data', description: 'Path of the single-stroke (Hershey) font JSON.' },
    // draw-on
    frame: { type: 'float', default: 0, label: 'Frame (drive with $F)', description: 'Current frame for the draw-on; drive with $F.' },
    start: { type: 'float', default: 0, label: 'Draw starts at frame', description: 'Frame where the drawing starts.' },
    duration: { type: 'float', default: 0, label: 'Draw duration (frames; 0 = finished)', description: 'Frames the drawing takes; 0 shows it finished.' },
    easing: { type: 'string', control: 'select', options: ['linear', 'in-out', 'in', 'out', 'sine'], default: 'linear', label: 'Easing', description: 'Easing of the draw-on timeline.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const W = P.width, H = P.height, cx = P.centreX * W, cy = P.centreY * H, R = P.size * W;
  let strokes: Stroke[] = [];
  if (P.kind === 'compass') strokes = compass(cx, cy, R, P.needleDeg, P.hatch);
  else if (P.kind === 'rays') strokes = rays(cx, cy, P.count, P.inner * W, R, P.meander, P.seed, [W * 0.04, H * 0.03, W * 0.96, H * 0.97]);
  else if (P.kind === 'rings') strokes = rings(cx, cy, P.inner * W, R, P.count, P.amp, P.seed);
  else {
    const font: Glyph[] = parseFont(new TextDecoder().decode(await readBytes(context, P.fontFile)));
    const cap = R, lines = P.text.replace(/\\n/g, '\n').split('\n');
    lines.forEach((ln, i) => {
      const w = textWidth(font, ln, cap, P.tracking);
      strokes.push(...writeText(font, ln, cx - w / 2, cy + (i - (lines.length - 1) / 2) * cap * P.lineGap + cap / 2, cap, P.tracking));
    });
  }

  const lens = strokes.map(strokeLength);
  const total = lens.reduce((a, b) => a + b, 0) || 1;
  const p = P.duration > 0 ? ease(P.easing, (P.frame - P.start) / P.duration) : 1;
  let budget = p * total;

  const s = surface(W, H);
  const g = s.context as Ctx;
  const [r, gg, b] = hex(P.ink).map((v) => Math.round(v * 255));
  const rgb = `${r},${gg},${b}`;
  const w = Math.max(0.8, (P.pen * W) / 1000);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const pool = (x: number, y: number) => {
    if (P.pool <= 0) return;
    g.fillStyle = `rgba(${rgb},${0.28 * P.pool})`;
    g.beginPath(); g.arc(x, y, w * (0.62 + 0.25 * P.pool), 0, Math.PI * 2); g.fill();
  };
  for (let i = 0; i < strokes.length && budget > 0; i++) {
    const pts = strokes[i].pts;
    let drawn = pts;
    let full = true;
    if (budget < lens[i]) { // part-way: cut the polyline at the remaining length
      drawn = [pts[0]]; let rem = budget; full = false;
      for (let k = 1; k < pts.length; k++) {
        const d = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
        if (d >= rem) { const f = d ? rem / d : 0; drawn.push([pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f]); break; }
        drawn.push(pts[k]); rem -= d;
      }
    }
    budget -= lens[i];
    const path = () => { g.beginPath(); g.moveTo(drawn[0][0], drawn[0][1]); for (let k = 1; k < drawn.length; k++) g.lineTo(drawn[k][0], drawn[k][1]); };
    // soft halo (ink wicking into the paper), then the line; overlapping strokes stack darker
    g.strokeStyle = `rgba(${rgb},0.10)`; g.lineWidth = w * 1.9; path(); g.stroke();
    g.strokeStyle = `rgba(${rgb},0.80)`; g.lineWidth = w; path(); g.stroke();
    pool(drawn[0][0], drawn[0][1]);
    if (full) pool(drawn[drawn.length - 1][0], drawn[drawn.length - 1][1]);
  }
  void circle; void clamp01;
  context.outputs.image.set(await writeImage(context, s.canvas, `${context.nodeId}.png`));
}
