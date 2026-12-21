// bfly-fx-face — Wing Face. The underside of Kallima (dead-leaf butterfly) is a different program: one midrib that ignores the wing veins, slanted lateral veins, lichen specks.
// Effect 14 of the 113 Spring butterfly set (21 Dec 2026), from the research note "Butterfly wing patterns: science to pattern generators".
// The drawing is the "face" body in lib/butterfly-gens.ts (the same body runs on the web canvas); this node holds the parameters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { applyBody } from '../../lib/butterfly-gens';

export const definition = {
  apiVersion: 1,
  label: "Wing Face",
  description: "Effect: turns the wing into its underside: a double midrib from the root to the wing's farthest point (forewing tip, hindwing tail), curved lateral veins, lichen blotches and specks, keeping some of the original strokes if asked. Science: The underside of Kallima (dead-leaf butterfly) is a different program: one midrib that ignores the wing veins, slanted lateral veins, lichen specks.",
  category: 'adjust',
  tags: ['butterfly', 'wing', 'effect', 'Kallima', 'underside', 'leaf mimic', 'camouflage', 'effect'],
  icon: 'Leaf',
  runsOn: 'portable',
  inputs: { patterned: { kind: 'data', type: 'string', description: "JSON list of butterflies with wings[].strokes, from any bfly-gen-* or bfly-wing-pattern node." } },
  outputs: {
    patterned: { kind: 'data', type: 'string', description: "The same butterflies with their wing strokes changed." },
    report: { kind: 'data', type: 'string', description: 'Any wing the body failed on (empty when all is well).' },
  },
  props: {
    whole: {type: "bool", default: false, label: "One leaf", description: "One midrib from the forewing tip to the hindwing tail, shared by both wings, so the closed butterfly reads as one leaf (Kallima). Off: each wing is its own small leaf."},
    through: {type: "float", default: 0.3, min: 0, max: 1, step: 0.01, label: "Through the base", description: "One leaf: how close the shared midrib passes to the wing root (0 = through the root, 1 = straight tip to tail)."},
    keep: {type: "float", default: 0, min: 0, max: 1, step: 0.05, label: "Keep", description: "Share of the original strokes to keep."},
    midrib: {type: "bool", default: true, label: "Midrib", description: "Draw the midrib."},
    veins: {type: "int", default: 0, min: 0, max: 30, label: "Lateral veins", description: "0 = from the reading's intensity."},
    slant: {type: "float", default: 0.75, min: 0.2, max: 1.4, step: 0.01, label: "Slant", description: "Angle of the lateral veins to the midrib, in radians."},
    rib: {type: "float", default: 0.007, min: 0, max: 0.03, step: 0.001, label: "Midrib width", description: "Half-gap between the two midrib lines."},
    reach: {type: "float", default: 0.38, min: 0.1, max: 0.8, step: 0.01, label: "Vein reach", description: "Length of the lateral veins from the midrib."},
    curve: {type: "float", default: 0.5, min: 0, max: 1.2, step: 0.05, label: "Vein curve", description: "How far each lateral vein bends toward the wing tip, in radians."},
    blotches: {type: "int", default: 3, min: 0, max: 20, label: "Lichen blotches", description: "Wobbly ringed patches, like lichen or mould on a dead leaf."},
    blotchSize: {type: "float", default: 0.07, min: 0.02, max: 0.2, step: 0.005, label: "Blotch size", description: "Blotch radius as a share of the wing length."},
    bow: {type: "float", default: 0.04, min: 0, max: 0.15, step: 0.005, label: "Midrib bow", description: "How far the midrib bows out of a straight line, as a share of the wing length."},
    specks: {type: "float", default: 2, min: 0, max: 10, step: 0.1, label: "Specks", description: "Lichen dots per unit of the reading's line budget."},
    density: {type: "float", default: 1, min: 0.1, max: 4, step: 0.05, label: "Density", description: "Multiplies the reading's line budget."},
    only: {type: "string", default: "", label: "Only butterflies", description: "Indices this node touches, such as 18-26 or 0-8,108-116; empty = all."},
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const { json, failed } = applyBody(context.inputs.patterned, 'face', P as unknown as Record<string, unknown>, 'replace', P.density, P.only);
  context.outputs.patterned.set(json);
  context.outputs.report.set(JSON.stringify({ node: 'face', failed }));
}
