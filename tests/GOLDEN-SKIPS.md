# Nodes without a golden

Goldens live in `tests/goldens/<node>/`. These nodes are listed in `ALLOW_GOLDEN` (`tests/library-allowlist.ts`) because they cannot have one yet. The list may only shrink.

On 21 Dec 2026 the project-only nodes moved out of commons to the projects that use them (see `MOVED.md`); their golden skips went with them.

## Paid or keyed, nothing to hash when disabled

- `nano-banana`, `fal-video`.

## No image output, so the harness cannot hash

- `frames-to-video`, `video-contact-sheet`.

## No golden yet

- `ui-wireframe`: stayed in commons on 21 Dec because a second project uses it; it needs an example graph and a golden.

A node that only writes files can still have a golden: list the files in `tests/goldens/<node>/files.json` and the harness hashes them.

## Counts

- Library nodes: 16.
- With a golden: 10.
- Without: 6 (2 paid, 2 no image output, 1 to write, and `pdf-page-render`, which is not yet listed here or in `ALLOW_GOLDEN`, so `library.test.ts` fails until it gets a golden).
