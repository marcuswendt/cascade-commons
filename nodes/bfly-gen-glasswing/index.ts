// bfly-gen-glasswing — Wing Glasswing. Greta oto's clear panes are scale-free membrane with nanopillars that cut reflection; only the veins and rim keep their colour.
// Generator 12 of the 113 Spring butterfly set (21 Dec 2026), from the research note "Butterfly wing patterns: science to pattern generators".
// The drawing is the "glasswing" body in lib/butterfly-gens.ts (the same body runs on the web canvas); this node holds the parameters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { applyBody } from '../../lib/butterfly-gens';

export const definition = {
  apiVersion: 1,
  label: "Wing Glasswing",
  description: "Leaves the cells empty: veins, a rim band and a stipple that thickens toward the edge. Science: Greta oto's clear panes are scale-free membrane with nanopillars that cut reflection; only the veins and rim keep their colour.",
  category: 'generate',
  tags: ['butterfly', 'wing', 'generator', 'glasswing', 'transparent', 'nanopillars', 'Greta oto'],
  icon: 'Square',
  runsOn: 'portable',
  inputs: { shaped: { kind: 'data', type: 'string', description: "JSON list of specs with wing outlines, from bfly-wing-shape (or the output of another generator, to layer them)." } },
  outputs: {
    patterned: { kind: 'data', type: 'string', description: "The butterflies with wings[].strokes added." },
    report: { kind: 'data', type: 'string', description: 'Any wing the body failed on (empty when all is well).' },
  },
  props: {
    veins: {type: "int", default: 0, min: 0, max: 40, label: "Veins", description: "0 = from the reading's intensity."},
    rim: {type: "float", default: 0.9, min: 0.6, max: 0.98, step: 0.01, label: "Rim from", description: "Where the rim band starts, root (0) to margin (1)."},
    stipple: {type: "float", default: 8, min: 0, max: 30, step: 0.5, label: "Stipple", description: "Dots per unit of the reading's line budget."},
    falloff: {type: "float", default: 5, min: 1, max: 10, step: 0.1, label: "Falloff", description: "How sharply the stipple gathers at the edge."},
    layer: {type: "string", default: "add", control: "select", options: [{value: "add", label: "add"},{value: "replace", label: "replace"}], label: "Layer", description: "add keeps the strokes the wing already has; replace swaps them."},
    density: {type: "float", default: 1, min: 0.1, max: 4, step: 0.05, label: "Density", description: "Multiplies the reading's line budget."},
    only: {type: "string", default: "", label: "Only butterflies", description: "Indices this node touches, such as 18-26 or 0-8,108-116; empty = all."},
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const { json, failed } = applyBody(context.inputs.shaped, 'glasswing', P as unknown as Record<string, unknown>, P.layer as 'add' | 'replace', P.density, P.only);
  context.outputs.patterned.set(json);
  context.outputs.report.set(JSON.stringify({ node: 'glasswing', failed }));
}
