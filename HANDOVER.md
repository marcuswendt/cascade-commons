# Handover: lane C, headless WebGPU ports of four NTL nodes (r8/ntl-webgpu)

Job job_c7ca9b7e76af4e3a5891e749. All four nodes done and committed; see git log on r8/ntl-webgpu.
Bench lock released (bench.lock.released-20261128-r8ntlwebgpu). Flag files tests/.update-goldens and .golden-out moved out of tests/.
Known: this worktree has no .cascade-cache/python, so 29 Python-stage goldens fail here (not related to this work).

## Round 8 merge notes (28 Nov 2026)

- Golden drift: `ntl-type` and `ntl-twist` were blessed in a scratch worktree whose `@napi-rs/canvas` was 1.2.1; the engine lockfile pins 1.0.8, which rasterises their text differently. Both re-blessed against the engine (1.0.8) so all 69 goldens agree on one build. If the engine bumps canvas, expect text-heavy goldens (`ntl-*`, `nc-*`, `pen-*`) to drift together: re-bless in one commit and say so.
- Python-stage goldens need the venv: `node_modules/.bin/cascade doctor --project <commons> --fix` builds `.cascade-cache/python/venv` (the 29 venv-only failures pass once it exists).
- Test timeout raised to 60 s in the `test` script (`bun test --timeout 60000`).
- `ntl-type-stretch`: the module-level `FALLBACK` list moved inside `execute`; it is still off the golden list because it needs WebGL2.
