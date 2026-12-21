// bfly-gen-ridges — Wing Ridge Interference. Structural colour (Morpho): ridges and lamellae a few hundred nanometres apart interfere with light; two layers slightly out of register give a moire.
// Generator 10 of the 113 Spring butterfly set (21 Dec 2026), from the research note "Butterfly wing patterns: science to pattern generators".
// The drawing is the "ridges" body in lib/butterfly-gens.ts (the same body runs on the web canvas); this node holds the parameters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { applyBody } from '../../lib/butterfly-gens';

export const definition = {
  apiVersion: 1,
  label: "Wing Ridge Interference",
  description: "Draws very fine parallel lines and a second layer at a slight angle, so they beat against each other. Science: Structural colour (Morpho): ridges and lamellae a few hundred nanometres apart interfere with light; two layers slightly out of register give a moire.",
  category: 'generate',
  tags: ['butterfly', 'wing', 'generator', 'Morpho', 'interference', 'moire', 'structural colour', 'ridges'],
  icon: 'AlignJustify',
  runsOn: 'portable',
  inputs: { shaped: { kind: 'data', type: 'string', description: "JSON list of specs with wing outlines, from bfly-wing-shape (or the output of another generator, to layer them)." } },
  outputs: {
    patterned: { kind: 'data', type: 'string', description: "The butterflies with wings[].strokes added." },
    report: { kind: 'data', type: 'string', description: 'Any wing the body failed on (empty when all is well).' },
  },
  props: {
    lines: {type: "int", default: 0, min: 0, max: 200, label: "Lines", description: "Lines per layer; 0 = from the reading's intensity."},
    angle: {type: "float", default: 30, min: 0, max: 180, step: 1, label: "Angle", description: "Line angle in degrees."},
    spread: {type: "float", default: 40, min: 0, max: 180, step: 1, label: "Angle spread", description: "Random extra angle per butterfly, in degrees."},
    shift: {type: "float", default: 4.5, min: 0.5, max: 20, step: 0.1, label: "Layer shift", description: "Angle between layers, in degrees."},
    layers: {type: "int", default: 2, min: 1, max: 4, label: "Layers", description: "How many layers."},
    border: {type: "float", default: 0.16, min: 0, max: 0.4, step: 0.01, label: "Dark rim", description: "Share of the wing, from the edge in, drawn as a dense cross-hatch (the dark Morpho margin); 0 = none."},
    rimGap: {type: "float", default: 0.5, min: 0.2, max: 2, step: 0.05, label: "Rim gap", description: "Rim line spacing as a multiple of the ridge spacing."},
    layer: {type: "string", default: "add", control: "select", options: [{value: "add", label: "add"},{value: "replace", label: "replace"}], label: "Layer", description: "add keeps the strokes the wing already has; replace swaps them."},
    density: {type: "float", default: 1, min: 0.1, max: 4, step: 0.05, label: "Density", description: "Multiplies the reading's line budget."},
    only: {type: "string", default: "", label: "Only butterflies", description: "Indices this node touches, such as 18-26 or 0-8,108-116; empty = all."},
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const { json, failed } = applyBody(context.inputs.shaped, 'ridges', P as unknown as Record<string, unknown>, P.layer as 'add' | 'replace', P.density, P.only);
  context.outputs.patterned.set(json);
  context.outputs.report.set(JSON.stringify({ node: 'ridges', failed }));
}
