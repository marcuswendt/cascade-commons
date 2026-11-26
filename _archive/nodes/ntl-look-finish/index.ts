// ntl-look-finish — puts a tunnel look test together (P371, 16 Nov 2026), back to front, all "over":
// the street (or the flood colour), far signs, the gates and street furniture (hard-edged: soft
// light passes keyed out, the rest made opaque), near signs, the details, the huge letters, then the
// look's own finish pass:
//   print  — every pixel to the nearest of five inks (OKLab), so all edges are hard and fills flat
//   enamel — a tight 1–2 px halo from the brightest letters only, soft-clipped
//   riso   — separated into two inks, halftone screens at 15° and 75°, the second ink misregistered,
//            overprint multiplies on dark paper
//   tube   — a tight halo from the tubes, tone-mapped so overlaps never clip to white
//   atmos  — a gradient map onto the near → far ramp; the London Starglow red kept as it is
// The flood paints the base in the look's flood colours; the street stays on it as solid shapes,
// or as black silhouettes on its invert steps. No bloom, no additive stacking.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { readImage, surface, writeImage } from 'cascade/image';
import { refPath } from '../../lib/plotter-pure';
import { labToRgb8, rgb8ToLab } from '../../lib/nc-flip-colour';
import type { Score } from '../../lib/ntl-tunnel-v2';
import { css, lookOf, mix, rgbOf, type LookSpec, type RGB } from '../../lib/ntl-tunnel-look';

export const definition = {
  apiVersion: 1,
  label: 'NTL Look Finish',
  icon: 'Aperture',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {
    far: { kind: 'data', type: 'image' },
    near: { kind: 'data', type: 'image' },
    bridge: { kind: 'data', type: 'image' },
    furniture: { kind: 'data', type: 'image' },
    arches: { kind: 'data', type: 'image' },
    details: { kind: 'data', type: 'image' },
    huge: { kind: 'data', type: 'image' },
    ride: { kind: 'data', type: 'any' },
  },
  outputs: { image: { kind: 'data', type: 'image' } },
  props: {
    look: { type: 'string', default: 'print', label: 'Look: print, enamel, riso, tube, atmos' },
    vignette: { type: 'float', default: 0.22, label: 'Vignette' },
    halo: { type: 'float', default: 0.6, label: 'Tight halo (enamel, tube)' },
    cell: { type: 'float', default: 4.5, label: 'Halftone cell (px, riso)' },
    misreg: { type: 'string', default: '2, 1', label: 'Second ink misregistration (px x, y, riso)' },
  },
} as const satisfies NodeDefinition;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Img = any;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const L = lookOf(P.look);
  const I = context.inputs;
  const ride = I.ride as Score;
  if (!ride?.W || !refPath(I.near)) throw new Error('ntl-look-finish: wire the ride score and the look signs');
  const W = ride.W, H = ride.H;
  const load = async (r: unknown) => (refPath(r) ? readImage(context, refPath(r)) : null) as Promise<Img>;
  const fg = surface(W, H);
  const g = fg.context;
  g.clearRect(0, 0, W, H);
  const put = (im: Img) => { if (im) g.drawImage(im, 0, 0, W, H); };
  put(await load(I.far));
  for (const [key, keyed] of [['arches', true], ['bridge', false], ['furniture', false]] as const) {
    const im = await load(I[key]);
    if (im) put(harden(im, W, H, keyed));
  }
  put(await load(I.near));
  const det = await load(I.details);
  if (det) put(harden(det, W, H, true));
  const huge = await load(I.huge);
  if (huge) hugeLetters(g, huge, W, H, L);

  // the base: street, or the flood colour
  const out = surface(W, H);
  const o = out.context;
  const street = rgbOf(L.street);
  let base = street;
  if (ride.flood > 0) {
    const c = rgbOf(L.floods[((ride.floodStep % L.floods.length) + L.floods.length) % L.floods.length]);
    base = mix(street, c, ride.flood);
  }
  o.fillStyle = css(base);
  o.fillRect(0, 0, W, H);
  if (ride.phase === 'flood' && ride.flood > 0 && ride.floodInvert) {
    // the street as black silhouettes cut into the colour
    fg.context.globalCompositeOperation = 'source-in';
    fg.context.fillStyle = css(street);
    fg.context.fillRect(0, 0, W, H);
    fg.context.globalCompositeOperation = 'source-over';
  }
  o.drawImage(fg.canvas, 0, 0);
  if (P.vignette > 0) {
    const v = o.createRadialGradient(W / 2, H * 0.55, Math.min(W, H) * 0.4, W / 2, H * 0.55, Math.hypot(W, H) * 0.6);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, `rgba(0,0,0,${P.vignette})`);
    o.fillStyle = v;
    o.fillRect(0, 0, W, H);
  }
  const data = o.getImageData(0, 0, W, H);
  const d = data.data as Uint8ClampedArray;
  if (L.id === 'print') quantise(d, L);
  else if (L.id === 'riso') riso(d, W, H, L, P.cell, String(P.misreg).split(',').map(Number));
  else if (L.id === 'atmos') gradientMap(d, L);
  else halo(d, W, H, P.halo * (L.id === 'tube' ? 1 : 0.6), L.id === 'tube' ? 0.62 : 0.8);
  o.putImageData(data, 0, 0);
  context.outputs.image.set(await writeImage(context, out.canvas, `${context.nodeId}.png`));
}

/** A light layer made solid: soft passes keyed out, what is left opaque in its own colour on black. */
function harden(im: Img, W: number, H: number, keyed: boolean) {
  const s = surface(W, H);
  const g = s.context;
  g.clearRect(0, 0, W, H);
  g.drawImage(im, 0, 0, W, H);
  const data = g.getImageData(0, 0, W, H);
  const d = data.data as Uint8ClampedArray;
  for (let i = 0; i < d.length; i += 4) {
    if (keyed) {
      const m = Math.max(d[i], d[i + 1], d[i + 2]);
      d[i + 3] = m < 22 ? 0 : 255;
    } else {
      const a = d[i + 3] / 255;
      if (a < 0.06) { d[i + 3] = 0; continue; }
      d[i] *= a; d[i + 1] *= a; d[i + 2] *= a; d[i + 3] = 255;
    }
  }
  g.putImageData(data, 0, 0);
  return s.canvas;
}

/** The huge cropped letters, cut hard; print and enamel get a dark extrusion, tube an outline. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function hugeLetters(g: any, huge: Img, W: number, H: number, L: LookSpec) {
  const s = surface(W, H);
  const sg = s.context;
  sg.clearRect(0, 0, W, H);
  sg.drawImage(huge, 0, 0, W, H);
  const data = sg.getImageData(0, 0, W, H);
  const d = data.data as Uint8ClampedArray;
  for (let i = 3; i < d.length; i += 4) d[i] = d[i] > 128 ? 255 : 0;
  if (L.id === 'tube') {
    // a dark plate the letter's shape, its outline as a tube
    const r = 3;
    const on = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && d[(y * W + x) * 4 + 3] > 0;
    const edge = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!on(x, y)) continue;
      if (!on(x - r, y) || !on(x + r, y) || !on(x, y - r) || !on(x, y + r)) edge[y * W + x] = 1;
    }
    const plate = rgbOf(L.pairs[0][0]), tube = rgbOf(L.pairs[0][1]);
    for (let p = 0, i = 0; p < edge.length; p++, i += 4) {
      if (!d[i + 3]) continue;
      const c = edge[p] ? tube : plate;
      d[i] = c[0] * 255; d[i + 1] = c[1] * 255; d[i + 2] = c[2] * 255;
    }
  }
  sg.putImageData(data, 0, 0);
  if (L.id === 'print' || L.id === 'enamel') {
    const sh = surface(W, H);
    sh.context.clearRect(0, 0, W, H);
    sh.context.drawImage(s.canvas, 0, 0);
    sh.context.globalCompositeOperation = 'source-in';
    sh.context.fillStyle = css(rgbOf(L.shadow));
    sh.context.fillRect(0, 0, W, H);
    const steps = L.id === 'print' ? 1 : 8;
    const off = W * 0.012;
    for (let j = steps; j >= 1; j--) g.drawImage(sh.canvas, (off * j) / steps, (off * j) / steps);
  }
  g.drawImage(s.canvas, 0, 0);
}

function quantise(d: Uint8ClampedArray, L: LookSpec) {
  const inks = L.inks.map((c) => { const r = rgbOf(c); const lab = new Float32Array(3); rgb8ToLab(Math.round(r[0] * 255), Math.round(r[1] * 255), Math.round(r[2] * 255), lab, 0); return { lab, rgb: r.map((v) => Math.round(v * 255)) }; });
  const lab = new Float32Array(3);
  const memo = new Map<number, number>();
  for (let i = 0; i < d.length; i += 4) {
    const key = ((d[i] >> 2) << 12) | ((d[i + 1] >> 2) << 6) | (d[i + 2] >> 2);
    let best = memo.get(key);
    if (best === undefined) {
      rgb8ToLab(d[i], d[i + 1], d[i + 2], lab, 0);
      let bd = 1e9; best = 0;
      for (let k = 0; k < inks.length; k++) {
        const q = inks[k].lab;
        const e = 1.3 * (lab[0] - q[0]) ** 2 + (lab[1] - q[1]) ** 2 + (lab[2] - q[2]) ** 2;
        if (e < bd) { bd = e; best = k; }
      }
      memo.set(key, best);
    }
    const c = inks[best].rgb;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
  }
}

function riso(d: Uint8ClampedArray, W: number, H: number, L: LookSpec, cell: number, mis: number[]) {
  const [p, A, B] = L.inks.map(rgbOf) as [RGB, RGB, RGB];
  // least squares: c ≈ p + a (A − p) + b (B − p)
  const u = [A[0] - p[0], A[1] - p[1], A[2] - p[2]], v = [B[0] - p[0], B[1] - p[1], B[2] - p[2]];
  const uu = u[0] * u[0] + u[1] * u[1] + u[2] * u[2], vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2], uv = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const det = uu * vv - uv * uv;
  const da = new Float32Array(W * H), db = new Float32Array(W * H);
  for (let q = 0, i = 0; q < da.length; q++, i += 4) {
    const c0 = d[i] / 255 - p[0], c1 = d[i + 1] / 255 - p[1], c2 = d[i + 2] / 255 - p[2];
    const cu = c0 * u[0] + c1 * u[1] + c2 * u[2], cv = c0 * v[0] + c1 * v[1] + c2 * v[2];
    da[q] = Math.min(1, Math.max(0, (cu * vv - cv * uv) / det));
    db[q] = Math.min(1, Math.max(0, (cv * uu - cu * uv) / det));
  }
  const screen = (x: number, y: number, deg: number) => {
    const t = (deg * Math.PI) / 180, cs = Math.cos(t), sn = Math.sin(t);
    const uu2 = (x * cs + y * sn) / cell, vv2 = (-x * sn + y * cs) / cell;
    return 0.5 - 0.25 * (Math.cos(2 * Math.PI * uu2) + Math.cos(2 * Math.PI * vv2));
  };
  const k = cell * 0.9;
  const mx = Math.round(mis[0] || 0), my = Math.round(mis[1] || 0);
  const AB: RGB = [A[0] * B[0], A[1] * B[1], A[2] * B[2]];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const q = y * W + x, i = q * 4;
    const ca = Math.min(1, Math.max(0, (da[q] - screen(x, y, 15)) * k + 0.5)) * (da[q] > 0.02 ? 1 : 0);
    const xb = Math.min(W - 1, Math.max(0, x - mx)), yb = Math.min(H - 1, Math.max(0, y - my));
    const dbv = db[yb * W + xb];
    const cb = Math.min(1, Math.max(0, (dbv - screen(x, y, 75)) * k + 0.5)) * (dbv > 0.02 ? 1 : 0);
    const grain = ((Math.imul(q, 2654435761) >>> 24) / 255 - 0.5) * 0.035;
    for (let c = 0; c < 3; c++) {
      const base = p[c] * (1 - ca) + A[c] * ca;
      const ink = B[c] * (1 - ca) + AB[c] * ca;
      d[i + c] = Math.max(0, Math.min(255, (base * (1 - cb) + ink * cb + grain) * 255));
    }
  }
}

function gradientMap(d: Uint8ClampedArray, L: LookSpec) {
  const stops = L.inks.map((c) => ({ L: c[0], lab: [c[0], c[1] * Math.cos((c[2] * Math.PI) / 180), c[1] * Math.sin((c[2] * Math.PI) / 180)] }));
  const lab = new Float32Array(3);
  const memo = new Map<number, [number, number, number]>();
  const tmp = new Uint8ClampedArray(4);
  for (let i = 0; i < d.length; i += 4) {
    const key = ((d[i] >> 2) << 12) | ((d[i + 1] >> 2) << 6) | (d[i + 2] >> 2);
    let c = memo.get(key);
    if (!c) {
      rgb8ToLab(d[i], d[i + 1], d[i + 2], lab, 0);
      const C = Math.hypot(lab[1], lab[2]);
      let h = (Math.atan2(lab[2], lab[1]) * 180) / Math.PI;
      if (h < 0) h += 360;
      if (C > 0.12 && (h < 45 || h > 350)) c = [d[i], d[i + 1], d[i + 2]];
      else {
        const l = Math.min(stops[stops.length - 1].L, Math.max(stops[0].L, lab[0]));
        let k = 0;
        while (k < stops.length - 2 && l > stops[k + 1].L) k++;
        const a = stops[k], b = stops[k + 1];
        const f = (l - a.L) / Math.max(1e-4, b.L - a.L);
        labToRgb8(a.lab[0] + (b.lab[0] - a.lab[0]) * f, a.lab[1] + (b.lab[1] - a.lab[1]) * f, a.lab[2] + (b.lab[2] - a.lab[2]) * f, tmp, 0);
        c = [tmp[0], tmp[1], tmp[2]];
      }
      memo.set(key, c);
    }
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
  }
}

/** A tight halo (1–2 px) from the brightest pixels, added in float, then soft-clipped per channel. */
function halo(d: Uint8ClampedArray, W: number, H: number, amount: number, thr: number) {
  if (amount <= 0) return;
  const bright = new Float32Array(W * H * 3);
  for (let q = 0, i = 0; q < W * H; q++, i += 4) {
    const y = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
    const k = y > thr ? Math.min(1, (y - thr) / (1 - thr)) : 0;
    bright[q * 3] = (d[i] / 255) * k; bright[q * 3 + 1] = (d[i + 1] / 255) * k; bright[q * 3 + 2] = (d[i + 2] / 255) * k;
  }
  // two box passes of radius 1, then one of radius 2: a tight, roughly gaussian halo
  let src = bright;
  for (const r of [1, 1, 2]) {
    const tmp = new Float32Array(src.length), dst = new Float32Array(src.length);
    const n = 2 * r + 1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += src[(y * W + Math.min(W - 1, Math.max(0, x + k))) * 3 + c];
      tmp[(y * W + x) * 3 + c] = s / n;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += tmp[(Math.min(H - 1, Math.max(0, y + k)) * W + x) * 3 + c];
      dst[(y * W + x) * 3 + c] = s / n;
    }
    src = dst;
  }
  const knee = 0.78;
  for (let q = 0, i = 0; q < W * H; q++, i += 4) {
    for (let c = 0; c < 3; c++) {
      let x = d[i + c] / 255 + amount * src[q * 3 + c];
      if (x > knee) x = knee + (1 - knee) * (1 - Math.exp(-(x - knee) / (1 - knee)));
      d[i + c] = Math.round(x * 255);
    }
  }
}
