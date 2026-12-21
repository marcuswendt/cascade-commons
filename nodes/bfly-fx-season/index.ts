// bfly-fx-season — Wing Season. In Bicyclus anynana, temperature while the wing develops sets eyespot size: small and few in the dry season, large and ringed in the wet season.
// Effect 13 of the 113 Spring butterfly set (21 Dec 2026), from the research note "Butterfly wing patterns: science to pattern generators".
// The drawing is the "season" body in lib/butterfly-gens.ts (the same body runs on the web canvas); this node holds the parameters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { applyBody } from '../../lib/butterfly-gens';

export const definition = {
  apiVersion: 1,
  label: "Wing Season",
  description: "Effect: shrinks or grows every small mark (rings, dots) about its own centre, dry (small) to wet (large). With From index on, a row of butterflies runs from dry to wet. Science: In Bicyclus anynana, temperature while the wing develops sets eyespot size: small and few in the dry season, large and ringed in the wet season.",
  category: 'adjust',
  tags: ['butterfly', 'wing', 'effect', 'Bicyclus', 'polyphenism', 'season', 'eyespot size', 'effect'],
  icon: 'Sun',
  runsOn: 'portable',
  inputs: { patterned: { kind: 'data', type: 'string', description: "JSON list of butterflies with wings[].strokes, from any bfly-gen-* or bfly-wing-pattern node." } },
  outputs: {
    patterned: { kind: 'data', type: 'string', description: "The same butterflies with their wing strokes changed." },
    report: { kind: 'data', type: 'string', description: 'Any wing the body failed on (empty when all is well).' },
  },
  props: {
    season: {type: "float", default: 0.5, min: 0, max: 1, step: 0.01, label: "Season", description: "0 = dry, 1 = wet."},
    fromIndex: {type: "bool", default: false, label: "Season from the index", description: "Run dry to wet across each group of butterflies (Per group)."},
    per: {type: "int", default: 9, min: 2, max: 64, label: "Per group", description: "Butterflies in a group, for From index."},
    dry: {type: "float", default: 0.35, min: 0.1, max: 1, step: 0.01, label: "Dry scale", description: "Size of a mark in the dry form."},
    wet: {type: "float", default: 1.25, min: 1, max: 2.5, step: 0.01, label: "Wet scale", description: "Size of a mark in the wet form."},
    markMax: {type: "float", default: 0.22, min: 0.05, max: 1, step: 0.01, label: "Largest mark", description: "Strokes longer than this (veins, outline) are left alone."},
    density: {type: "float", default: 1, min: 0.1, max: 4, step: 0.05, label: "Density", description: "Multiplies the reading's line budget."},
    only: {type: "string", default: "", label: "Only butterflies", description: "Indices this node touches, such as 18-26 or 0-8,108-116; empty = all."},
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const { json, failed } = applyBody(context.inputs.patterned, 'season', P as unknown as Record<string, unknown>, 'replace', P.density, P.only);
  context.outputs.patterned.set(json);
  context.outputs.report.set(JSON.stringify({ node: 'season', failed }));
}
