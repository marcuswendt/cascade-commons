// bfly-fx-dislocation — Wing Dislocation. Each intervein cell computes its own pattern, so a band that crosses the wing steps sideways at every vein (dislocation).
// Effect 3 of the 113 Spring butterfly set (21 Dec 2026), from the research note "Butterfly wing patterns: science to pattern generators".
// The drawing is the "dislocation" body in lib/butterfly-gens.ts (the same body runs on the web canvas); this node holds the parameters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { applyBody } from '../../lib/butterfly-gens';

export const definition = {
  apiVersion: 1,
  label: "Wing Dislocation",
  description: "Effect: shifts whatever pattern the wing already has by a different amount in each intervein cell and breaks the strokes at the veins, so bands step. Science: Each intervein cell computes its own pattern, so a band that crosses the wing steps sideways at every vein (dislocation).",
  category: 'adjust',
  tags: ['butterfly', 'wing', 'effect', 'dislocation', 'steps', 'cells', 'effect'],
  icon: 'MoveHorizontal',
  runsOn: 'portable',
  inputs: { patterned: { kind: 'data', type: 'string', description: "JSON list of butterflies with wings[].strokes, from any bfly-gen-* or bfly-wing-pattern node." } },
  outputs: {
    patterned: { kind: 'data', type: 'string', description: "The same butterflies with their wing strokes changed." },
    report: { kind: 'data', type: 'string', description: 'Any wing the body failed on (empty when all is well).' },
  },
  props: {
    cells: {type: "int", default: 7, min: 3, max: 14, label: "Cells", description: "Cells across the wing."},
    amount: {type: "float", default: 0.15, min: 0, max: 0.5, step: 0.005, label: "Amount", description: "Largest shift, as a share of the radius."},
    density: {type: "float", default: 1, min: 0.1, max: 4, step: 0.05, label: "Density", description: "Multiplies the reading's line budget."},
    only: {type: "string", default: "", label: "Only butterflies", description: "Indices this node touches, such as 18-26 or 0-8,108-116; empty = all."},
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const { json, failed } = applyBody(context.inputs.patterned, 'dislocation', P as unknown as Record<string, unknown>, 'replace', P.density, P.only);
  context.outputs.patterned.set(json);
  context.outputs.report.set(JSON.stringify({ node: 'dislocation', failed }));
}
