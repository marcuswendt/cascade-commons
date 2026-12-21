// bfly-gen-venation — Wing Venation. Nymphalid venation: veins branch from the wing root and the spaces between them are the cells every other pattern is drawn in.
// Generator 1 of the 113 Spring butterfly set (21 Dec 2026), from the research note "Butterfly wing patterns: science to pattern generators".
// The drawing is the "venation" body in lib/butterfly-gens.ts (the same body runs on the web canvas); this node holds the parameters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { applyBody } from '../../lib/butterfly-gens';

export const definition = {
  apiVersion: 1,
  label: "Wing Venation",
  description: "Draws a branching vein tree from the wing root, side branches included. The cells between veins are where the other generators put their marks. Science: Nymphalid venation: veins branch from the wing root and the spaces between them are the cells every other pattern is drawn in.",
  category: 'generate',
  tags: ['butterfly', 'wing', 'generator', 'venation', 'veins', 'Comstock-Needham'],
  icon: 'GitBranch',
  runsOn: 'portable',
  inputs: { shaped: { kind: 'data', type: 'string', description: "JSON list of specs with wing outlines, from bfly-wing-shape (or the output of another generator, to layer them)." } },
  outputs: {
    patterned: { kind: 'data', type: 'string', description: "The butterflies with wings[].strokes added." },
    report: { kind: 'data', type: 'string', description: 'Any wing the body failed on (empty when all is well).' },
  },
  props: {
    veins: {type: "int", default: 0, min: 0, max: 40, label: "Veins", description: "Main veins from the root; 0 = from the reading's intensity."},
    branches: {type: "int", default: 2, min: 0, max: 8, label: "Branches", description: "Side branches per vein."},
    bend: {type: "float", default: 0.2, min: 0, max: 0.6, step: 0.01, label: "Bend", description: "How far the veins curve."},
    layer: {type: "string", default: "add", control: "select", options: [{value: "add", label: "add"},{value: "replace", label: "replace"}], label: "Layer", description: "add keeps the strokes the wing already has; replace swaps them."},
    density: {type: "float", default: 1, min: 0.1, max: 4, step: 0.05, label: "Density", description: "Multiplies the reading's line budget."},
    only: {type: "string", default: "", label: "Only butterflies", description: "Indices this node touches, such as 18-26 or 0-8,108-116; empty = all."},
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const { json, failed } = applyBody(context.inputs.shaped, 'venation', P as unknown as Record<string, unknown>, P.layer as 'add' | 'replace', P.density, P.only);
  context.outputs.patterned.set(json);
  context.outputs.report.set(JSON.stringify({ node: 'venation', failed }));
}
