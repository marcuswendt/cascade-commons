// bfly-gen-veinshadow — Wing Vein Shadow. In whites, sulphurs and the monarch, a signal spreads from each vein into the cell and darkens it, strongest at the vein.
// Generator 5 of the 113 Spring butterfly set (21 Dec 2026), from the research note "Butterfly wing patterns: science to pattern generators".
// The drawing is the "veinshadow" body in lib/butterfly-gens.ts (the same body runs on the web canvas); this node holds the parameters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { applyBody } from '../../lib/butterfly-gens';

export const definition = {
  apiVersion: 1,
  label: "Wing Vein Shadow",
  description: "Draws short strokes that spread out of each vein into both neighbouring cells, fading with distance from the root. Science: In whites, sulphurs and the monarch, a signal spreads from each vein into the cell and darkens it, strongest at the vein.",
  category: 'generate',
  tags: ['butterfly', 'wing', 'generator', 'vein shadow', 'gradient', 'hatching'],
  icon: 'Waves',
  runsOn: 'portable',
  inputs: { shaped: { kind: 'data', type: 'string', description: "JSON list of specs with wing outlines, from bfly-wing-shape (or the output of another generator, to layer them)." } },
  outputs: {
    patterned: { kind: 'data', type: 'string', description: "The butterflies with wings[].strokes added." },
    report: { kind: 'data', type: 'string', description: 'Any wing the body failed on (empty when all is well).' },
  },
  props: {
    spread: {type: "float", default: 0.35, min: 0.05, max: 0.9, step: 0.01, label: "Spread", description: "How far the signal reaches into the cell, as a share of its width."},
    density: {type: "float", default: 1, min: 0.1, max: 4, step: 0.05, label: "Density", description: "Multiplies the reading's line budget."},
    layer: {type: "string", default: "add", control: "select", options: [{value: "add", label: "add"},{value: "replace", label: "replace"}], label: "Layer", description: "add keeps the strokes the wing already has; replace swaps them."},
    only: {type: "string", default: "", label: "Only butterflies", description: "Indices this node touches, such as 18-26 or 0-8,108-116; empty = all."},
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const { json, failed } = applyBody(context.inputs.shaped, 'veinshadow', P as unknown as Record<string, unknown>, P.layer as 'add' | 'replace', P.density, P.only);
  context.outputs.patterned.set(json);
  context.outputs.report.set(JSON.stringify({ node: 'veinshadow', failed }));
}
