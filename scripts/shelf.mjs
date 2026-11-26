#!/usr/bin/env node
/**
 * The commons tool shelf: one static page listing every commons graph that is
 * a tool, so the team gets a link rather than a checkout.
 *
 * A tool is a graph with a published editor (`editor.parameters` in the
 * .cascade file): something another person can open and change. For each one
 * the shelf shows its name, one line on what it does (editor.description,
 * else metadata.description, else the first sentence of its first note), a
 * thumbnail from renders/ if there is one, and its link if `cascade share` has
 * recorded it in shares.json.
 *
 *   npm run shelf                                   # writes renders/shelf/index.html
 *   node_modules/.bin/cascade share renders/shelf --name commons-shelf
 *
 * Nothing here reads beyond the graphs, renders/ and shares.json, and the page
 * names no local paths. Commons holds nothing confidential (AGENTS.md).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'renders', 'shelf');
const thumbs = path.join(out, 'thumbs');

const shares = readJson(path.join(root, 'shares.json'))?.shares ?? [];
const tools = fs.readdirSync(root)
  .filter((file) => file.endsWith('.cascade'))
  .sort()
  .map((file) => ({ file, graph: readJson(path.join(root, file)) }))
  .filter(({ graph }) => graph?.editor?.parameters?.length)
  .map(({ file, graph }) => {
    const base = file.replace(/\.cascade$/, '');
    return {
      file,
      id: base,
      name: graph.editor.title || graph.metadata?.name || base,
      description: graph.editor.description || graph.metadata?.description || firstSentence(graph.annotations),
      parameters: graph.editor.parameters.length,
      thumbnail: thumbnailFor(base, graph.editor.id),
      url: shares.find((entry) => entry.source === file)?.url,
    };
  });

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(thumbs, { recursive: true });
for (const tool of tools) {
  if (!tool.thumbnail) continue;
  const target = path.join(thumbs, `${tool.id}.jpg`);
  try {
    execFileSync('sips', ['-Z', '640', '-s', 'format', 'jpeg', '-s', 'formatOptions', '80', tool.thumbnail, '--out', target], { stdio: 'ignore' });
    tool.thumb = `thumbs/${tool.id}.jpg`;
  } catch {
    const copy = path.join(thumbs, `${tool.id}${path.extname(tool.thumbnail)}`);
    fs.copyFileSync(tool.thumbnail, copy);
    tool.thumb = `thumbs/${path.basename(copy)}`;
  }
}
fs.writeFileSync(path.join(out, 'index.html'), page(tools));
console.log(`Shelf: ${tools.length} tools → ${path.relative(root, path.join(out, 'index.html'))}`);
for (const tool of tools) console.log(`  ${tool.name}${tool.url ? `  ${tool.url}` : '  (not shared yet)'}`);

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return undefined; }
}

/** The first sentence of the graph's first note, without parenthetical briefs or paths. */
function firstSentence(annotations) {
  const note = (annotations ?? []).map((item) => item.content ?? item.text ?? '').find((text) => text.trim());
  if (!note) return '';
  const line = note.split('\n')[0].replace(/\s*\([^)]*\)/g, '').trim();
  const sentence = /^(.+?[.!?])(\s|$)/.exec(line)?.[1] ?? line;
  return sentence.replace(/[:,]$/, '.');
}

/** A still from renders/<graph> or renders/<editor id> (also without a page-/poster- prefix). */
function thumbnailFor(base, editorId) {
  const names = [...new Set([base, editorId, base.replace(/^(page|poster)-/, ''), String(editorId ?? '').replace(/^(page|poster)-/, '')].filter(Boolean))];
  for (const name of names) {
    const directory = path.join(root, 'renders', name);
    if (!fs.existsSync(directory) || name === 'shelf') continue;
    const found = images(directory, 0);
    if (found) return found;
  }
  return undefined;
}

/** A still in a directory, or in its first subdirectory that has one: the middle frame of a sequence. */
function images(directory, depth) {
  const entries = fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  const pictures = entries.filter((entry) => entry.isFile() && /\.(png|jpe?g)$/i.test(entry.name)).map((entry) => entry.name);
  if (pictures.length) return path.join(directory, pictures[Math.floor(pictures.length / 2)]);
  if (depth >= 2) return undefined;
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('_') || entry.name.startsWith('.') || /test|probe|debug/i.test(entry.name)) continue;
    const found = images(path.join(directory, entry.name), depth + 1);
    if (found) return found;
  }
  return undefined;
}

function escape(text) {
  return String(text).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);
}

function page(list) {
  const cards = list.map((tool) => `
    <li>
      ${tool.url ? `<a class="thumb" href="${escape(tool.url)}">` : '<div class="thumb">'}${tool.thumb ? `<img src="${escape(tool.thumb)}" alt="" loading="lazy">` : ''}${tool.url ? '</a>' : '</div>'}
      <h2>${tool.url ? `<a href="${escape(tool.url)}">${escape(tool.name)}</a>` : escape(tool.name)}</h2>
      <p>${escape(tool.description)}</p>
      <p class="meta">${tool.parameters} parameters · ${tool.url ? `<a href="${escape(tool.url)}">Open editor</a>` : `not shared yet: <code>cascade share ${escape(tool.file)}</code>`}</p>
    </li>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<link rel="icon" href="data:,">
<title>Commons tool shelf</title>
<style>
  body { margin: 0; font: 16px/1.45 -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif; color: #1d1d1b; background: #f6f5f2; }
  main { max-width: 1080px; margin: 0 auto; padding: 40px 24px 64px; }
  h1 { font-size: 22px; font-weight: 600; margin: 0 0 4px; }
  .lede { margin: 0 0 32px; color: #66655f; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 28px; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); }
  .thumb { display: block; aspect-ratio: 4 / 5; background: #e7e5df; overflow: hidden; }
  .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
  h2 { font-size: 17px; font-weight: 600; margin: 12px 0 4px; }
  p { margin: 0 0 6px; }
  .meta { font-size: 14px; color: #66655f; }
  a { color: inherit; }
  code { font-size: 13px; }
  footer { margin-top: 48px; font-size: 13px; color: #8a8982; }
  @media (prefers-color-scheme: dark) { body { background: #161615; color: #ecebe6; } .thumb { background: #262624; } .lede, .meta { color: #a3a29b; } }
</style>
</head>
<body>
<main>
  <h1>Commons tool shelf</h1>
  <p class="lede">Cascade tools anyone at FIELD can open in a browser, change and export from. No install.</p>
  <ul>${cards}
  </ul>
  <footer>${list.length} tools · generated ${new Date().toISOString().slice(0, 10)}</footer>
</main>
</body>
</html>
`;
}
