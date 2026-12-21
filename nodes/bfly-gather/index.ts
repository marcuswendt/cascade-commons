// bfly-gather — the "you are not alone" moment as a layout. Takes the visitor's reading and the swarm (every earlier
// answer), spreads the swarm across the canvas, puts the visitor's butterfly large at the focus, and draws in its
// kin (every butterfly carrying the visitor's lead worry, alone or in a mix) towards it in a sunflower spiral, while
// the rest sit back. `gather` runs 0 (the swarm as it was) .. 1 (kin gathered, others faded): key it to animate.
// Outputs placed specs (box, fade, scale, visitor, kin) for the bfly-* stages, and the count line for captions.
// Built 21 Dec 2026 for the 113 Spring butterfly generator.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { readList, rng } from '../../lib/butterfly-kit';

export const definition = {
  apiVersion: 1,
  label: 'Butterfly Gather',
  description: 'Lays out a swarm with the visitor\'s butterfly at the focus and draws every butterfly carrying the same worry towards it (gather 0..1), fading the rest; also gives the "You and N others" line.',
  category: 'layout',
  tags: ['butterfly', 'swarm', 'gather', 'layout', 'count', 'kin', 'not alone', 'data art'],
  icon: 'Magnet',
  runsOn: 'portable',
  inputs: {
    visitor: { kind: 'data', type: 'string', description: 'JSON specs from line-flower-spec; the first is the visitor.' },
    swarm: { kind: 'data', type: 'string', description: 'JSON specs of everyone before them, from line-flower-spec.' },
  },
  outputs: {
    placed: { kind: 'data', type: 'string', description: 'Swarm then visitor, each with box, fade, scale, kin and visitor flags.' },
    caption: { kind: 'data', type: 'string', description: 'One placed caption entry with the count line, for line-flower-captions.' },
  },
  props: {
    size: { type: 'vec2i', default: [3620, 1780], min: 64, max: 8192, label: 'Canvas size', description: 'Canvas size in pixels.' },
    gather: { type: 'float', default: 1, min: 0, max: 1, step: 0.01, label: 'Gather', description: '0 = the swarm as it was; 1 = kin gathered round the visitor and the rest faded.' },
    focus: { type: 'vec2', default: [0.5, 0.46], label: 'Focus', description: 'Where the visitor\'s butterfly sits, as fractions of the canvas.' },
    margin: { type: 'float', default: 0.04, min: 0, max: 0.3, step: 0.005, label: 'Margin', description: 'Outer margin for the swarm, fraction of the width.' },
    spread: { type: 'float', default: 1, min: 0.3, max: 3, step: 0.05, label: 'Kin spacing', description: 'How loosely the kin gather (multiplies the spiral spacing).' },
    fadeOthers: { type: 'float', default: 0.75, min: 0, max: 1, step: 0.01, label: 'Fade others', description: 'How far the rest sit back when gathered.' },
    visitorScale: { type: 'float', default: 3.2, min: 1, max: 8, step: 0.05, label: 'Visitor size', description: 'The visitor\'s butterfly against a swarm cell.' },
    clearance: { type: 'float', default: 0.9, min: 0.5, max: 2.5, step: 0.05, label: 'Kin clearance', description: 'Where the kin spiral starts, as a multiple of the visitor\'s radius; raise it to keep kin off the visitor\'s butterfly.' },
    kinFade: { type: 'float', default: 0, min: 0, max: 1, step: 0.01, label: 'Kin fade', description: 'How far the kin sit back behind the visitor when gathered (0 = full ink).' },
    sentence: { type: 'string', default: 'You and {n} others are trying to fix {category}.', label: 'Count line', description: '{n} = kin count, {category} = the visitor\'s lead worry.' },
  },
} as const satisfies NodeDefinition;


function carries(s: Record<string, any>, c: string) { return s.category === c || !!(s.mix && Number(s.mix[c]) > 0); }

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const [W, H] = P.size as number[];
  const vis = readList(context.inputs.visitor)[0];
  const swarm = readList(context.inputs.swarm);
  const n = Math.max(1, swarm.length);
  const x0 = P.margin * W, y0 = P.margin * W, gw = W - 2 * x0, gh = H - 2 * y0;
  const cols = Math.max(1, Math.ceil(Math.sqrt((n * gw) / gh))), rows = Math.ceil(n / cols);
  const cw = gw / cols, ch = gh / rows;
  // shuffle the cells by a fixed seed so categories don't line up in answer order
  const cells = Array.from({ length: cols * rows }, (_, i) => i);
  const r = rng(0x113 + n);
  for (let i = cells.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [cells[i], cells[j]] = [cells[j], cells[i]]; }
  const lead = vis?.category ?? '';
  const [fx, fy] = [P.focus[0] * W, P.focus[1] * H];
  const vR = Math.min(cw, ch) * P.visitorScale * 0.5;
  const g = Math.min(1, Math.max(0, P.gather));
  const ease = g * g * (3 - 2 * g), GOLD = Math.PI * (3 - Math.sqrt(5));
  let k = 0;
  const placed: Record<string, unknown>[] = swarm.map((s, i) => {
    const c = cells[i];
    const hx = x0 + (c % cols) * cw, hy = y0 + Math.floor(c / cols) * ch;
    const kin = !!vis && carries(s, lead);
    if (!kin) return { ...s, box: { x: hx, y: hy, w: cw, h: ch }, fade: 1 - P.fadeOthers * ease, kin: false };
    // sunflower spiral round the focus, clear of the visitor's butterfly
    const rad = vR * P.clearance + Math.min(cw, ch) * 0.62 * P.spread * Math.sqrt(k + 0.5), a = k * GOLD + 0.4; k++;
    const tx = fx + Math.cos(a) * rad * 1.25 - cw / 2, ty = fy + Math.sin(a) * rad * 0.8 - ch / 2;
    return { ...s, box: { x: hx + (tx - hx) * ease, y: hy + (ty - hy) * ease, w: cw, h: ch }, fade: 1 - P.kinFade * ease, kin: true };
  });
  if (vis) placed.push({ ...vis, box: { x: fx - vR, y: fy - vR, w: vR * 2, h: vR * 2 }, fade: 1, scale: 1, visitor: true, kin: true });
  const line = P.sentence.replace('{n}', String(k)).replace('{category}', lead);
  const capW = W * 0.5;
  context.outputs.placed.set(JSON.stringify(placed));
  context.outputs.caption.set(JSON.stringify(vis ? [{ text: line, quote: false, category: lead, box: { x: (W - capW) / 2, y: 0, w: capW, h: 0 }, captionY: H * 0.9, centre: true }] : []));
}
