# Cascade Commons

The shared project for [Cascade](https://cascade.field.io), FIELD.IO's node-graph runtime and visual Studio. The engine lives at [marcuswendt/cascade](https://github.com/marcuswendt/cascade); this repository holds what we build with it: custom nodes, shared stages and the job graphs behind real work.

## What is in here

- `nodes/`: 87 project nodes, one folder each (`nodes/<name>/index.ts`): pen plotter and paper, social layouts, Street View capture, upscaling (Real-ESRGAN, Magnific, Topaz), video and frames, app icons, TIFF export for print.
- `*.cascade`: job graphs, one per piece of work. Open any of them in Studio to see how it was made.
- `lib/`: helpers the nodes share.
- `runtime/`: the Python stage runner, for nodes that need numpy or OpenCV.

## Try it

You need Node 26 or newer and the Cascade CLI:

```sh
npm install -g @field/cascade
git clone https://github.com/marcuswendt/cascade-commons ~/Documents/Cascade/commons
cd ~/Documents/Cascade/commons
npm install
cascade .
```

`cascade .` opens Studio in your browser. To render without it:

```sh
cascade run <graph>.cascade --out renders
cascade look <graph>.cascade        # one sheet of every output
```

Some graphs need more than Node:

- **Python nodes** use `python3` with `numpy`, `Pillow`, `scipy` and `opencv-python-headless` (`pip install numpy Pillow scipy opencv-python-headless`).
- **Video** nodes need `ffmpeg` (`brew install ffmpeg`), Blender nodes need Blender.
- **Paid services** (fal, Magnific, Topaz, Google) read their keys from `commons/.env`, which is git-ignored and never committed. A graph without its key names the missing one when you run it.
- **Heavy media** (HDRIs, photos, video, model weights) stays out of git under `assets/`, so a graph that reads from there needs your own file in its place.

## Borrowing a node

Copy `nodes/<name>/` (and any `lib/` file it imports) into your own sketch's `nodes/` folder. A node is plain TypeScript, so read it first: most are short.

## Links

- Site and docs: [cascade.field.io](https://cascade.field.io)
- Engine and Studio: [github.com/marcuswendt/cascade](https://github.com/marcuswendt/cascade)
- npm: [@field/cascade](https://www.npmjs.com/package/@field/cascade)

MIT licensed, like Cascade itself.
