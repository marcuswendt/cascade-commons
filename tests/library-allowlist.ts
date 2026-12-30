// Today's failures. This list may only shrink (see library.test.ts).
export const ALLOW_LINT: Record<string, true> = {

};

// Nodes with no golden yet. Shrink-only. Reasons for each: tests/GOLDEN-SKIPS.md.
export const ALLOW_GOLDEN: string[] = [
  'fal-video',
  'frames-to-video',
  'nano-banana',
  'ui-wireframe',
  'video-contact-sheet',
];
