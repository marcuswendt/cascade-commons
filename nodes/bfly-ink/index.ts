// bfly-ink — stage 6 of the decomposed butterfly: draws posed polylines (bfly-pose) as fine ink lines on a
// transparent layer. Colour is the category, from an OKLCH palette; a butterfly carrying several worries (`mix`)
// changes colour in bands across its wings, front of the forewing to the tail of the hindwing, each as wide as its
// share, blended in OKLCH over `blend`; its body takes the lead colour. `fade` sits a butterfly back. Faded ones are
// drawn first, the visitor's last, with an optional halo (`visitorHalo`) cut clear round its lines. moveTo/lineTo only, so a browser canvas draws the same thing from the same JSON.
// Built 21 Dec 2026 for the 113 Spring butterfly generator.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { surface, writeImage } from 'cascade/image';
import { oklch, type Ctx } from '../../lib/plotter-pure';
import { bands, colourAt, readList, type Pt } from '../../lib/butterfly-kit';

export const definition = {
  apiVersion: 1,
  label: 'Butterfly Ink',
  description: 'Stage 6 of the butterfly: draws posed butterflies as fine ink lines, coloured by category (several worries become colour bands across the wings), faded swarm behind, the visitor\'s on top.',
  category: 'generate',
  tags: ['butterfly', 'ink', 'line', 'pen', 'colour', 'oklch', 'canvas', 'render'],
  icon: 'PenTool',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: { drawn: { kind: 'data', type: 'string', description: 'JSON from bfly-pose.' } },
  outputs: { image: { kind: 'data', type: 'image', description: 'The butterflies on a transparent layer.' } },
  props: {
    size: { type: 'vec2i', default: [2400, 1600], min: 64, max: 8192, label: 'Canvas size', description: 'Canvas size in pixels; match the pose.' },
    palette: { type: 'string', control: 'textarea', default: '{"self-image":[0.62,0.17,262],"anxiety":[0.55,0.15,295],"career":[0.55,0.025,250],"body":[0.66,0.15,0],"relationship":[0.66,0.14,40],"need for approval":[0.62,0.09,180],"parents":[0.66,0.13,130],"ambition":[0.75,0.14,75]}', label: 'Palette (JSON)', description: 'Category name -> OKLCH [L, C, hue in degrees].' },
    pen: { type: 'float', default: 0.5, min: 0.1, max: 10, step: 0.05, label: 'Pen width (px per 1000)', description: 'Line width in pixels per 1000 px of canvas width.' },
    visitorPen: { type: 'float', default: 1.4, min: 0.5, max: 4, step: 0.05, label: 'Visitor pen', description: 'Pen width multiplier for the visitor\'s own butterfly.' },
    visitorHalo: { type: 'float', default: 0, min: 0, max: 12, step: 0.25, label: 'Visitor halo', description: 'Clears a gap this many visitor pen widths either side of the visitor\'s lines, so the swarm behind never crosses them (0 = off).' },
    ink: { type: 'float', default: 0.9, min: 0.05, max: 1, step: 0.01, label: 'Ink opacity', description: 'Opacity of each line; overlaps build up.' },
    blend: { type: 'float', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Colour blend', description: 'For several worries: how softly one band runs into the next (0 = hard, 1 = one long gradient).' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const [W, H] = P.size as number[];
  let pal: Record<string, number[]> = {};
  try { pal = JSON.parse(P.palette); } catch { pal = {}; }
  const list = readList(context.inputs.drawn).sort((a, b) => (Number(a.visitor ?? 0) - Number(b.visitor ?? 0)) || (Number(a.fade ?? 1) - Number(b.fade ?? 1)));
  const s = surface(W, H);
  const g = s.context as Ctx;
  const lw = Math.max(0.6, (P.pen * W) / 1000);
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const f of list) {
    const B = bands(f as { category: string; mix?: Record<string, number> }, pal);
    const a = P.ink * Math.min(1, Math.max(0, Number(f.fade ?? 1)));
    const css = (lch: number[]) => { const [r, gg, b] = oklch(lch[0], lch[1], lch[2]).map((x) => Math.round(x * 255)); return `rgba(${r},${gg},${b},${a})`; };
    const lead = css(B[0].lch);
    g.lineWidth = lw * (f.visitor ? P.visitorPen : 1);
    if (f.visitor && P.visitorHalo > 0) {
      // cut the layer clear round the visitor's lines first, so nothing drawn behind crosses them
      g.save(); g.globalCompositeOperation = 'destination-out'; g.strokeStyle = 'rgba(0,0,0,1)';
      g.lineWidth = lw * P.visitorPen * (1 + 2 * P.visitorHalo);
      for (const st of (f.strokes ?? []) as { pts: Pt[] }[]) {
        if (st.pts.length < 2) continue;
        g.beginPath(); g.moveTo(st.pts[0][0], st.pts[0][1]);
        for (let i = 1; i < st.pts.length; i++) g.lineTo(st.pts[i][0], st.pts[i][1]);
        g.stroke();
      }
      g.restore(); g.lineWidth = lw * P.visitorPen;
    }
    for (const st of (f.strokes ?? []) as { pts: Pt[]; u: number; body?: boolean }[]) {
      if (st.pts.length < 2) continue;
      g.strokeStyle = st.body || B.length === 1 ? lead : css(colourAt(B, st.u, P.blend));
      g.beginPath(); g.moveTo(st.pts[0][0], st.pts[0][1]);
      for (let i = 1; i < st.pts.length; i++) g.lineTo(st.pts[i][0], st.pts[i][1]);
      g.stroke();
    }
  }
  context.outputs.image.set(await writeImage(context, s.canvas, `${context.nodeId}.png`));
}
