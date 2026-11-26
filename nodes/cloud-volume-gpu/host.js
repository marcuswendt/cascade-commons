// cloud-volume-gpu host: the <video> elements, the swarm that lives across cooks, and seeking. Plain JS so the
// node's index.ts stays free of module state and DOM globals (the architecture lint refuses both there).
import { createCloudEngine } from './engine.js';

let session = null;   // { key, engine, canvas, clips, gds, urls, frames, lastTime }

export const hasVideoHost = () => typeof document !== 'undefined' && typeof document.createElement === 'function';

async function open({ views, key, W, H, canvas, readBytes, motion, height }) {
  if (session) for (const u of session.urls) URL.revokeObjectURL(u);
  const urls = [], cache = new Map();
  const video = async (path) => {
    if (cache.has(path)) return cache.get(path);
    const bytes = await readBytes(path);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' })); urls.push(url);
    const v = document.createElement('video');
    Object.assign(v, { muted: true, loop: false, playsInline: true, preload: 'auto' });
    await new Promise((res, rej) => { v.onloadeddata = () => res(); v.onerror = () => rej(new Error('cloud-volume-gpu: could not decode ' + path)); v.src = url; });
    cache.set(path, v); return v;
  };
  const clips = [], gds = [];
  for (const v of views) { const o = await video(v.file); clips.push(o); gds.push(v.gd && v.gd !== v.file ? await video(v.gd) : o); }
  let engine;
  try { engine = createCloudEngine(canvas, { clips, gds, spec: { motion, views, height } }); }
  catch (e) { throw new Error('cloud-volume-gpu renders on the GPU (WebGL2): ' + e.message); }
  return { key, engine, canvas, clips, gds, urls, frames: 0, lastTime: -1 };
}

function seek(el, t) {
  const d = el.duration || 1, tt = ((t % d) + d) % d;
  if (Math.abs(el.currentTime - tt) < 1e-4) return Promise.resolve();
  return new Promise((res) => { el.onseeked = () => res(); el.currentTime = tt; });
}
async function seekAll(s, t) { for (const el of new Set([...s.clips, ...s.gds])) await seek(el, t); }

// One cook: apply params, orientation, advance the swarm (several steps after a jump) and draw into `canvas`.
export async function cook({ views, key, W, H, makeCanvas, readBytes, readMotion, readHeight, params, euler, clip, fps, warm }) {
  if (!session || session.key !== key) {
    const canvas = makeCanvas();
    session = await open({ views, key, W, H, canvas, readBytes, motion: await readMotion(), height: await readHeight() });
  }
  const s = session, engine = s.engine;
  engine.setParams(params);
  engine.setEuler(euler[0], euler[1], euler[2]);
  const dt = 1 / Math.max(1, fps);
  const jumped = s.frames === 0 || Math.abs(clip - s.lastTime) > 0.5;
  const n = jumped ? Math.max(1, warm) : 1;
  for (let i = 0; i < n; i++) { await seekAll(s, clip - (n - 1 - i) * dt); engine.step(dt); }
  engine.render();
  s.frames += n; s.lastTime = clip;
  return s.canvas;
}
