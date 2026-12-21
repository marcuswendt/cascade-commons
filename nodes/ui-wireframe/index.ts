// ui-wireframe — draws an interface wireframe from a JSON spec: rectangles (fill, stroke, radius, dash,
// shadow, opacity), text (size, weight, colour, alignment, max width with an ellipsis), lines and arrows
// (polyline, dash, arrow head), and dots. One spec is one frame. Use it for UI sketches: window layouts,
// interaction states (a dragged tab, a drop target), annotated callouts. Coordinates are in spec units;
// `scale` multiplies them for the output, so a spec written at 1x renders sharp at 2x.
//
// Spec shape:
//   { "width": 1600, "height": 900, "background": "#f4f2ee", "font": "Helvetica Neue",
//     "items": [
//       { "type": "rect", "x": 0, "y": 0, "w": 100, "h": 40, "fill": "#fff", "stroke": "#ccc",
//         "strokeWidth": 1, "radius": 8, "dash": [4, 4], "shadow": { "blur": 12, "y": 4, "color": "rgba(0,0,0,.15)" },
//         "opacity": 1 },
//       { "type": "text", "x": 10, "y": 20, "text": "Label", "size": 13, "weight": 500, "color": "#222",
//         "align": "left|center|right", "baseline": "middle", "maxWidth": 200 },
//       { "type": "line", "points": [[0,0],[50,50]], "color": "#222", "width": 2, "dash": [], "arrow": "end|start|both|none" },
//       { "type": "dot", "x": 10, "y": 10, "r": 4, "fill": "#e33" }
//     ] }
// Items draw in order. Text `\n` breaks lines (line height 1.35 × size).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { readBytes, surface, writeImage } from 'cascade/image';

type Pt = [number, number];
type Item = Record<string, any>;
type Spec = { width: number; height: number; background?: string; font?: string; items: Item[] };

export const definition = {
  apiVersion: 1,
  label: 'UI Wireframe',
  description: 'Draws an interface wireframe from a JSON spec of rectangles, text, lines with arrow heads and dots: window layouts, interaction states and annotated callouts for UI sketches. One spec is one frame.',
  category: 'layout',
  tags: ['ui', 'wireframe', 'interface', 'mockup', 'sketch', 'layout', 'diagram', 'app', 'window'],
  icon: 'LayoutTemplate',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {},
  outputs: {
    image: { kind: 'data', type: 'image', description: 'The rendered frame, width × height × scale pixels.' },
  },
  props: {
    specFile: { type: 'string', default: '', label: 'Spec file (project path)', description: 'Project-relative path of the JSON spec. Used when Spec is empty.' },
    spec: { type: 'string', default: '', label: 'Spec (JSON)', description: 'The JSON spec inline; overrides Spec file when set.' },
    scale: { type: 'float', default: 2, min: 0.25, max: 4, label: 'Scale', description: 'Output pixels per spec unit.' },
    name: { type: 'string', default: 'wireframe', label: 'File name', description: 'Output file name, without extension.' },
  },
} satisfies NodeDefinition;

function radius(g: any, x: number, y: number, w: number, h: number, r: number) {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + k, y); g.lineTo(x + w - k, y); g.quadraticCurveTo(x + w, y, x + w, y + k);
  g.lineTo(x + w, y + h - k); g.quadraticCurveTo(x + w, y + h, x + w - k, y + h);
  g.lineTo(x + k, y + h); g.quadraticCurveTo(x, y + h, x, y + h - k);
  g.lineTo(x, y + k); g.quadraticCurveTo(x, y, x + k, y); g.closePath();
}

function head(g: any, from: Pt, to: Pt, size: number) {
  const a = Math.atan2(to[1] - from[1], to[0] - from[0]);
  g.beginPath();
  g.moveTo(to[0], to[1]);
  g.lineTo(to[0] - size * Math.cos(a - 0.45), to[1] - size * Math.sin(a - 0.45));
  g.lineTo(to[0] - size * Math.cos(a + 0.45), to[1] - size * Math.sin(a + 0.45));
  g.closePath(); g.fill();
}

function fit(g: any, text: string, max?: number) {
  if (!max || g.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && g.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t.replace(/\s+$/, '') + '…';
}

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  let raw = P.spec;
  if (!raw && P.specFile) raw = new TextDecoder().decode(await readBytes(context, P.specFile));
  if (!raw) throw new Error('ui-wireframe: set Spec or Spec file');
  const spec = JSON.parse(raw) as Spec;
  const s = P.scale;
  const out = surface(Math.round(spec.width * s), Math.round(spec.height * s));
  const g = out.context as any;
  g.scale(s, s);
  if (spec.background) { g.fillStyle = spec.background; g.fillRect(0, 0, spec.width, spec.height); }
  const face = spec.font || 'Helvetica Neue';

  for (const it of spec.items) {
    g.save();
    g.globalAlpha = it.opacity ?? 1;
    if (it.type === 'rect') {
      radius(g, it.x, it.y, it.w, it.h, it.radius ?? 0);
      if (it.fill) {
        if (it.shadow) { g.shadowBlur = it.shadow.blur ?? 10; g.shadowOffsetY = it.shadow.y ?? 2; g.shadowOffsetX = it.shadow.x ?? 0; g.shadowColor = it.shadow.color ?? 'rgba(0,0,0,0.15)'; }
        g.fillStyle = it.fill; g.fill();
        g.shadowColor = 'transparent';
      }
      if (it.stroke) { g.strokeStyle = it.stroke; g.lineWidth = it.strokeWidth ?? 1; g.setLineDash(it.dash ?? []); g.stroke(); }
    } else if (it.type === 'text') {
      const size = it.size ?? 13;
      g.font = `${it.weight ?? 400} ${size}px ${it.font ?? face}`;
      g.fillStyle = it.color ?? '#222';
      g.textAlign = it.align ?? 'left';
      g.textBaseline = it.baseline ?? 'alphabetic';
      String(it.text ?? '').split('\n').forEach((line: string, i: number) => g.fillText(fit(g, line, it.maxWidth), it.x, it.y + i * size * 1.35));
    } else if (it.type === 'line') {
      const pts = it.points as Pt[];
      if (!pts || pts.length < 2) { g.restore(); continue; }
      g.strokeStyle = g.fillStyle = it.color ?? '#222';
      g.lineWidth = it.width ?? 1.5; g.setLineDash(it.dash ?? []); g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
      for (const p of pts.slice(1)) g.lineTo(p[0], p[1]);
      g.stroke(); g.setLineDash([]);
      const hs = it.headSize ?? 8 + (it.width ?? 1.5) * 2;
      const arrow = it.arrow ?? 'none';
      if (arrow === 'end' || arrow === 'both') head(g, pts[pts.length - 2], pts[pts.length - 1], hs);
      if (arrow === 'start' || arrow === 'both') head(g, pts[1], pts[0], hs);
    } else if (it.type === 'dot') {
      g.beginPath(); g.arc(it.x, it.y, it.r ?? 4, 0, Math.PI * 2);
      g.fillStyle = it.fill ?? '#222'; g.fill();
      if (it.stroke) { g.strokeStyle = it.stroke; g.lineWidth = it.strokeWidth ?? 1; g.stroke(); }
    }
    g.restore();
  }
  context.outputs.image.set(await writeImage(context, out.canvas, `${P.name}.png`));
}
