// Today's failures. This list may only shrink (see library.test.ts).
export const ALLOW_LINT: Record<string, true> = {

};

// Nodes with no golden yet. Shrink-only. Reasons for each: tests/GOLDEN-SKIPS.md.
export const ALLOW_GOLDEN: string[] = [
  'cloud-view-source',
  'cloud-volume-gpu',
  'fal-video',
  'frames-to-video',
  'gradient-domain',
  'nano-banana',
  'nc-header',
  'ntl-details',
  'ntl-grime-dress',
  'ntl-inflate',
  'ntl-inflate-gpu-pack',
  'ntl-sign-grade',
  'ntl-sign-looks',
  'ntl-sign-route',
  'ntl-tunnel-layout',
  'ntl-tunnel-layout-v2',
  'ntl-twist',
  'ntl-type',
  'ntl-type-stretch',
  'ntl-type-voice',
  'poster-sheet',
  'raking-light',
  'still-tiff-export',
  'streetview-fetch',
  'streetview-panos',
  'streetview-route',
  'streetview-shots',
  'video-contact-sheet',
  'video-drift-correct',
  'video-flow',
  'video-grain',
  'video-scale',
  'views-contact-sheet',
  'vikos-bake',
  'vikos-view-guide',
  'vikos-views-spec',
];
