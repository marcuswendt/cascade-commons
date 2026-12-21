// bfly-gen-bands — Wing Symmetry Bands. Nymphalid groundplan: three symmetry systems (basal, central, border), each a band with paired lines either side of its axis.
// Generator 2 of the 113 Spring butterfly set (21 Dec 2026), from the research note "Butterfly wing patterns: science to pattern generators".
// The drawing is the "bands" body in lib/butterfly-gens.ts (the same body runs on the web canvas); this node holds the parameters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { applyBody } from '../../lib/butterfly-gens';

export const definition = {
  apiVersion: 1,
  label: "Wing Symmetry Bands",
  description: "Draws paired contour lines either side of up to three band axes (basal, central, border) across the wing. Science: Nymphalid groundplan: three symmetry systems (basal, central, border), each a band with paired lines either side of its axis.",
  category: 'generate',
  tags: ['butterfly', 'wing', 'generator', 'bands', 'symmetry systems', 'stripes'],
  icon: 'Rows3',
  runsOn: 'portable',
  inputs: { shaped: { kind: 'data', type: 'string', description: "JSON list of specs with wing outlines, from bfly-wing-shape (or the output of another generator, to layer them)." } },
  outputs: {
    patterned: { kind: 'data', type: 'string', description: "The butterflies with wings[].strokes added." },
    report: { kind: 'data', type: 'string', description: 'Any wing the body failed on (empty when all is well).' },
  },
  props: {
    basal: {type: "bool", default: true, label: "Basal system", description: "Draw the band nearest the root."},
    central: {type: "bool", default: true, label: "Central system", description: "Draw the middle band."},
    border: {type: "bool", default: true, label: "Border system", description: "Draw the band near the margin."},
    width: {type: "float", default: 0.022, min: 0.005, max: 0.06, step: 0.001, label: "Line spacing", description: "Distance between the paired lines, as a share of the wing."},
    lines: {type: "int", default: 0, min: 0, max: 12, label: "Lines each side", description: "0 = from the reading's intensity."},
    layer: {type: "string", default: "add", control: "select", options: [{value: "add", label: "add"},{value: "replace", label: "replace"}], label: "Layer", description: "add keeps the strokes the wing already has; replace swaps them."},
    density: {type: "float", default: 1, min: 0.1, max: 4, step: 0.05, label: "Density", description: "Multiplies the reading's line budget."},
    only: {type: "string", default: "", label: "Only butterflies", description: "Indices this node touches, such as 18-26 or 0-8,108-116; empty = all."},
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const { json, failed } = applyBody(context.inputs.shaped, 'bands', P as unknown as Record<string, unknown>, P.layer as 'add' | 'replace', P.density, P.only);
  context.outputs.patterned.set(json);
  context.outputs.report.set(JSON.stringify({ node: 'bands', failed }));
}
