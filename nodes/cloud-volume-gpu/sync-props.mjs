// Keep the node's props in step with the engine's params list (engine.js DEFAULTS and the per-view weights).
//   node nodes/cloud-volume-gpu/sync-props.mjs            list engine params the node has no prop for
//   node nodes/cloud-volume-gpu/sync-props.mjs --write    add them to index.ts (before the closing of props), default = engine default
// A static node definition cannot read the engine at load time, so this is the bridge: run it after a new engine.js
// is copied in, then `cascade publish <graph> desk.<prop>` for the ones the desk should show. Numeric params only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url)), file = path.join(dir, 'index.ts');
const { DEFAULTS } = await import(path.join(dir, 'engine.js'));
const src = fs.readFileSync(file, 'utf8');
const have = new Set([...src.matchAll(/^    (\w+): \{ type:/gm)].map((m) => m[1]));
const missing = Object.entries(DEFAULTS).filter(([k, v]) => typeof v === 'number' && !have.has(k));
const label = (k) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
const lines = missing.map(([k, v]) => `    ${k}: { type: 'float', default: ${v}, label: '${label(k)}' },`);
if (!missing.length) console.log('node props cover every numeric engine param');
else if (process.argv.includes('--write')) {
  const end = src.indexOf('  },\n} as const satisfies NodeDefinition;');
  fs.writeFileSync(file, src.slice(0, end) + lines.join('\n') + '\n' + src.slice(end));
  console.log(`added ${missing.length}: ${missing.map(([k]) => k).join(', ')}`);
} else console.log(lines.join('\n'));
