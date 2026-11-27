#!/usr/bin/env node
// duplicate-nodes: report project nodes whose name, label, tags or description match a core node.
//
//   node scripts/duplicate-nodes.mjs [--min 0.34] [--core-project <dir>] <project-dir> [<project-dir> ...]
//   node scripts/duplicate-nodes.mjs /Users/marcus/Documents/Cascade/commons
//
// Prints one JSON document on stdout: { ok, coreCount, scanned, threshold, duplicates: [...] }.
// Each duplicate has the absolute path of the project node, the core node it matches, the score (0..1),
// the reasons, and the fix (alias it in cascade.json "aliases" or declare `replaces`). It is a report only:
// nothing is edited. Errors print { ok:false, error } with the fix in the message and exit 1.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
let min = 0.34;
let coreProject = '';
const projects = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--min') min = Number(args[++i]);
  else if (args[i] === '--core-project') coreProject = path.resolve(args[++i]);
  else projects.push(path.resolve(args[i]));
}
const fail = (message) => { console.log(JSON.stringify({ ok: false, error: message })); process.exit(1); };
if (!projects.length) fail('Give at least one project folder, e.g. node scripts/duplicate-nodes.mjs /Users/marcus/Documents/Cascade/commons');
if (!(min >= 0 && min <= 1)) fail('--min is a number from 0 to 1, e.g. --min 0.34');
for (const p of projects) if (!existsSync(path.join(p, 'nodes'))) fail(`${p} has no nodes/ folder; pass the project folder that holds nodes/<name>/index.ts`);

let core;
try {
  const out = execFileSync('cascade', ['help', 'node', '--all', '--json', '--project', coreProject || projects[0]], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  core = JSON.parse(out).data.nodes.filter((n) => n.module.startsWith('cascade.'));
} catch (e) {
  fail(`cascade help node failed (${String(e.message).split('\n')[0]}); check that the cascade CLI is on the PATH`);
}

const STOP = new Set('a an the and or of to in on for with from into by as is it its that this one each every are be any all per at'.split(' '));
const words = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/s$/, ''));
const set = (s) => new Set(words(s));
const jaccard = (a, b) => { if (!a.size || !b.size) return 0; let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n); };

const coreIndex = core.map((n) => ({
  module: n.module,
  name: set(n.module.split('.').pop().replace(/([a-z])([A-Z])/g, '$1 $2')),
  text: set(`${n.label} ${n.description} ${(n.tags ?? []).join(' ')}`),
  tags: new Set((n.tags ?? []).flatMap(words)),
}));

const field = (src, key) => {
  const m = src.match(new RegExp(`\\b${key}:\\s*(?:'((?:[^'\\\\]|\\\\.)*)'|"((?:[^"\\\\]|\\\\.)*)")`));
  return m ? (m[1] ?? m[2]).replace(/\\'/g, "'") : '';
};
const tagsOf = (src) => { const m = src.match(/\btags:\s*\[([^\]]*)\]/); return m ? m[1].replace(/['"]/g, '').split(',').map((s) => s.trim()) : []; };

const duplicates = [];
let scanned = 0;
for (const project of projects) {
  const dir = path.join(project, 'nodes');
  for (const name of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    const file = path.join(dir, name, 'index.ts');
    if (!existsSync(file)) continue;
    scanned++;
    const src = readFileSync(file, 'utf8');
    const label = field(src, 'label');
    const description = field(src, 'description');
    const tags = tagsOf(src);
    const mineName = set(`${name.replace(/-/g, ' ')} ${label}`);
    const mineText = set(`${label} ${description} ${tags.join(' ')}`);
    const mineTags = new Set(tags.flatMap(words));
    const hits = [];
    for (const c of coreIndex) {
      const nameScore = jaccard(mineName, c.name);
      const textScore = jaccard(mineText, c.text);
      const tagScore = jaccard(mineTags, c.tags);
      const score = Math.max(nameScore * 0.9 + textScore * 0.4, textScore * 0.6 + tagScore * 0.5);
      if (score >= min) hits.push({ core: c.module, score: Number(Math.min(score, 1).toFixed(2)), reasons: [nameScore > 0 && `name overlap ${nameScore.toFixed(2)}`, textScore > 0 && `description overlap ${textScore.toFixed(2)}`, tagScore > 0 && `tag overlap ${tagScore.toFixed(2)}`].filter(Boolean) });
    }
    hits.sort((a, b) => b.score - a.score);
    if (hits.length) {
      const best = hits[0];
      duplicates.push({
        project, node: `project.${name}`, file, label,
        matches: hits.slice(0, 3),
        fix: `If ${best.core} does the job, add to ${path.join(project, 'cascade.json')} "aliases": { "project.${name}": { "module": "${best.core}", "props": {}, "set": {} } }, then run cascade check <full graph path> --fix on each graph that uses it. If it does not, say what is missing in the node description.`,
      });
    }
  }
}
duplicates.sort((a, b) => b.matches[0].score - a.matches[0].score);
console.log(JSON.stringify({ ok: true, coreCount: core.length, scanned, threshold: min, duplicates }, null, 2));
