// bfly-gen-scales — Wing Scale Mosaic. A wing is a mosaic of tiny overlapping scales in rows, each scale one colour; the pattern is which scales are which.
// Generator 9 of the 113 Spring butterfly set (21 Dec 2026), from the research note "Butterfly wing patterns: science to pattern generators".
// The drawing is the "scales" body in lib/butterfly-gens.ts (the same body runs on the web canvas); this node holds the parameters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { applyBody } from '../../lib/butterfly-gens';

export const definition = {
  apiVersion: 1,
  label: "Wing Scale Mosaic",
  description: "Draws overlapping scales as small arcs in rows on rings from the root, kept or dropped by a banded field: a halftone made of scales. Science: A wing is a mosaic of tiny overlapping scales in rows, each scale one colour; the pattern is which scales are which.",
  category: 'generate',
  tags: ['butterfly', 'wing', 'generator', 'scales', 'mosaic', 'halftone', 'pixels'],
  icon: 'Grid3x3',
  runsOn: 'portable',
  inputs: { shaped: { kind: 'data', type: 'string', description: "JSON list of specs with wing outlines, from bfly-wing-shape (or the output of another generator, to layer them)." } },
  outputs: {
    patterned: { kind: 'data', type: 'string', description: "The butterflies with wings[].strokes added." },
    report: { kind: 'data', type: 'string', description: 'Any wing the body failed on (empty when all is well).' },
  },
  props: {
    size: {type: "float", default: 0.062, min: 0.02, max: 0.15, step: 0.002, label: "Scale size", description: "Scale width as a share of the wing."},
    coverage: {type: "float", default: 0.65, min: 0.1, max: 1, step: 0.01, label: "Coverage", description: "Share of the wing covered."},
    bands: {type: "float", default: 10, min: 2, max: 30, step: 0.5, label: "Bands", description: "How many coverage bands from root to margin."},
    layer: {type: "string", default: "add", control: "select", options: [{value: "add", label: "add"},{value: "replace", label: "replace"}], label: "Layer", description: "add keeps the strokes the wing already has; replace swaps them."},
    density: {type: "float", default: 1, min: 0.1, max: 4, step: 0.05, label: "Density", description: "Multiplies the reading's line budget."},
    only: {type: "string", default: "", label: "Only butterflies", description: "Indices this node touches, such as 18-26 or 0-8,108-116; empty = all."},
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const { json, failed } = applyBody(context.inputs.shaped, 'scales', P as unknown as Record<string, unknown>, P.layer as 'add' | 'replace', P.density, P.only);
  context.outputs.patterned.set(json);
  context.outputs.report.set(JSON.stringify({ node: 'scales', failed }));
}
