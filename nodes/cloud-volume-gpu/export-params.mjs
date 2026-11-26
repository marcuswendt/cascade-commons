// Export a cloud-volume-gpu node's props and keyframes from a graph as the flat params JSON that the ray
// tracer's headless renderer reads (render.mjs stills|tour --params <file>):
//   node nodes/cloud-volume-gpu/export-params.mjs vikos-desk.cascade [desk] [--fps 24] > desk-params.json
// Output: { fps, frames: [first, last], params: {engine param: value, view_<id>: weight}, keys: {param: [{frame, value, interpolation}]} }
// Props the graph leaves unset keep the engine's own defaults (the node's defaults are the same numbers).
// viewWeightN becomes view_<name> of the cloud-view-source wired to viewN; clip is the video time in seconds.
import fs from 'node:fs';

const args = process.argv.slice(2).filter((a, i, all) => !(a === '--fps' || all[i - 1] === '--fps'));
const [graphFile, nodeId = 'desk'] = args;
const fpsArg = process.argv.indexOf('--fps');
const fps = fpsArg > 0 ? +process.argv[fpsArg + 1] : 24;
if (!graphFile) { console.error('usage: export-params.mjs <graph.cascade> [node] [--fps 24]'); process.exit(2); }
const g = JSON.parse(fs.readFileSync(graphFile, 'utf8'));
const node = g.nodes.find((n) => n.id === nodeId);
if (!node) { console.error(`no node ${nodeId} in ${graphFile}`); process.exit(1); }
const SKIP = new Set(['slug', 'width', 'height', 'warm', 'fps', 'motion', 'height_map']);

// viewN -> the view name of its source (cloud-view-source prop `view`, default as-shot)
const viewName = {};
for (const c of g.connections || []) {
  const [[src], [dst, , port]] = c;
  const m = /^view(\d)$/.exec(port || '');
  if (dst === nodeId && m) viewName[m[1]] = (g.nodes.find((n) => n.id === src)?.props?.view) || 'as-shot';
}
const rename = (k) => { const m = /^viewLayer(\d)$/.exec(k); return m ? 'view_' + (viewName[m[1]] || `view${m[1]}`) + '_layer' : k; };

const params = {}, keys = {};
let lo = Infinity, hi = -Infinity;
for (const [k, raw] of Object.entries(node.props || {})) {
  if (SKIP.has(k)) continue;
  const name = rename(k);
  if (raw && typeof raw === 'object') {
    const ks = raw.channel?.keys;
    if (ks?.length) {
      keys[name] = ks.map((x) => ({ frame: x.frame, value: x.value, interpolation: x.interpolation || 'smooth' }));
      for (const x of ks) { lo = Math.min(lo, x.frame); hi = Math.max(hi, x.frame); }
      continue;
    }
    if (typeof raw.value === 'number') params[name] = raw.value;
  } else if (typeof raw === 'number') params[name] = raw;
}
console.log(JSON.stringify({ fps, frames: Number.isFinite(lo) ? [lo, hi] : [1, 1 + 16 * fps], params, keys }));
