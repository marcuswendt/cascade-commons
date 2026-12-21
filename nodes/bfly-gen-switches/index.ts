// bfly-gen-switches — Wing Toolkit Switches. A few toolkit genes (optix, WntA, cortex) switch whole colour regions on or off; mimic races differ by one switch.
// Generator 7 of the 113 Spring butterfly set (21 Dec 2026), from the research note "Butterfly wing patterns: science to pattern generators".
// The drawing is the "switches" body in lib/butterfly-gens.ts (the same body runs on the web canvas); this node holds the parameters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { applyBody } from '../../lib/butterfly-gens';

export const definition = {
  apiVersion: 1,
  label: "Wing Toolkit Switches",
  description: "Three named regions, each on or off and each with its own line texture: an optix hatch patch, a WntA bar, a cortex stipple. Science: A few toolkit genes (optix, WntA, cortex) switch whole colour regions on or off; mimic races differ by one switch.",
  category: 'generate',
  tags: ['butterfly', 'wing', 'generator', 'optix', 'WntA', 'cortex', 'Heliconius', 'mimicry'],
  icon: 'ToggleRight',
  runsOn: 'portable',
  inputs: { shaped: { kind: 'data', type: 'string', description: "JSON list of specs with wing outlines, from bfly-wing-shape (or the output of another generator, to layer them)." } },
  outputs: {
    patterned: { kind: 'data', type: 'string', description: "The butterflies with wings[].strokes added." },
    report: { kind: 'data', type: 'string', description: 'Any wing the body failed on (empty when all is well).' },
  },
  props: {
    fromSeed: {type: "bool", default: false, label: "On or off from the seed", description: "Each butterfly gets its own combination of switches, like a Heliconius race."},
    optix: {type: "bool", default: true, label: "Optix patch", description: "Hatched patch on the forewing."},
    wnta: {type: "bool", default: true, label: "WntA bar", description: "A bar on the hindwing, a band on the forewing."},
    cortex: {type: "bool", default: false, label: "Cortex stipple", description: "Dotted region near the root of the hindwing and the front of the forewing."},
    edge: {type: "float", default: 0.03, min: 0, max: 0.1, step: 0.005, label: "Edge wave", description: "Wave in the region edges."},
    gap: {type: "float", default: 0.022, min: 0.008, max: 0.06, step: 0.001, label: "Line gap", description: "Spacing of the hatch lines."},
    layer: {type: "string", default: "add", control: "select", options: [{value: "add", label: "add"},{value: "replace", label: "replace"}], label: "Layer", description: "add keeps the strokes the wing already has; replace swaps them."},
    density: {type: "float", default: 1, min: 0.1, max: 4, step: 0.05, label: "Density", description: "Multiplies the reading's line budget."},
    only: {type: "string", default: "", label: "Only butterflies", description: "Indices this node touches, such as 18-26 or 0-8,108-116; empty = all."},
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const { json, failed } = applyBody(context.inputs.shaped, 'switches', P as unknown as Record<string, unknown>, P.layer as 'add' | 'replace', P.density, P.only);
  context.outputs.patterned.set(json);
  context.outputs.report.set(JSON.stringify({ node: 'switches', failed }));
}
