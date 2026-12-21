// bfly-gen-chevrons — Wing Marginal Chevrons. The border and submarginal systems repeat one mark per cell along the margin: crescents, chevrons or dots.
// Generator 8 of the 113 Spring butterfly set (21 Dec 2026), from the research note "Butterfly wing patterns: science to pattern generators".
// The drawing is the "chevrons" body in lib/butterfly-gens.ts (the same body runs on the web canvas); this node holds the parameters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { applyBody } from '../../lib/butterfly-gens';

export const definition = {
  apiVersion: 1,
  label: "Wing Marginal Chevrons",
  description: "Draws one chevron per cell in one or more rows following the margin. Science: The border and submarginal systems repeat one mark per cell along the margin: crescents, chevrons or dots.",
  category: 'generate',
  tags: ['butterfly', 'wing', 'generator', 'chevrons', 'border system', 'margin'],
  icon: 'ChevronsDown',
  runsOn: 'portable',
  inputs: { shaped: { kind: 'data', type: 'string', description: "JSON list of specs with wing outlines, from bfly-wing-shape (or the output of another generator, to layer them)." } },
  outputs: {
    patterned: { kind: 'data', type: 'string', description: "The butterflies with wings[].strokes added." },
    report: { kind: 'data', type: 'string', description: 'Any wing the body failed on (empty when all is well).' },
  },
  props: {
    rows: {type: "int", default: 2, min: 1, max: 5, label: "Rows", description: "Rows along the margin."},
    depth: {type: "float", default: 0.07, min: 0.01, max: 0.2, step: 0.005, label: "Depth", description: "How deep each chevron points."},
    rowGap: {type: "float", default: 0.12, min: 0.04, max: 0.3, step: 0.005, label: "Row gap", description: "Distance between rows."},
    midline: {type: "bool", default: true, label: "Submarginal line", description: "Draw a line behind the chevrons."},
    layer: {type: "string", default: "add", control: "select", options: [{value: "add", label: "add"},{value: "replace", label: "replace"}], label: "Layer", description: "add keeps the strokes the wing already has; replace swaps them."},
    density: {type: "float", default: 1, min: 0.1, max: 4, step: 0.05, label: "Density", description: "Multiplies the reading's line budget."},
    only: {type: "string", default: "", label: "Only butterflies", description: "Indices this node touches, such as 18-26 or 0-8,108-116; empty = all."},
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const { json, failed } = applyBody(context.inputs.shaped, 'chevrons', P as unknown as Record<string, unknown>, P.layer as 'add' | 'replace', P.density, P.only);
  context.outputs.patterned.set(json);
  context.outputs.report.set(JSON.stringify({ node: 'chevrons', failed }));
}
