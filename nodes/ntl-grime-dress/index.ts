// ntl-grime-dress — photographic street dirt on each Mare Street tunnel element (P371 Nike NTL, 16 Nov 2026).
// One paid Nano Banana call per element through this project's `nano_banana` stage (no client of its own):
// the clean vector PNG goes first, its real Street View crop (orig/<basename>.jpg) second, for surface
// cues only. Gemini only takes fixed aspect ratios, so the element is padded with black to the nearest
// one, and the answer is cropped back to the element's own frame and size: same aspect as the input.
// Never overwrites: a finished <outDir>/<name>-grime.png is skipped, and a raw answer already on disk
// (<outDir>/_raw) is cropped again with no call, so a re-cook is free. Off until `enabled`.
// `list`: a folder of PNGs, a .tsv (element path, orig path or -, output name), or paths separated by
// spaces or new lines. `limit` caps how many elements a cook takes (0 = all).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { abs, canvas, loadImage, savePng } from '../../lib/plotter-kit';

export const definition = {
  apiVersion: 1,
  label: 'NTL Grime Dress (Nano Banana, costs money)',
  description: 'Adds photographic street grime to each tunnel element PNG with Nano Banana (Gemini), keeping its shape and frame. Costs money: one paid call per new element, needs GOOGLE_API_KEY or GEMINI_API_KEY, off until enabled.',
  category: 'project',
  tags: ['ntl', 'grime', 'nano-banana', 'ai'],
  icon: 'Sparkles',
  runsOn: 'server',
  inputs: {},
  outputs: {
    manifest: { kind: 'data', type: 'array', description: 'One row per element: name, element, orig, out path and status.' },
    info: { kind: 'data', type: 'object', description: 'Element count, how many were taken, paid calls made, output folder and statuses.' },
  },
  props: {
    enabled: { type: 'bool', default: false, label: 'Enabled (one paid call per new element)', description: 'Allows paid calls; off, only existing results are reused.' },
    list: { type: 'string', default: 'pairs/svg2', label: 'Elements: folder of PNGs, .tsv (png, orig|-, name), or paths', description: 'Which elements to dress: a PNG folder, a .tsv, or space-separated paths.' },
    origDir: { type: 'string', default: 'pairs/orig', label: 'Street View crops (<basename>.jpg), second reference', description: 'Folder of Street View crops used as the second (surface-only) reference.' },
    outDir: { type: 'string', default: 'pairs/grime-ai', label: 'Output folder (<name>-grime.png, never overwritten)', description: 'Folder the dressed PNGs, raw answers and manifest are written to.' },
    limit: { type: 'int', default: 6, label: 'Elements per cook (0 = all)', description: 'Maximum elements processed per cook (0 = all).' },
    strength: { type: 'string', default: 'light but visible', label: 'Grime strength (words)', description: 'Words for how heavy the grime is, put into the prompt.' },
    prompt: { type: 'string', default: '', label: 'Prompt override (STRENGTH is replaced); empty = built-in', description: 'Custom prompt with STRENGTH as a placeholder; empty uses the built-in prompt.' },
    model: { type: 'string', default: 'gemini-3-pro-image-preview', label: 'Gemini image model', description: 'Gemini image model id used for the call.' },
    by: { type: 'string', default: '', label: 'Requested by', description: 'Name logged against the paid call.' },
  },
} as const satisfies NodeDefinition;

function builtInPrompt() {
  // round 3 (16 Nov): rounds 1-2 showed the model copies the Street View crop's fascia board and fills
  // the black with wall or asphalt unless told pixel by pixel; and lights up stickers that are not lit.
  return `Image 1 is a single graphic element (a lit shop sign, a sticker, a tag or a small object) cut out and floating on a pure black void.
Make image 1 look like a real, worn, physical object photographed at night on a London high street with a phone camera, while it still floats on the same pure black void. Grime strength: STRENGTH.
Hard rules:
- Keep every letter, word, shape, colour, proportion and position of image 1 exactly. Do not add, remove, respell, translate or restyle any text. Same letters, same font, same layout. Keep every small mark too (stars, highlights, outlines).
- Every pixel that is black in image 1 stays black (#000000) in the result. Do not add a backing board, fascia panel, frame, box, wall, brickwork, pavement, asphalt, ground, sky or any scene behind or around the element. No new plates or edges.
- Light stays as it is: what glows in image 1 glows, what does not glow (stickers, paint, objects) stays unlit and gets no new glow or neon edge.
- Do not add logos, brands, people, hands, vehicles, or any new signs, stickers or text.
- Put the wear only on the element itself and its own glow: dust, soot, grease film, rain streaks and drips, scratches, yellowed or crazed acrylic, flaking paint, peeled sticker edges, small dents, plus sensor grain over the whole frame and soft lens bloom around the light.
- Same framing and aspect as image 1.
Image 2, if given, is a real street photo used only as a reference for the kind of dirt, wear, grain and night camera character. It shows a different sign on a board: ignore its words, letters, colours, board and layout completely and copy nothing from it.`;
}

type Item = { name: string; element: string; orig: string };

function pngSize(file: string): [number, number] {
  const b = readFileSync(file);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

/** Nearest supported ratio that is reached by padding (never by cropping the element). */
function pickRatio(w: number, h: number): [string, number] {
  const ratios: [string, number][] = [['21:9', 21 / 9], ['16:9', 16 / 9], ['3:2', 1.5], ['4:3', 4 / 3], ['5:4', 1.25], ['1:1', 1], ['4:5', 0.8], ['3:4', 0.75], ['2:3', 2 / 3], ['9:16', 9 / 16]];
  const r = w / h;
  let best = ratios[0];
  for (const c of ratios) if (Math.abs(Math.log(c[1] / r)) < Math.abs(Math.log(best[1] / r))) best = c;
  return best;
}

function readList(list: string, origDir: string): Item[] {
  const origFor = (png: string) => {
    const o = join(origDir, `${basename(png, extname(png))}.jpg`);
    return existsSync(o) ? o : '';
  };
  const items: Item[] = [];
  const add = (element: string, orig?: string, name?: string) => {
    const el = abs(element.trim());
    if (!el.endsWith('.png')) return;
    const o = orig === undefined ? origFor(el) : orig === '-' || !orig ? '' : abs(orig.trim());
    items.push({ element: el, orig: o, name: (name || basename(el, '.png')).trim() });
  };
  const src = list.trim();
  if (src.endsWith('.tsv') && existsSync(abs(src))) {
    for (const line of readFileSync(abs(src), 'utf8').split('\n')) {
      if (!line.trim() || line.startsWith('#')) continue;
      const [el, orig, name] = line.split('\t');
      if (/^(element|path|png)$/i.test(el.trim())) continue;
      add(el, orig === undefined || orig.trim() === '' ? undefined : orig, name);
    }
  } else if (existsSync(abs(src)) && statSync(abs(src)).isDirectory()) {
    for (const f of readdirSync(abs(src)).filter((f) => f.endsWith('.png')).sort()) add(join(abs(src), f));
  } else {
    for (const p of src.split(/[\s,]+/).filter(Boolean)) add(p);
  }
  return items;
}

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const outDir = abs(P.outDir);
  const rawDir = join(outDir, '_raw');
  const padDir = join(outDir, '_pad');
  const all = readList(P.list, P.origDir);
  const items = P.limit > 0 ? all.slice(0, P.limit) : all;
  const prompt = (P.prompt.trim() || builtInPrompt()).replaceAll('STRENGTH', P.strength);
  const manifest: Record<string, unknown>[] = [];
  let calls = 0;
  for (const it of items) {
    const out = join(outDir, `${it.name}-grime.png`);
    const row: Record<string, unknown> = { name: it.name, element: it.element, orig: it.orig || null, out };
    if (existsSync(out)) { manifest.push({ ...row, status: 'exists' }); continue; }
    if (!existsSync(it.element)) { manifest.push({ ...row, status: 'missing element' }); continue; }
    try {
      const [w, h] = pngSize(it.element);
      const [aspect, ratio] = pickRatio(w, h);
      // pad onto black to the supported ratio; the element sits centred, unscaled
      const pw = ratio > w / h ? Math.round(h * ratio) : w;
      const ph = ratio > w / h ? h : Math.round(w / ratio);
      const ox = Math.round((pw - w) / 2), oy = Math.round((ph - h) / 2);
      const pad = join(padDir, `${it.name}.png`);
      if (!existsSync(pad)) {
        const img = await loadImage(it.element);
        const { cv, g } = canvas(pw, ph);
        g.fillStyle = '#000';
        g.fillRect(0, 0, pw, ph);
        g.drawImage(img, ox, oy);
        savePng(cv, pad);
      }
      const raw = join(rawDir, `${it.name}-raw.png`);
      const had = existsSync(raw);
      const res = (await runStage('nano_banana', {
        enabled: P.enabled, prompt, references: [pad, it.orig].filter(Boolean), out: raw, aspect, model: P.model, by: P.by,
      })) as { image: { path: string } | null; generated?: boolean; note?: string };
      if (!had && res.generated) calls++;
      if (!res.image) { manifest.push({ ...row, status: res.note || 'no image' }); continue; }
      // crop the answer back to the element's own frame, at the element's size
      const ans = await loadImage(raw);
      const sx = ans.width / pw, sy = ans.height / ph;
      const { cv, g } = canvas(w, h);
      g.drawImage(ans, ox * sx, oy * sy, w * sx, h * sy, 0, 0, w, h);
      savePng(cv, out);
      manifest.push({ ...row, status: had ? 'cropped from earlier answer' : 'generated', aspect, raw });
    } catch (e) {
      manifest.push({ ...row, status: `error: ${(e as Error).message}` });
    }
  }
  mkdirSync(outDir, { recursive: true });
  const tsv = ['name\telement\torig\tout\tstatus', ...manifest.map((m) => [m.name, m.element, m.orig ?? '-', m.out, m.status].join('\t'))].join('\n');
  writeFileSync(join(outDir, 'manifest.tsv'), tsv + '\n');
  context.outputs.manifest.set(manifest);
  context.outputs.info.set({ elements: all.length, taken: items.length, calls, outDir, statuses: manifest.map((m) => `${m.name}: ${m.status}`) });
}
