// bfly-gen-crystals — Wing Crystal Domains. Green hairstreak scales hold gyroid photonic crystals in domains, each tilted differently, so the colour is structural and grainy.
// Generator 11 of the 113 Spring butterfly set (21 Dec 2026), from the research note "Butterfly wing patterns: science to pattern generators".
// The drawing is the "crystals" body in lib/butterfly-gens.ts (the same body runs on the web canvas); this node holds the parameters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { applyBody } from '../../lib/butterfly-gens';

export const definition = {
  apiVersion: 1,
  label: "Wing Crystal Domains",
  description: "Splits the wing into Voronoi cells and fills each with parallel lines at its own angle, like a polycrystal. Science: Green hairstreak scales hold gyroid photonic crystals in domains, each tilted differently, so the colour is structural and grainy.",
  category: 'generate',
  tags: ['butterfly', 'wing', 'generator', 'gyroid', 'photonic crystal', 'hairstreak', 'Voronoi'],
  icon: 'Hexagon',
  runsOn: 'portable',
  inputs: { shaped: { kind: 'data', type: 'string', description: "JSON list of specs with wing outlines, from bfly-wing-shape (or the output of another generator, to layer them)." } },
  outputs: {
    patterned: { kind: 'data', type: 'string', description: "The butterflies with wings[].strokes added." },
    report: { kind: 'data', type: 'string', description: 'Any wing the body failed on (empty when all is well).' },
  },
  props: {
    domains: {type: "int", default: 0, min: 0, max: 40, label: "Domains", description: "Number of domains; 0 = from the reading's intensity."},
    gap: {type: "float", default: 0.022, min: 0.008, max: 0.06, step: 0.001, label: "Line gap", description: "Spacing of lines inside a domain."},
    spread: {type: "float", default: 1, min: 0, max: 1, step: 0.05, label: "Angle spread", description: "How different the domain angles are (0 = all the same, 1 = free)."},
    layer: {type: "string", default: "add", control: "select", options: [{value: "add", label: "add"},{value: "replace", label: "replace"}], label: "Layer", description: "add keeps the strokes the wing already has; replace swaps them."},
    density: {type: "float", default: 1, min: 0.1, max: 4, step: 0.05, label: "Density", description: "Multiplies the reading's line budget."},
    only: {type: "string", default: "", label: "Only butterflies", description: "Indices this node touches, such as 18-26 or 0-8,108-116; empty = all."},
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const { json, failed } = applyBody(context.inputs.shaped, 'crystals', P as unknown as Record<string, unknown>, P.layer as 'add' | 'replace', P.density, P.only);
  context.outputs.patterned.set(json);
  context.outputs.report.set(JSON.stringify({ node: 'crystals', failed }));
}
