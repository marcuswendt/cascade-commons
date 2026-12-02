# Cascade project: commons

The shared Cascade project every Cairn agent can reach (mounted at Home, 2026-11-01). Use it for any visual a space needs: a pebble, a poster, a diagram-as-art, a texture, an animation. Marcus's rule: Cascade is the default for all visual and media work, before any cloud image generator on its own.

- **One graph per job.** `pebbles-<space>.cascade`, `poster-<topic>.cascade`. Outputs go under `renders/<job>/`. Never edit another job's graph without being asked.
- **Run it with the project's own CLI**: `npm run check:graph`, `npm run run`, or `node_modules/.bin/cascade <command> <graph> --json`. The `cascade` on PATH may be a stale Studio-only launcher; never run bare `cascade` (it starts Studio and blocks).
- **Several small nodes, not one big one** (Marcus, 6 Nov 2026). Load, layout, colour, draw and export are separate nodes joined by typed ports, each named for its job, with what varies as parameters. Good graph design is good code design. Split a node past about 150 lines of `execute`. See "Design the graph" in `PROJECT_AUTHORING.md`.
- **Procedural first, model second.** Build the form in nodes (shapes, noise, seeded `cascade.core.Random`), render it, then feed that render into `nano-banana` through its `reference` input to dress it. The geometry stays reproducible; the model only adds surface.
- **`nano-banana` costs money.** One Gemini image call per cook that writes a new file. It is off until `enabled` is true, never overwrites `out`, and logs every call in `renders/_generated.json`. Set `by` to your agent name. Turn `enabled` back off after the run.
- **Key:** `GOOGLE_API_KEY` or `GEMINI_API_KEY`, resolved by the shared-keys rule below. Never print it.

## API keys: shared by default (Marcus, 25 Nov 2026)

Every local Cascade project uses the keys in `commons/.env` (gitignored; today `GOOGLE_API_KEY`, `FAL_KEY`). A key name resolves as: **process env → `<project>/.env` (an override, only if the project sets one) → `commons/.env`**. A project never needs its own `.env` unless it wants a different key. Add a new shared key to `commons/.env` by name; never paste a value into chat or a graph, never print one.

- TypeScript nodes and libs: `resolveKey` / `requireKey` from `cascade/kit/keys` (`lib/streetview-google.ts` `mapsKey` is the model).
- Python stages: `from cascade_keys import resolve_key, require_key` (`runtime/cascade_keys.py`, a copy of the kit's `python/cascade_keys.py`; recopy when the kit's changes). `stages.py` `_google_key` uses it.
- `cascade doctor <project>` lists each key name and where it resolves from (environment, project .env, shared store), never a value.
- **Colour:** OK family. OKLCH for intended blends, hard edges where colours must stay distinct.
- **Shared helpers come from `cascade/kit/<module>` (shipped inside @field/cascade)** (OKLCH, seeded random, noise, paper, pen plots, frames to MP4, Cairn/Observatory loaders, disk cache): import it, don't copy it. `lib/plotter-kit.ts` re-exports the parts these nodes use. Read `~/Documents/Dev/cascade/doc/KIT.md`.
- **Python stages have numpy and Pillow.** `cascade.json` `"python"` declares them and stages run in `.cascade-cache/python/venv` (6 Nov 2026). Need another package: add it to `requirements`, then `cascade doctor --fix`. Never `pip install` into the system Python.
- **Private material stays out.** Every space can read this folder. Nothing confidential (strategy, finance, family) goes in a commons graph or prompt; that work lives in its own project under `~/Documents/Cascade/<name>/`, which only the Cascade space reaches.
- **Preview before finals.** Any animation or video pass is rendered at 33% or 50% scale and shown to Marcus first; full-resolution finals only after he has seen it (Marcus, 5 Nov 2026).
- **Options as a tap-to-pick card.** When Marcus chooses between 3–5 variants, ladder them into your space's attachments: `node_modules/.bin/cascade ladder <graph> <node> --name <name> --seeds 1,2,3 --cairn ~/Documents/Substrate/<your space folder>/_attachments/ladders/<ladder id> --json` (absolute path; at most 8 variants). Post `data.cairnChoice`, the `cairn:choice` fence, in your reply as is. When "Picked: <label> (pick:<id>:<n>)" comes back, run `node_modules/.bin/cascade pick <id> <n> --project ~/Documents/Cascade/commons` and reply with the locked image (`![[<that option's image>]]`). Read "Picking a ladder variant in Cairn" in `~/Documents/Dev/cascade/doc/CLI_REFERENCE.md`.
- **Promote, don't fork.** A node that proves useful for a second job moves into `nodes/` here with a clear name; a framework gap goes to the Cascade space (`cairn agents send "Cascade" "…"`).
- Node style, document format and commands: `../field-rocks/AGENTS.md` and `~/Documents/Dev/cascade/doc/PROJECT_AUTHORING.md`.
