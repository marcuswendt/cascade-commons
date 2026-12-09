// sequence-book-look — the Human First p46 Arrival colour treatment for video/sequence frames (540p, cheap per frame).
// align toward Vikos -> partial plate tint -> tamed gradient domain -> grain by region (colour-sampling throw). No blur, no motion.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Sequence Book Look',
  description: 'Applies the book plates\' colour (Human First p46 Arrival chain) to one frame: tone aligned part of the way toward the Vikos plate (night moves less), a capped partial tint toward the plate\'s colours in smooth lit areas, the method-06 gradient domain blended under the photo at low strength (clouds stay white, sea keeps its colour, texture stays the photo), and region grain drawn as a short colour-sampling throw that refreshes each frame. With an EDL connected, statistics are measured once per shot (stills: the still; clips: the middle frame) and cached, so tone holds within a shot. Every strength is a prop.',
  category: 'adjust',
  tags: ['grade', 'grain', 'gradient domain', 'vikos', 'book', 'sequence', 'launch film'],
  icon: 'Sparkles',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'image', description: 'Frame to treat.' },
    edl: { kind: 'data', type: 'string', description: 'Optional EDL json path (sequence plan); gives per-shot statistics.' },
  },
  outputs: { image: { kind: 'data', type: 'image', description: 'The treated frame.' } },
  props: {
    frame: { type: 'int', default: 0, label: 'Frame (0-based)', description: 'Timeline frame; picks the shot and seeds the grain (use $F - 1).' },
    centreY: { type: 'float', default: 0.5, label: 'Crop centre (as conform)', description: 'Must match the conform node so the shot reference frame is the same.' },
    alignK: { type: 'float', default: 0.35, label: 'Align share toward Vikos', description: 'Share of the way the L 1-99% range moves to the Vikos plate (0.382-0.890); p46 used 0.35.' },
    alignChroma: { type: 'float', default: 0.9, label: 'Align chroma gain', description: 'Chroma multiplier after the align (p46: 0.9).' },
    vikosLo: { type: 'float', default: 0.382, label: 'Vikos L 1%', description: 'Measured OKLab L 1st percentile of the plate.' },
    vikosHi: { type: 'float', default: 0.89, label: 'Vikos L 99%', description: 'Measured OKLab L 99th percentile of the plate.' },
    nightK: { type: 'float', default: 0.3, label: 'Night align share (of alignK)', description: 'Dark shots (median L below nightLo) move only this share of alignK, so night stays night.' },
    nightLo: { type: 'float', default: 0.22, label: 'Night median L', description: 'Median OKLab L at or below which a shot counts as night.' },
    nightHi: { type: 'float', default: 0.45, label: 'Day median L', description: 'Median OKLab L at or above which the full alignK applies.' },
    maxStretch: { type: 'float', default: 1.35, label: 'Max tonal stretch', description: 'Cap on the align contrast stretch (flat video frames are not blown up).' },
    tint: { type: 'float', default: 0.35, label: 'Plate tint share', description: 'Share of the per-lightness colour difference to the Vikos plate applied in smooth lit areas (0 = off).' },
    tintMax: { type: 'float', default: 0.035, label: 'Plate tint cap (OKLab ab)', description: 'Largest colour shift the tint may make.' },
    gdStrength: { type: 'float', default: 0.5, label: 'Gradient domain strength', description: 'Tamed method-06 share: lightness over sky and smooth lower areas, colour in sky only (p46 tamed 0.5).' },
    gdLowColour: { type: 'float', default: 0, label: 'GD colour in lower smooth areas', description: '0 keeps the sea/ground colour the photo\'s (p46); raise to let GD colour in.' },
    hz: { type: 'float', default: 0.55, label: 'Horizon (share of height)', description: 'Sky prior above, lower prior below; also where the horizon haze grain band sits.' },
    texLo: { type: 'float', default: 0.006, label: 'Texture threshold low', description: 'Local gradient energy where an area starts to count as texture (kept as photo, no grain).' },
    texHi: { type: 'float', default: 0.02, label: 'Texture threshold high', description: 'Local gradient energy where an area is fully texture.' },
    grain: { type: 'float', default: 1, label: 'Grain (overall)', description: 'Overall grain multiplier; 0 = off.' },
    grainAmt: { type: 'float', default: 1.5, label: 'Grain field amount', description: 't_grain_field AMT (p46 1.5).' },
    grainVar: { type: 'float', default: 1.3, label: 'Grain field variation', description: 't_grain_field VAR: fbm swing of density (p46 1.3).' },
    grainShare: { type: 'float', default: 0.55, label: 'Grain hit share', description: 'Largest share of pixels thrown at full density (plates ~0.97; lower is subtler).' },
    throwMin: { type: 'float', default: 0.002, label: 'Throw min (share of width)', description: 'Shortest colour-sampling throw.' },
    throwVar: { type: 'float', default: 0.012, label: 'Throw variation (share of width)', description: 'Extra throw length from the fbm field; short throws keep the picture from warping.' },
    lumMix: { type: 'float', default: 0.5, label: 'Thrown lightness mix', description: 'How much of the thrown pixel\'s lightness a hit takes (hue/chroma always come from it).' },
    darkClamp: { type: 'float', default: 0.025, label: 'Max darkening of a hit (OKLab L)', description: 'A hit never darkens more than this (no dirt in skies; p46 SKYDK).' },
    cloudChroma: { type: 'float', default: 1.15, label: 'Cloud chroma gain', description: 'Chroma gain of hits inside clouds (p46 v3b SKC 1.15: white with cyan speckle).' },
    mono: { type: 'float', default: 0.012, label: 'Mono grain (OKLab L std)', description: 'Fine luminance grain at full density.' },
    wCloud: { type: 'float', default: 1, label: 'Weight: clouds', description: 'Grain region weight for bright neutral clouds.' },
    wHaze: { type: 'float', default: 0.7, label: 'Weight: horizon haze', description: 'Grain region weight in the band at hz.' },
    wSky: { type: 'float', default: 0.45, label: 'Weight: sky', description: 'Grain region weight for smooth areas above hz.' },
    wLow: { type: 'float', default: 0.35, label: 'Weight: smooth lower (sea)', description: 'Grain region weight for smooth areas below hz.' },
    wTex: { type: 'float', default: 0, label: 'Weight: texture (land, faces)', description: 'Grain region weight on texture; 0 keeps land and detail clean.' },
    seed: { type: 'int', default: 46, label: 'Seed', description: 'Grain seed; the hit pattern also changes every frame.' },
    out: { type: 'string', default: '', label: 'Output png', description: 'Empty = renders/launch-film-sequence-book/_work/look.<frame>.png.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const image = context.inputs.image;
  if (!image) return;
  const edl = (context.inputs.edl as string | undefined) || '';
  const r = (await runStage('sequence_book_look', { ...context.props, image, edl })) as { image: unknown };
  context.outputs.image.set(r.image as never);
}
