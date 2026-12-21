// bfly-gen-eyespot — Wing Eyespots. An eyespot is a ring pattern read off a signal from one focus in a cell; only some cells carry a focus.
// Generator 4 of the 113 Spring butterfly set (21 Dec 2026), from the research note "Butterfly wing patterns: science to pattern generators".
// The drawing is the "eyespot" body in lib/butterfly-gens.ts (the same body runs on the web canvas); this node holds the parameters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { applyBody } from '../../lib/butterfly-gens';

export const definition = {
  apiVersion: 1,
  label: "Wing Eyespots",
  description: "Puts concentric rings round a focus inside chosen cells, so each ring set stays inside its own cell. Science: An eyespot is a ring pattern read off a signal from one focus in a cell; only some cells carry a focus.",
  category: 'generate',
  tags: ['butterfly', 'wing', 'generator', 'eyespot', 'rings', 'organiser focus'],
  icon: 'Target',
  runsOn: 'portable',
  inputs: { shaped: { kind: 'data', type: 'string', description: "JSON list of specs with wing outlines, from bfly-wing-shape (or the output of another generator, to layer them)." } },
  outputs: {
    patterned: { kind: 'data', type: 'string', description: "The butterflies with wings[].strokes added." },
    report: { kind: 'data', type: 'string', description: 'Any wing the body failed on (empty when all is well).' },
  },
  props: {
    rings: {type: "int", default: 4, min: 1, max: 8, label: "Rings", description: "Rings per eyespot."},
    size: {type: "float", default: 0.46, min: 0.1, max: 0.9, step: 0.01, label: "Size", description: "Radius as a share of half the cell width."},
    chance: {type: "float", default: 0.6, min: 0, max: 1, step: 0.01, label: "Share of cells", description: "Chance a cell carries an eyespot (the last two always do)."},
    focus: {type: "float", default: 0.62, min: 0.3, max: 0.9, step: 0.01, label: "Focus radius", description: "Where in the cell, root (0) to margin (1)."},
    scatter: {type: "float", default: 1, min: 0, max: 2, step: 0.05, label: "Scatter", description: "Random shift of the focus along the cell."},
    veins: {type: "bool", default: true, label: "Draw veins", description: "Draw the cell walls too."},
    layer: {type: "string", default: "add", control: "select", options: [{value: "add", label: "add"},{value: "replace", label: "replace"}], label: "Layer", description: "add keeps the strokes the wing already has; replace swaps them."},
    density: {type: "float", default: 1, min: 0.1, max: 4, step: 0.05, label: "Density", description: "Multiplies the reading's line budget."},
    only: {type: "string", default: "", label: "Only butterflies", description: "Indices this node touches, such as 18-26 or 0-8,108-116; empty = all."},
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const { json, failed } = applyBody(context.inputs.shaped, 'eyespot', P as unknown as Record<string, unknown>, P.layer as 'add' | 'replace', P.density, P.only);
  context.outputs.patterned.set(json);
  context.outputs.report.set(JSON.stringify({ node: 'eyespot', failed }));
}
