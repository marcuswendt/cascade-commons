// plotter-source — the picture the plotter reads. A file (image, or a video frame at `frame`), or a
// procedural stand-in: `rock` (a veined grey stone on white, after the New Conditions cover) or `sphere`
// (the HTML plotter tool's own demo: a lit ball with a contact shadow).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { mkdirSync } from 'node:fs';
import { videoFrame } from '@field/cascade-kit/video';
import { C, WORK, abs, canvas, exists, fbm, hash1, savePng, vn } from '../../lib/plotter-kit';

export const definition = {
  apiVersion: 1,
  label: 'Plotter Source',
  description: 'Loads the picture a plotter node traces: an image file, one frame of a video (needs ffmpeg), or a procedural stand-in (a veined grey rock or a lit sphere).',
  category: 'load',
  tags: ['plotter', 'source', 'video frame', 'rock', 'sphere', 'procedural', 'new conditions'],
  icon: 'Image',
  runsOn: 'server',
  inputs: {},
  outputs: {
    image: { kind: 'data', type: 'image', description: 'The source picture as a PNG on white, at the file size or the procedural size.' },
  },
  props: {
    path: { type: 'string', default: '', label: 'Image or video file (project-relative or absolute; empty = procedural)', description: 'Image or video file (.mp4, .mov, .m4v, .webm), project-relative or absolute. Empty or missing uses the procedural stand-in.' },
    procedural: { type: 'string', control: 'select', options: ['rock', 'sphere'], default: 'rock', label: 'Procedural stand-in', description: 'Stand-in when no file is set: rock (veined grey stone, sized by Long side) or sphere (fixed 900 x 1100 lit ball).' },
    seed: { type: 'int', default: 3, label: 'Seed (rock)', description: 'Random seed for the rock outline, relief and veins.' },
    size: { type: 'int', default: 1200, label: 'Long side (px)', description: 'Rock height in pixels; width is 0.8 of it. Files keep their own size.' },
    frame: { type: 'float', default: 0, label: 'Frame (video sources; drive with $F)', description: 'Timeline frame to grab from a video source; time = frame / fps seconds.' },
    fps: { type: 'float', default: 30, label: 'Timeline fps (video sources)', description: 'Frames per second used to turn Frame into seconds for video sources.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const p = context.props;
  const id = context.nodeId;
  const file = (p.path || '').trim();
  if (file && exists(file)) {
    if (/\.(mp4|mov|m4v|webm)$/i.test(file)) {
      const out = `${WORK}/${id}.png`;
      mkdirSync(abs(WORK), { recursive: true });
      const t = Math.max(0, p.frame) / Math.max(1, p.fps);
      // one frame through @field/cascade-kit/video (PATH, then Homebrew); a failure leaves no
      // frame, which toCanvas reports, as before
      try { videoFrame(abs(file), t, abs(out)); } catch { /* reported by toCanvas below */ }
      context.outputs.image.set(savePng(await toCanvas(out), out));
      return;
    }
    context.outputs.image.set(savePng(await toCanvas(file), `${WORK}/${id}.png`));
    return;
  }
  const cv = p.procedural === 'sphere' ? sphere() : rock(p.seed, p.size);
  context.outputs.image.set(savePng(cv, `${WORK}/${id}.png`));
}

async function toCanvas(path: string) {
  const im = await C.loadImage(abs(path));
  const { cv, g } = canvas(im.width, im.height);
  g.drawImage(im, 0, 0);
  return cv;
}

/** The HTML tool's makeDemo(), verbatim. */
function sphere() {
  const { cv, g } = canvas(900, 1100);
  g.fillStyle = '#fff'; g.fillRect(0, 0, 900, 1100);
  const cx = 450, cy = 470, R = 300;
  const rg = g.createRadialGradient(cx - 110, cy - 120, 30, cx, cy, R);
  rg.addColorStop(0, '#fafafa'); rg.addColorStop(0.45, '#9a9a9a'); rg.addColorStop(0.8, '#2c2c2c'); rg.addColorStop(1, '#0a0a0a');
  g.fillStyle = rg; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
  const sg = g.createRadialGradient(cx, cy + R + 80, 10, cx, cy + R + 80, 280);
  sg.addColorStop(0, 'rgba(20,20,20,.85)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sg; g.beginPath(); g.ellipse(cx, cy + R + 70, 270, 60, 0, 0, Math.PI * 2); g.fill();
  return cv;
}

/** A tilted, veined grey stone on white: noisy elongated outline, fbm relief lit from the top left,
 * ridged pale veins. Plain greys so the plotter's threshold reads it like the cover rock. */
function rock(seed: number, size: number) {
  const W = Math.round(size * 0.8), H = size;
  const { cv, g } = canvas(W, H);
  const img = g.createImageData(W, H);
  const d = img.data;
  const sx = seed * 17.31;
  const rot = -0.55 + (hash1(sx + 1) - 0.5) * 0.3;
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const rx = 0.33, ry = 0.55; // elongated, in units of W; leaves room for the wobble and the tilt
  const height = (x: number, y: number) => fbm(x * 3.1 + sx, y * 3.1 - sx, 5) + 0.35 * ridge(x * 7 + sx, y * 7);
  const ridge = (x: number, y: number) => 1 - Math.abs(vn(x, y) * 2 - 1);
  const L = [-0.55, -0.62, 0.56];
  // the wobble's per-harmonic constants depend only on the seed: computed once, not per pixel
  const c1: number[] = [], c2: number[] = [];
  for (let f = 2; f < 7; f++) { c1[f] = (hash1(sx + f * 3.7) - 0.5) * (0.22 / f); c2[f] = hash1(sx + f) * 6.28; }
  // |wobble| cannot exceed each harmonic's amplitude plus half the fbm term (fbm is in 0..1)
  let bound = 0.5 * 0.12 + 1e-9;
  for (let f = 2; f < 7; f++) bound += Math.abs(c1[f]);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const u = (i - W / 2) / W, v = (j - H * 0.5) / W;
      const xr = u * cr + v * sr, yr = -u * sr + v * cr;
      const k = (j * W + i) * 4;
      // clearly outside the stone whatever the wobble: white, no noise needed
      if (Math.sqrt((xr / rx) ** 2 + (yr / ry) ** 2) - bound >= 1) { d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = 255; continue; }
      const ang = Math.atan2(yr, xr);
      let wob = 0;
      for (let f = 2; f < 7; f++) wob += c1[f] * Math.cos(f * ang + c2[f]);
      wob += (fbm(Math.cos(ang) * 2 + sx, Math.sin(ang) * 2, 4) - 0.5) * 0.12;
      const r = Math.sqrt((xr / rx) ** 2 + (yr / ry) ** 2) - wob;
      if (r >= 1) { d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = 255; continue; }
      const e = 0.004;
      const h0 = height(u, v), hx = height(u + e, v), hy = height(u, v + e);
      const dome = Math.sqrt(Math.max(0, 1 - r * r));
      let nx = -(hx - h0) / e * 0.14 - xr * 0.9 * (1 - dome), ny = -(hy - h0) / e * 0.14 - yr * 0.9 * (1 - dome), nz = 0.6 + dome * 0.6;
      const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
      const lit = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
      const vein = Math.max(0, ridge(u * 5.5 + sx * 0.3, v * 5.5 + 2) - 0.86) / 0.14;
      let val = 0.06 + 0.82 * lit ** 1.6 + 0.3 * (h0 - 0.5);
      val = val * (1 - vein) + Math.min(1, val + 0.55) * vein;
      const c = Math.max(0, Math.min(255, val * 255));
      d[k] = c; d[k + 1] = c * 0.995; d[k + 2] = c * 0.985; d[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return cv;
}
