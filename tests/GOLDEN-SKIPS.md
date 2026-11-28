# Nodes without a golden

Goldens live in `tests/goldens/<node>/`. These nodes are listed in `ALLOW_GOLDEN` (`tests/library-allowlist.ts`) because they cannot have one yet. The list may only shrink.

## Network

- `nc-header`: fonts return 404.
- `ntl-type-voice`: fonts come from GitHub or the Mac fallback, so the hash differs per machine.
- `streetview-fetch`, `streetview-panos`, `streetview-route`, `streetview-shots`: need the Google key.

## Paid or keyed, nothing to hash when disabled

- `nano-banana`, `fal-video`, `ntl-grime-dress`.

## WebGL2 unavailable headless

- `ntl-type-stretch` (WebGL2 only, not ported to WebGPU). `ntl-type`, `ntl-twist`, `ntl-inflate-gpu` and `ntl-colour-flood` now render on WebGPU through Dawn and have goldens.

## Node bugs blocking cook (architecture lint)

- `ntl-type-stretch`: module-level values at line 19.
- `cloud-volume-gpu`: uses `document` at line 152.

## Missing gitignored asset

- `raking-light`: `renders/plotter-social/_assets/wordmark.webp`.
- `ntl-inflate`, `ntl-inflate-gpu-pack`: need an HDRI under `assets/`.

## Unstable output

- `still-tiff-export`: the written file hashed differently between cooks of the same graph. (Its sibling `image-export-tiff` is stable and golden.)

## No image output, so the harness cannot hash

Covered by chain goldens (`ntl-tunnel-signs`, `ntl-tunnel-signs-v2`, `ntl-details-layer`, `ntl-huge-letters`):

- `ntl-sign-route`, `ntl-sign-grade`, `ntl-sign-looks`, `ntl-tunnel-layout`, `ntl-tunnel-layout-v2`, `ntl-details`.

Not covered:

- `cloud-view-source`, `poster-sheet`, `frames-to-video`, `gradient-domain`, `video-contact-sheet`, `video-drift-correct`, `video-flow`, `video-grain`, `video-scale`, `views-contact-sheet`, `vikos-bake`, `vikos-view-guide`, `vikos-views-spec`.

## Counts

- Library nodes: 87.
- With a golden: 53.
- Without: 34 (6 network, 3 paid, 1 WebGL2, 1 lint bug, 3 missing asset, 1 unstable, 6 covered by chain goldens, 13 uncovered).
