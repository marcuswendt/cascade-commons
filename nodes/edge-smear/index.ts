// edge-smear — a slit-scan over the New Conditions spreads tape. The tape feeds downward in jerks:
// each spread holds above a horizontal scan line, then the next one is pulled through. Above the
// line the sheet is shown as it is. Below it, every pixel row is a past instant of the one row under
// the line, so while a spread holds, that row is dragged into long vertical streaks of ink, and while
// the tape moves, whole spreads are squeezed into ledges. Columns are grouped into blocks that record
// at slightly different speeds, which pixel-steps the streak ends; the odd block tears to another
// instant. Each recorded instant has its own exposure, and the odd one catches a piece's pen colour
// as a hairline, the way a page edge shows its ink. Loops exactly every 8 × framesPerSpread frames.
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { existsSync, readFileSync } from 'node:fs';
import { abs, canvas, hash1, hash2, loadImage, refPath, savePng, vn } from '../../lib/plotter-kit';
import { PEN_RGB, inOut, mod, tapeCache } from '../../lib/nc-smear-kit';

export const definition = {
  apiVersion: 1,
  label: 'Edge Smear',
  description: 'Animates a slit-scan over a tape of spreads: each spread holds above a scan line while the row under it smears into long vertical streaks, in a seamless loop.',
  category: 'video',
  tags: ['slit-scan', 'smear', 'streak', 'animation', 'loop', 'spreads'],
  icon: 'ScanLine',
  runsOn: 'server',
  inputs: { tape: { kind: 'data', type: 'image', description: 'The spreads tape: 8 spreads stacked vertically in one image.' } },
  outputs: { image: { kind: 'data', type: 'image', description: 'The frame.' } },
  props: {
    frame: { type: 'float', default: 1, label: 'Frame (drive with $F; loop starts at 1)', description: 'Frame number; drive with $F, the loop starts at 1.' },
    format: { type: 'string', control: 'select', options: ['9:16', '4:5'], default: '9:16', label: 'Format', description: 'Frame aspect ratio, 9:16 or 4:5.' },
    framesPerSpread: { type: 'int', default: 30, label: 'Frames per spread', description: 'Frames per spread; the loop is 8 × this.' },
    hold: { type: 'float', default: 0.55, label: 'Hold (share of each spread’s time)', description: 'Share (0-1) of each spread’s time it holds still; the rest it moves.' },
    scanAt: { type: 'float', default: 0, label: 'Scan line height (0 = format default)', description: 'Height of the scan line as a fraction of the frame; 0 uses the format default.' },
    cut: { type: 'float', default: 0.8, label: 'Where the line cuts the held spread (× spread height)', description: 'Where the scan line cuts the held spread, as a fraction of the spread height.' },
    speed: { type: 'float', default: 0.013, label: 'Smear speed (× width per frame)', description: 'Smear speed as a fraction of the width per frame.' },
    block: { type: 'float', default: 0.008, label: 'Column block (× width)', description: 'Width of a column block as a fraction of the width.' },
    step: { type: 'float', default: 0.008, label: 'Vertical pixel step (× width)', description: 'Vertical pixel step as a fraction of the width.' },
    lag: { type: 'float', default: 0.3, label: 'Speed spread between blocks', description: 'How much block speeds differ (0 = all the same).' },
    tears: { type: 'float', default: 0.035, label: 'Tears (chance per block and band)', description: 'Chance (0-1) per block and band that it tears to another instant.' },
    hairlines: { type: 'float', default: 0.03, label: 'Pen-colour hairlines (chance per instant)', description: 'Chance (0-1) per recorded instant of a pen-colour hairline.' },
    seed: { type: 'int', default: 4, label: 'Seed', description: 'Random seed for blocks, tears and hairlines.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const tp = refPath(context.inputs.tape);
  if (!tp) throw new Error('edge-smear needs the spreads tape');
  if (!tapeCache.cur || tapeCache.cur.path !== tp) {
    const im = await loadImage(tp);
    const c = canvas(im.width, im.height);
    c.g.drawImage(im, 0, 0);
    tapeCache.cur = { path: tp, w: im.width, h: im.height, d: c.g.getImageData(0, 0, im.width, im.height).data };
  }
  const { w: W, h: L, d: T } = tapeCache.cur;
  const H = Math.round(P.format === '4:5' ? (W * 5) / 4 : (W * 16) / 9);
  const S = L / 8, Hs = Math.round((W * 25) / 36);
  const F = Math.max(4, P.framesPerSpread);
  // The schedule: a tape may carry <tape>.json (segments in play order: top row, height, frames, hold,
  // cut, pen), as nc-year-tape writes. Without one, the 8 equal spreads of nc-spreads.
  type Seg = { top: number; h: number; frames: number; hold: number; cut: number; pen: number };
  const sj = abs(tp) + '.json';
  const segs: Seg[] = existsSync(sj)
    ? (JSON.parse(readFileSync(sj, 'utf8')).segments as Seg[])
    : Array.from({ length: 8 }, (_, k) => ({ top: (7 - k) * S, h: Hs, frames: F, hold: P.hold, cut: P.cut, pen: k }));
  const start: number[] = []; let period = 0;
  for (const s of segs) { start.push(period); period += s.frames; }
  const ys = Math.round(H * (P.scanAt > 0 ? P.scanAt : P.format === '4:5' ? 0.63 : 0.56));
  const t = mod(P.frame - 1, period);

  // tape row under the scan line at time τ (frames). Advancing to the next segment moves the row up
  // the tape (play order runs bottom → top), so the sheet travels downward; the last wraps to the first.
  const cutRow = (k: number) => segs[k].top + segs[k].cut * segs[k].h;
  const segAt = (tau: number) => { const tt = mod(tau, period); let k = segs.length - 1; while (k > 0 && start[k] > tt) k--; return k; };
  const rowAt = (tau: number) => {
    const tt = mod(tau, period), k = segAt(tt), s = segs[k], ph = (tt - start[k]) / s.frames;
    const adv = ph < s.hold ? 0 : inOut((ph - s.hold) / (1 - s.hold));
    const a = cutRow(k), b = k + 1 < segs.length ? cutRow(k + 1) : cutRow(0) - L;
    return mod(a + adv * (b - a), L);
  };
  const pieceAt = (tau: number) => segs[segAt(tau)].pen;

  const { cv, g } = canvas(W, H);
  const img = g.createImageData(W, H);
  const o = img.data as Uint8ClampedArray;
  const c0 = rowAt(t);

  // above the line: the sheet as it is
  for (let y = 0; y < ys; y++) {
    const r = Math.floor(mod(c0 - (ys - y), L));
    o.set(T.subarray(r * W * 4, (r + 1) * W * 4), y * W * 4);
  }

  // below the line: recorded instants
  const v = Math.max(0.2, P.speed * W);
  const bw = Math.max(1, Math.round(P.block * W)), q = Math.max(1, Math.round(P.step * W));
  const nb = Math.ceil(W / bw);
  const kb = new Float32Array(nb);
  for (let b = 0; b < nb; b++) {
    const n = vn(b * 0.07 + P.seed * 13.1, P.seed * 7.7) * 0.75 + vn(b * 0.45 + 3.3, P.seed) * 0.25; // neighbours agree: curved stairs
    kb[b] = 1 + P.lag * (n - 0.5) * 2;
  }
  for (let y = ys; y < H; y++) {
    const dq = Math.floor((y - ys) / q) * q;
    const band = Math.floor(dq / (q * 5));
    for (let b = 0; b < nb; b++) {
      let tau = t - dq / (v * kb[b]);
      const hr = hash2(b * 1.37 + P.seed, band * 2.91 + 0.5);
      if (dq > 0 && hr < P.tears) tau -= (2 + 10 * hash1(b * 9.1 + band * 3.3)) * (hash1(band + b) < 0.5 ? 1 : -0.4);
      // exposure: one step records every row that crossed the line during its time slice, averaged,
      // so a fast pull blurs into streaks and a held row stays sharp
      const r1 = rowAt(tau), r0 = rowAt(tau - q / (v * kb[b]));
      let span = r1 - r0; if (span > L / 2) span -= L; if (span < -L / 2) span += L;
      const ns = Math.min(24, Math.max(1, Math.ceil(Math.abs(span))));
      const rows: number[] = [];
      for (let s = 0; s < ns; s++) rows.push(Math.floor(mod(r0 + (span * (s + 0.5)) / ns, L)));
      const inst = Math.floor(tau * 2); // one recorded instant every half frame
      const exp = 1 + 0.05 * (hash1(inst * 12.9898 + P.seed) - 0.5);
      const pen = pieceAt(tau);
      const hair = pen >= 0 && (y - ys) % q === 0 && hash1(inst * 78.233 + P.seed * 3) < P.hairlines ? PEN_RGB[pen] : null; // one pixel thin
      const x1 = Math.min(W, (b + 1) * bw);
      for (let x = b * bw; x < x1; x++) {
        const di = (y * W + x) * 4;
        let R = 0, G = 0, B = 0;
        for (const r of rows) { const si = (r * W + x) * 4; R += T[si]; G += T[si + 1]; B += T[si + 2]; }
        R /= 255 * ns; G /= 255 * ns; B /= 255 * ns;
        if (hair && R * 0.3 + G * 0.59 + B * 0.11 > 0.8) { R = hair[0]; G = hair[1]; B = hair[2]; } // paper takes the pen; ink stays ink
        o[di] = Math.min(255, R * exp * 255); o[di + 1] = Math.min(255, G * exp * 255); o[di + 2] = Math.min(255, B * exp * 255); o[di + 3] = 255;
      }
    }
  }
  g.putImageData(img, 0, 0);
  context.outputs.image.set(savePng(cv, `renders/nc-smear/_work/${context.nodeId}.png`) as ImageRef);
}
