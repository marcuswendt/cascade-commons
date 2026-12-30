# Cascade Commons

The shared project for [Cascade](https://cascade.field.io), FIELD.IO's node-graph runtime and visual Studio. The engine lives at [marcuswendt/cascade](https://github.com/marcuswendt/cascade); this repository holds what we build with it: custom nodes, shared stages and the job graphs behind real work.

## What is in here

- `nodes/`: 19 shared nodes, one folder each (`nodes/<name>/index.ts`): upscaling (Real-ESRGAN, Magnific, Topaz), image and video models (nano-banana, fal), video and frames, contact sheets, crop, blend and film grain, pen strokes, UI wireframes, PDF pages, app icons, TIFF export for print, 3D printing (check, 3MF or STL export, PrusaSlicer slicing; example `print-bracket.cascade`).
- `*.cascade`: example graphs for those nodes. Open any of them in Studio to see how it works.
- `lib/`: helpers the nodes share.
- `runtime/`: the Python stage runner, for nodes that need numpy or OpenCV.

## Try it

You need Node 26 or newer and the Cascade CLI:

```sh
npm install -g @field/cascade
git clone https://github.com/marcuswendt/cascade-commons ~/Documents/Cascade/commons
cd ~/Documents/Cascade/commons
npm install
cascade doctor --fix   # sets up Python for the nodes that need it
cascade .
```

`cascade .` opens Studio in your browser. To render without it:

```sh
cascade run <graph>.cascade --out renders
cascade look <graph>.cascade        # one sheet of every output
```

Some graphs need more than Node:

- **Python nodes** use `python3` with `numpy`, `Pillow`, `scipy` and `opencv-python-headless` (`cascade doctor --fix` installs them into the project).
- **Video** nodes need `ffmpeg` (`brew install ffmpeg`), Blender nodes need Blender.
- **Paid services** (fal, Magnific, Topaz, Google) read their keys from `commons/.env`, which is git-ignored and never committed. A graph without its key names the missing one when you run it.
- **Heavy media** (HDRIs, photos, video, model weights) stays out of git under `assets/`, so a graph that reads from there needs your own file in its place.

## Using a node from here

Read commons from your project instead of copying: put `"reads": ["../commons"]` in your project's `cascade.json`. A node is plain TypeScript, so read it first: most are short.

## What belongs here

Commons is a small library of high-quality shared nodes, not a place for every project's nodes.

- **Project** (the default): a new node starts in its own project's `nodes/` folder.
- **Commons** (earned): a node moves here when a second project uses it, with a general name, full metadata (`description`, `category`, `tags`, a description on every prop and input), an example graph and a golden, and no project defaults.
- **Core** (Cascade itself): essential datatypes and operations only.

Nodes move, they are never copied. When a node moves, projects that used the old id keep working through a node map in their `cascade.json`. The full rule is in [AGENTS.md](AGENTS.md), "What belongs in commons".

## Links

- Site and docs: [cascade.field.io](https://cascade.field.io)
- Engine and Studio: [github.com/marcuswendt/cascade](https://github.com/marcuswendt/cascade)
- npm: [@field/cascade](https://www.npmjs.com/package/@field/cascade)

[MIT licensed](LICENSE), like Cascade itself.
