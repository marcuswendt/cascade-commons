// bfly-gen-turing — Wing Turing Field. Reaction-diffusion (Turing) patterns select one wavelength; the balance of the waves gives spots, stripes or a maze, as across Heliconius and the map butterflies.
// Generator 6 of the 113 Spring butterfly set (21 Dec 2026), from the research note "Butterfly wing patterns: science to pattern generators".
// The drawing is the "turing" body in lib/butterfly-gens.ts (the same body runs on the web canvas); this node holds the parameters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { applyBody } from '../../lib/butterfly-gens';

export const definition = {
  apiVersion: 1,
  label: "Wing Turing Field",
  description: "Sums waves of one wavelength and draws the iso-line: three waves give spots, one gives stripes, many give a maze. An approximation of reaction-diffusion, not a Gray-Scott run. Science: Reaction-diffusion (Turing) patterns select one wavelength; the balance of the waves gives spots, stripes or a maze, as across Heliconius and the map butterflies.",
  category: 'generate',
  tags: ['butterfly', 'wing', 'generator', 'Turing', 'reaction diffusion', 'spots', 'stripes', 'maze'],
  icon: 'Fingerprint',
  runsOn: 'portable',
  inputs: { shaped: { kind: 'data', type: 'string', description: "JSON list of specs with wing outlines, from bfly-wing-shape (or the output of another generator, to layer them)." } },
  outputs: {
    patterned: { kind: 'data', type: 'string', description: "The butterflies with wings[].strokes added." },
    report: { kind: 'data', type: 'string', description: 'Any wing the body failed on (empty when all is well).' },
  },
  props: {
    regime: {type: "string", default: "mixed", control: "select", options: [{value: "mixed", label: "mixed"},{value: "spots", label: "spots"},{value: "stripes", label: "stripes"},{value: "maze", label: "maze"}], label: "Regime", description: "mixed = from the butterfly's seed."},
    wavelength: {type: "float", default: 0.16, min: 0.06, max: 0.5, step: 0.005, label: "Wavelength", description: "Spacing of the pattern as a share of the wing width."},
    threshold: {type: "float", default: 0, min: -0.4, max: 0.4, step: 0.01, label: "Threshold", description: "Moves the iso-line: bigger spots or thinner ones."},
    layer: {type: "string", default: "add", control: "select", options: [{value: "add", label: "add"},{value: "replace", label: "replace"}], label: "Layer", description: "add keeps the strokes the wing already has; replace swaps them."},
    density: {type: "float", default: 1, min: 0.1, max: 4, step: 0.05, label: "Density", description: "Multiplies the reading's line budget."},
    only: {type: "string", default: "", label: "Only butterflies", description: "Indices this node touches, such as 18-26 or 0-8,108-116; empty = all."},
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const { json, failed } = applyBody(context.inputs.shaped, 'turing', P as unknown as Record<string, unknown>, P.layer as 'add' | 'replace', P.density, P.only);
  context.outputs.patterned.set(json);
  context.outputs.report.set(JSON.stringify({ node: 'turing', failed }));
}
