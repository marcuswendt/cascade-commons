import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const ROOT = fileURLToPath(new URL("../nodes", import.meta.url)); // commons/nodes
const F = (def, min, max, step, label, description) => ({ type: "float", default: def, min, max, step, label, description });
const I = (def, min, max, label, description) => ({ type: "int", default: def, min, max, label, description });
const B = (def, label, description) => ({ type: "bool", default: def, label, description });
const S = (def, options, label, description) => ({ type: "string", default: def, control: "select", options: options.map((o) => ({ value: o, label: o })), label, description });
const N = [
 { id: "venation", kind: "gen", n: 1, label: "Wing Venation", icon: "GitBranch", tags: ["venation", "veins", "Comstock-Needham"],
   science: "Nymphalid venation: veins branch from the wing root and the spaces between them are the cells every other pattern is drawn in.",
   description: "Draws a branching vein tree from the wing root, side branches included. The cells between veins are where the other generators put their marks.",
   props: { veins: I(0, 0, 40, "Veins", "Main veins from the root; 0 = from the reading's intensity."), branches: I(2, 0, 8, "Branches", "Side branches per vein."), bend: F(0.2, 0, 0.6, 0.01, "Bend", "How far the veins curve.") } },
 { id: "bands", kind: "gen", n: 2, label: "Wing Symmetry Bands", icon: "Rows3", tags: ["bands", "symmetry systems", "stripes"],
   science: "Nymphalid groundplan: three symmetry systems (basal, central, border), each a band with paired lines either side of its axis.",
   description: "Draws paired contour lines either side of up to three band axes (basal, central, border) across the wing.",
   props: { basal: B(true, "Basal system", "Draw the band nearest the root."), central: B(true, "Central system", "Draw the middle band."), border: B(true, "Border system", "Draw the band near the margin."), width: F(0.022, 0.005, 0.06, 0.001, "Line spacing", "Distance between the paired lines, as a share of the wing."), lines: I(0, 0, 12, "Lines each side", "0 = from the reading's intensity.") } },
 { id: "eyespot", kind: "gen", n: 4, label: "Wing Eyespots", icon: "Target", tags: ["eyespot", "rings", "organiser focus"],
   science: "An eyespot is a ring pattern read off a signal from one focus in a cell; only some cells carry a focus.",
   description: "Puts concentric rings round a focus inside chosen cells, so each ring set stays inside its own cell.",
   props: { rings: I(4, 1, 8, "Rings", "Rings per eyespot."), size: F(0.46, 0.1, 0.9, 0.01, "Size", "Radius as a share of half the cell width."), chance: F(0.6, 0, 1, 0.01, "Share of cells", "Chance a cell carries an eyespot (the last two always do)."), focus: F(0.62, 0.3, 0.9, 0.01, "Focus radius", "Where in the cell, root (0) to margin (1)."), scatter: F(1, 0, 2, 0.05, "Scatter", "Random shift of the focus along the cell."), veins: B(true, "Draw veins", "Draw the cell walls too.") } },
 { id: "veinshadow", kind: "gen", n: 5, label: "Wing Vein Shadow", icon: "Waves", tags: ["vein shadow", "gradient", "hatching"],
   science: "In whites, sulphurs and the monarch, a signal spreads from each vein into the cell and darkens it, strongest at the vein.",
   description: "Draws short strokes that spread out of each vein into both neighbouring cells, fading with distance from the root.",
   props: { spread: F(0.35, 0.05, 0.9, 0.01, "Spread", "How far the signal reaches into the cell, as a share of its width."), density: F(1, 0.2, 3, 0.05, "Density", "Strokes along each vein.") } },
 { id: "turing", kind: "gen", n: 6, label: "Wing Turing Field", icon: "Fingerprint", tags: ["Turing", "reaction diffusion", "spots", "stripes", "maze"],
   science: "Reaction-diffusion (Turing) patterns select one wavelength; the balance of the waves gives spots, stripes or a maze, as across Heliconius and the map butterflies.",
   description: "Sums waves of one wavelength and draws the iso-line: three waves give spots, one gives stripes, many give a maze. An approximation of reaction-diffusion, not a Gray-Scott run.",
   props: { regime: S("mixed", ["mixed", "spots", "stripes", "maze"], "Regime", "mixed = from the butterfly's seed."), wavelength: F(0.16, 0.06, 0.5, 0.005, "Wavelength", "Spacing of the pattern as a share of the wing width."), threshold: F(0, -0.4, 0.4, 0.01, "Threshold", "Moves the iso-line: bigger spots or thinner ones.") } },
 { id: "switches", kind: "gen", n: 7, label: "Wing Toolkit Switches", icon: "ToggleRight", tags: ["optix", "WntA", "cortex", "Heliconius", "mimicry"],
   science: "A few toolkit genes (optix, WntA, cortex) switch whole colour regions on or off; mimic races differ by one switch.",
   description: "Three named regions, each on or off and each with its own line texture: an optix hatch patch, a WntA bar, a cortex stipple.",
   props: { fromSeed: B(false, "On or off from the seed", "Each butterfly gets its own combination of switches, like a Heliconius race."), optix: B(true, "Optix patch", "Hatched patch on the forewing."), wnta: B(true, "WntA bar", "A bar on the hindwing, a band on the forewing."), cortex: B(false, "Cortex stipple", "Dotted region near the root of the hindwing and the front of the forewing."), edge: F(0.03, 0, 0.1, 0.005, "Edge wave", "Wave in the region edges."), gap: F(0.022, 0.008, 0.06, 0.001, "Line gap", "Spacing of the hatch lines.") } },
 { id: "chevrons", kind: "gen", n: 8, label: "Wing Marginal Chevrons", icon: "ChevronsDown", tags: ["chevrons", "border system", "margin"],
   science: "The border and submarginal systems repeat one mark per cell along the margin: crescents, chevrons or dots.",
   description: "Draws one chevron per cell in one or more rows following the margin.",
   props: { rows: I(2, 1, 5, "Rows", "Rows along the margin."), depth: F(0.07, 0.01, 0.2, 0.005, "Depth", "How deep each chevron points."), rowGap: F(0.12, 0.04, 0.3, 0.005, "Row gap", "Distance between rows."), midline: B(true, "Submarginal line", "Draw a line behind the chevrons.") } },
 { id: "scales", kind: "gen", n: 9, label: "Wing Scale Mosaic", icon: "Grid3x3", tags: ["scales", "mosaic", "halftone", "pixels"],
   science: "A wing is a mosaic of tiny overlapping scales in rows, each scale one colour; the pattern is which scales are which.",
   description: "Draws overlapping scales as small arcs in rows on rings from the root, kept or dropped by a banded field: a halftone made of scales.",
   props: { size: F(0.062, 0.02, 0.15, 0.002, "Scale size", "Scale width as a share of the wing."), coverage: F(0.65, 0.1, 1, 0.01, "Coverage", "Share of the wing covered."), bands: F(10, 2, 30, 0.5, "Bands", "How many coverage bands from root to margin.") } },
 { id: "ridges", kind: "gen", n: 10, label: "Wing Ridge Interference", icon: "AlignJustify", tags: ["Morpho", "interference", "moire", "structural colour", "ridges"],
   science: "Structural colour (Morpho): ridges and lamellae a few hundred nanometres apart interfere with light; two layers slightly out of register give a moire.",
   description: "Draws very fine parallel lines and a second layer at a slight angle, so they beat against each other.",
   props: { lines: I(0, 0, 200, "Lines", "Lines per layer; 0 = from the reading's intensity."), angle: F(30, 0, 180, 1, "Angle", "Line angle in degrees."), spread: F(40, 0, 180, 1, "Angle spread", "Random extra angle per butterfly, in degrees."), shift: F(4.5, 0.5, 20, 0.1, "Layer shift", "Angle between layers, in degrees."), layers: I(2, 1, 4, "Layers", "How many layers."), border: F(0.16, 0, 0.4, 0.01, "Dark rim", "Share of the wing, from the edge in, drawn as a dense cross-hatch (the dark Morpho margin); 0 = none."), rimGap: F(0.5, 0.2, 2, 0.05, "Rim gap", "Rim line spacing as a multiple of the ridge spacing.") } },
 { id: "crystals", kind: "gen", n: 11, label: "Wing Crystal Domains", icon: "Hexagon", tags: ["gyroid", "photonic crystal", "hairstreak", "Voronoi"],
   science: "Green hairstreak scales hold gyroid photonic crystals in domains, each tilted differently, so the colour is structural and grainy.",
   description: "Splits the wing into Voronoi cells and fills each with parallel lines at its own angle, like a polycrystal.",
   props: { domains: I(0, 0, 40, "Domains", "Number of domains; 0 = from the reading's intensity."), gap: F(0.022, 0.008, 0.06, 0.001, "Line gap", "Spacing of lines inside a domain."), spread: F(1, 0, 1, 0.05, "Angle spread", "How different the domain angles are (0 = all the same, 1 = free).") } },
 { id: "glasswing", kind: "gen", n: 12, label: "Wing Glasswing", icon: "Square", tags: ["glasswing", "transparent", "nanopillars", "Greta oto"],
   science: "Greta oto's clear panes are scale-free membrane with nanopillars that cut reflection; only the veins and rim keep their colour.",
   description: "Leaves the cells empty: veins, a rim band and a stipple that thickens toward the edge.",
   props: { veins: I(0, 0, 40, "Veins", "0 = from the reading's intensity."), rim: F(0.9, 0.6, 0.98, 0.01, "Rim from", "Where the rim band starts, root (0) to margin (1)."), stipple: F(8, 0, 30, 0.5, "Stipple", "Dots per unit of the reading's line budget."), falloff: F(5, 1, 10, 0.1, "Falloff", "How sharply the stipple gathers at the edge.") } },
 { id: "dislocation", kind: "fx", n: 3, label: "Wing Dislocation", icon: "MoveHorizontal", tags: ["dislocation", "steps", "cells", "effect"],
   science: "Each intervein cell computes its own pattern, so a band that crosses the wing steps sideways at every vein (dislocation).",
   description: "Effect: shifts whatever pattern the wing already has by a different amount in each intervein cell and breaks the strokes at the veins, so bands step.",
   props: { cells: I(7, 3, 14, "Cells", "Cells across the wing."), amount: F(0.15, 0, 0.5, 0.005, "Amount", "Largest shift, as a share of the radius.") } },
 { id: "season", kind: "fx", n: 13, label: "Wing Season", icon: "Sun", tags: ["Bicyclus", "polyphenism", "season", "eyespot size", "effect"],
   science: "In Bicyclus anynana, temperature while the wing develops sets eyespot size: small and few in the dry season, large and ringed in the wet season.",
   description: "Effect: shrinks or grows every small mark (rings, dots) about its own centre, dry (small) to wet (large). With From index on, a row of butterflies runs from dry to wet.",
   props: { season: F(0.5, 0, 1, 0.01, "Season", "0 = dry, 1 = wet."), fromIndex: B(false, "Season from the index", "Run dry to wet across each group of butterflies (Per group)."), per: I(9, 2, 64, "Per group", "Butterflies in a group, for From index."), dry: F(0.35, 0.1, 1, 0.01, "Dry scale", "Size of a mark in the dry form."), wet: F(1.25, 1, 2.5, 0.01, "Wet scale", "Size of a mark in the wet form."), markMax: F(0.22, 0.05, 1, 0.01, "Largest mark", "Strokes longer than this (veins, outline) are left alone.") } },
 { id: "face", kind: "fx", n: 14, label: "Wing Face", icon: "Leaf", tags: ["Kallima", "underside", "leaf mimic", "camouflage", "effect"],
   science: "The underside of Kallima (dead-leaf butterfly) is a different program: one midrib that ignores the wing veins, slanted lateral veins, lichen specks.",
   description: "Effect: turns the wing into its underside: a double midrib from the root to the wing's farthest point (forewing tip, hindwing tail), curved lateral veins, lichen blotches and specks, keeping some of the original strokes if asked.",
   props: { whole: B(false, "One leaf", "One midrib from the forewing tip to the hindwing tail, shared by both wings, so the closed butterfly reads as one leaf (Kallima). Off: each wing is its own small leaf."), through: F(0.3, 0, 1, 0.01, "Through the base", "One leaf: how close the shared midrib passes to the wing root (0 = through the root, 1 = straight tip to tail)."), keep: F(0, 0, 1, 0.05, "Keep", "Share of the original strokes to keep."), midrib: B(true, "Midrib", "Draw the midrib."), veins: I(0, 0, 30, "Lateral veins", "0 = from the reading's intensity."), slant: F(0.75, 0.2, 1.4, 0.01, "Slant", "Angle of the lateral veins to the midrib, in radians."), rib: F(0.007, 0, 0.03, 0.001, "Midrib width", "Half-gap between the two midrib lines."), reach: F(0.38, 0.1, 0.8, 0.01, "Vein reach", "Length of the lateral veins from the midrib."), curve: F(0.5, 0, 1.2, 0.05, "Vein curve", "How far each lateral vein bends toward the wing tip, in radians."), blotches: I(3, 0, 20, "Lichen blotches", "Wobbly ringed patches, like lichen or mould on a dead leaf."), blotchSize: F(0.07, 0.02, 0.2, 0.005, "Blotch size", "Blotch radius as a share of the wing length."), bow: F(0.04, 0, 0.15, 0.005, "Midrib bow", "How far the midrib bows out of a straight line, as a share of the wing length."), specks: F(2, 0, 10, 0.1, "Specks", "Lichen dots per unit of the reading's line budget.") } },
];
const lit = (v) => JSON.stringify(v).replace(/"([a-zA-Z_]+)":/g, "$1: ").replace(/,"/g, ", ").replace(/\{"/g, "{ ");
for (const n of N) {
  const gen = n.kind === "gen", dir = `${ROOT}/bfly-${gen ? "gen" : "fx"}-${n.id}`;
  mkdirSync(dir, { recursive: true });
  const common = gen
    ? { layer: S("add", ["add", "replace"], "Layer", "add keeps the strokes the wing already has; replace swaps them."), density: F(1, 0.1, 4, 0.05, "Density", "Multiplies the reading's line budget."), only: { type: "string", default: "", label: "Only butterflies", description: "Indices this node touches, such as 18-26 or 0-8,108-116; empty = all." } }
    : { density: F(1, 0.1, 4, 0.05, "Density", "Multiplies the reading's line budget."), only: { type: "string", default: "", label: "Only butterflies", description: "Indices this node touches, such as 18-26 or 0-8,108-116; empty = all." } };
  const props = { ...n.props, ...common };
  const propsSrc = Object.entries(props).map(([k, v]) => `    ${k}: ${JSON.stringify(v).replace(/"([a-zA-Z_]+)":/g, "$1: ").replace(/,(?=\w+: )/g, ", ")},`).join("\n");
  const inp = gen ? "shaped" : "patterned";
  const inDesc = gen ? "JSON list of specs with wing outlines, from bfly-wing-shape (or the output of another generator, to layer them)." : "JSON list of butterflies with wings[].strokes, from any bfly-gen-* or bfly-wing-pattern node.";
  const text = `// bfly-${gen ? "gen" : "fx"}-${n.id} — ${n.label}. ${n.science}
// ${gen ? "Generator" : "Effect"} ${n.n} of the 113 Spring butterfly set (21 Dec 2026), from the research note "Butterfly wing patterns: science to pattern generators".
// The drawing is the "${n.id}" body in lib/butterfly-gens.ts (the same body runs on the web canvas); this node holds the parameters.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { applyBody } from '../../lib/butterfly-gens';

export const definition = {
  apiVersion: 1,
  label: ${JSON.stringify(n.label)},
  description: ${JSON.stringify(n.description + " Science: " + n.science)},
  category: ${gen ? "'generate'" : "'adjust'"},
  tags: ${JSON.stringify(["butterfly", "wing", gen ? "generator" : "effect", ...n.tags]).replace(/","/g, "', '").replace(/^\["/, "['").replace(/"\]$/, "']")},
  icon: '${n.icon}',
  runsOn: 'portable',
  inputs: { ${inp}: { kind: 'data', type: 'string', description: ${JSON.stringify(inDesc)} } },
  outputs: {
    patterned: { kind: 'data', type: 'string', description: ${JSON.stringify(gen ? "The butterflies with wings[].strokes added." : "The same butterflies with their wing strokes changed.")} },
    report: { kind: 'data', type: 'string', description: 'Any wing the body failed on (empty when all is well).' },
  },
  props: {
${propsSrc}
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const { json, failed } = applyBody(context.inputs.${inp}, '${n.id}', P as unknown as Record<string, unknown>, ${gen ? "P.layer as 'add' | 'replace'" : "'replace'"}, P.density, P.only);
  context.outputs.patterned.set(json);
  context.outputs.report.set(JSON.stringify({ node: '${n.id}', failed }));
}
`;
  writeFileSync(`${dir}/index.ts`, text);
}
console.log(N.length, "nodes written");
