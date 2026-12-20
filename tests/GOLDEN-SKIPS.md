# Nodes without a golden

Goldens live in `tests/goldens/<node>/`. These nodes are listed in `ALLOW_GOLDEN` (`tests/library-allowlist.ts`) because they cannot have one yet. The list may only shrink.

The Nike NTL nodes (`ntl-*`), their graphs, libs and goldens moved to their own repo on 20 Dec 2026; their golden skips moved with them.

## Network

- `nc-header`: fonts return 404.
- `streetview-fetch`, `streetview-panos`, `streetview-route`, `streetview-shots`: need the Google key.

## Paid or keyed, nothing to hash when disabled

- `nano-banana`, `fal-video`.

## Node bugs blocking cook (architecture lint)

- `cloud-volume-gpu`: uses `document` at line 152.

## Missing gitignored asset

- `raking-light`: `renders/plotter-social/_assets/wordmark.webp`.

## Unstable output

- `still-tiff-export`: the written file hashed differently between cooks of the same graph. (Its sibling `image-export-tiff` is stable and golden.)

## No image output, so the harness cannot hash

- `cloud-view-source`, `frames-to-video`, `gradient-domain`, `video-contact-sheet`, `video-drift-correct`, `video-flow`, `video-grain`, `video-scale`, `views-contact-sheet`, `vikos-bake`, `vikos-views-spec`.

A node that only writes files can still have a golden: list the files in `tests/goldens/<node>/files.json` and the harness hashes them (`poster-sheet` and `vikos-view-guide` do this). `vikos-view-guide` reads `tests/fixtures/vikos/views.json`, written by a one-node `project.vikos-views-spec` graph; its height and albedo plates are the `depth.png` and `photo.png` fixtures.

## Counts

- Library nodes: 59.
- With a golden: 38.
- Without: 21 (5 network, 2 paid, 1 lint bug, 1 missing asset, 1 unstable, 11 uncovered).
