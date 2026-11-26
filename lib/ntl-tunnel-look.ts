// ntl-tunnel-look — the five look tests of the Mare Street tunnel (P371, 16 Nov 2026), after Marcus:
// "from this massive additive lighting overload into something more graphical, a little less flat,
// not so overly glowing". Shared by ntl-look-signs and ntl-look-finish. What all five share: signs
// composited back to front with normal "over" blending, so near signs hide far ones; no bloom;
// depth from scale, distance darkening and edges. Each look then has its own inks and finish:
//   print  — screen print: flat fills, hard edges, five inks picked in OKLCH, a dark offset shadow
//   enamel — lightbox/enamel panels with real thickness, lit faces with falloff, a 1–2 px halo
//   riso   — two inks in halftone on dark paper, overprint multiplies, slight misregistration
//   tube   — thin neon tube outlines on dark backing plates, tight halo, tone-mapped (never clips)
//   atmos  — hard solid shapes on an OKLCH ramp near → far, fog by distance, one red accent ≤ 3×
// Host-free (portable nodes use it). Colours are OKLCH triples [L, C, h].
import { oklch } from './plotter-pure';
import { project, type Cam } from './ntl-tunnel';
import type { PlacedV2 } from './ntl-tunnel-v2';

export type LookId = 'print' | 'enamel' | 'riso' | 'tube' | 'atmos';
export type RGB = [number, number, number];
type LCH = [number, number, number];

export type LookSpec = {
  id: LookId;
  /** the street (base) colour */
  street: LCH;
  /** fog: full colour to `clear` m, then exponential over `depth` m; `steps` > 0 quantises it */
  clear: number; depth: number; steps: number;
  /** plate / letter pairs a sign picks from (plate null = letters only) */
  pairs: Array<[LCH, LCH]>;
  /** colour for letters-only signs */
  solo: LCH[];
  /** shadow / extrusion ink */
  shadow: LCH;
  /** flood colours in turn */
  floods: LCH[];
  /** inks the print pass quantises to, or the riso inks [paper, A, B] */
  inks: LCH[];
};

const P = {
  paper: [0.15, 0.025, 272] as LCH,
  deep: [0.3, 0.11, 272] as LCH,
  blue: [0.5, 0.2, 264] as LCH,
  cyan: [0.82, 0.13, 212] as LCH,
  lilac: [0.74, 0.14, 305] as LCH,
  cream: [0.95, 0.035, 95] as LCH,
};

export const LOOKS: Record<LookId, LookSpec> = {
  print: {
    id: 'print', street: P.paper, clear: 12, depth: 26, steps: 3,
    pairs: [[P.blue, P.cream], [P.cyan, P.deep], [P.lilac, P.deep], [P.cream, P.blue], [P.deep, P.cyan], [P.blue, P.cyan], [P.lilac, P.cream]],
    solo: [P.cream, P.cyan, P.lilac],
    shadow: P.deep,
    floods: [P.cyan, P.lilac, P.blue, P.cream, P.deep, P.lilac],
    inks: [P.paper, P.deep, P.blue, P.cyan, P.lilac, P.cream],
  },
  enamel: {
    id: 'enamel', street: [0.12, 0.02, 270], clear: 12, depth: 30, steps: 0,
    pairs: [[[0.52, 0.17, 262], [0.97, 0.02, 95]], [[0.7, 0.12, 212], [0.17, 0.04, 270]], [[0.58, 0.15, 300], [0.97, 0.02, 95]], [[0.88, 0.035, 240], [0.3, 0.12, 266]], [[0.33, 0.1, 268], [0.92, 0.07, 205]], [[0.66, 0.13, 180], [0.17, 0.04, 270]]],
    solo: [[0.9, 0.06, 210], [0.78, 0.11, 300], [0.95, 0.03, 95]],
    shadow: [0.2, 0.06, 270],
    floods: [[0.52, 0.17, 262], [0.7, 0.12, 212], [0.58, 0.15, 300], [0.88, 0.035, 240], [0.33, 0.1, 268]],
    inks: [],
  },
  riso: {
    id: 'riso', street: [0.17, 0.02, 285], clear: 8, depth: 30, steps: 0,
    // plates in ink A (blue), letters in ink B (fluorescent pink) or knocked out to paper
    pairs: [[[0.64, 0.16, 248], [0.72, 0.2, 352]], [[0.64, 0.16, 248], [0.17, 0.02, 285]], [[0.72, 0.2, 352], [0.17, 0.02, 285]], [[0.72, 0.2, 352], [0.64, 0.16, 248]]],
    solo: [[0.72, 0.2, 352], [0.64, 0.16, 248]],
    shadow: [0.17, 0.02, 285],
    floods: [[0.64, 0.16, 248], [0.72, 0.2, 352], [0.64, 0.16, 248], [0.72, 0.2, 352]],
    inks: [[0.17, 0.02, 285], [0.64, 0.16, 248], [0.72, 0.2, 352]],
  },
  tube: {
    id: 'tube', street: [0.1, 0.015, 270], clear: 14, depth: 34, steps: 0,
    // [backing plate, tube colour]
    pairs: [[[0.19, 0.03, 268], [0.93, 0.08, 205]], [[0.19, 0.03, 268], [0.88, 0.1, 300]], [[0.19, 0.03, 268], [0.97, 0.025, 95]], [[0.21, 0.04, 255], [0.87, 0.11, 165]], [[0.19, 0.03, 268], [0.8, 0.13, 252]]],
    solo: [[0.93, 0.08, 205]],
    shadow: [0.1, 0.015, 270],
    floods: [[0.5, 0.17, 262], [0.68, 0.14, 300], [0.8, 0.11, 205], [0.42, 0.15, 280]],
    inks: [],
  },
  atmos: {
    id: 'atmos', street: [0.14, 0.04, 268], clear: 4, depth: 40, steps: 12,
    pairs: [], solo: [], shadow: [0.14, 0.04, 268],
    floods: [[0.5, 0.19, 262], [0.82, 0.13, 205], [0.33, 0.13, 268], [0.72, 0.17, 230]],
    // the ramp, far (index 0) to near; cream is the nearest letter colour
    inks: [[0.14, 0.04, 268], [0.21, 0.07, 268], [0.33, 0.13, 266], [0.5, 0.19, 262], [0.72, 0.17, 232], [0.88, 0.13, 205], [0.97, 0.03, 95]],
  },
};

/** London Starglow red, the single emissive accent of the atmos look. */
export const STARGLOW: LCH = [0.63, 0.24, 27];

export const lookOf = (s: string): LookSpec => LOOKS[(String(s).trim() as LookId)] ?? LOOKS.print;

export const rgbOf = (c: LCH): RGB => oklch(c[0], c[1], c[2]);
export const css = (c: RGB, a = 1) =>
  `rgba(${Math.round(Math.min(1, Math.max(0, c[0])) * 255)},${Math.round(Math.min(1, Math.max(0, c[1])) * 255)},${Math.round(Math.min(1, Math.max(0, c[2])) * 255)},${a})`;
export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const scaleL = (c: LCH, k: number): LCH => [c[0] * k, c[1], c[2]];

/** Atmos ramp at t (0 = near, 1 = far), interpolated in OKLCH between the ramp stops (cream excluded). */
export function ramp(t: number): RGB {
  const stops = LOOKS.atmos.inks.slice(0, 6).reverse(); // near .. far
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
  const a = stops[i], b = stops[i + 1];
  return rgbOf([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
}

export type LookSign = PlacedV2 & { lookMask?: string; lookTube?: string };

/**
 * A sign panel in perspective as vertical strips, composited "over": each strip overlaps its
 * neighbour by a fraction of a pixel so no seam lets the street through. Caller sets the op.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function drawPanelOver(g: any, cam: Cam, s: PlacedV2, z: number, tex: any, alpha: number) {
  const a = (s.yaw * Math.PI) / 180;
  const dx = Math.sin(a), dz = s.side === 'left' ? Math.cos(a) : -Math.cos(a);
  const h = s.w / s.aspect;
  const at = (u: number) => {
    const x = s.x + (u - 0.5) * s.w * dx, zz = z + (u - 0.5) * s.w * dz;
    const top = project(cam, x, s.y + h / 2, zz), bot = project(cam, x, s.y - h / 2, zz);
    return top && bot ? { x: top[0], top: top[1], bot: bot[1] } : null;
  };
  const TW = tex.width, TH = tex.height;
  g.globalAlpha = Math.min(1, Math.max(0, alpha));
  const e0 = at(0), e1 = at(1);
  if (Math.abs(dz) < 0.02 && e0 && e1) {
    const x0 = Math.min(e0.x, e1.x), x1 = Math.max(e0.x, e1.x);
    if (x1 < 0 || x0 > cam.W || e0.bot < 0 || e0.top > cam.H) { g.globalAlpha = 1; return; }
    if (s.flip) {
      g.save(); g.translate(x1, 0); g.scale(-1, 1);
      g.drawImage(tex, 0, 0, TW, TH, 0, e0.top, x1 - x0, e0.bot - e0.top);
      g.restore();
    } else g.drawImage(tex, 0, 0, TW, TH, x0, e0.top, x1 - x0, e0.bot - e0.top);
    g.globalAlpha = 1;
    return;
  }
  const span = e0 && e1 ? Math.abs(e1.x - e0.x) : cam.W;
  const count = Math.min(240, Math.max(6, Math.ceil(span / 2.5)));
  let prev = at(0);
  for (let i = 1; i <= count; i++) {
    const u0 = (i - 1) / count, u1 = i / count;
    const cur = at(u1);
    if (prev && cur) {
      const x0 = Math.min(prev.x, cur.x), x1 = Math.max(prev.x, cur.x);
      if (x1 > 0 && x0 < cam.W) {
        const top = (prev.top + cur.top) / 2, bot = (prev.bot + cur.bot) / 2;
        const su = s.flip ? 1 - u1 : u0;
        g.drawImage(tex, su * TW, 0, (u1 - u0) * TW, TH, x0 - 0.4, top, Math.max(0.05, x1 - x0) + 0.8, bot - top);
      }
    }
    prev = cur;
  }
  g.globalAlpha = 1;
}

/** The panel's corners: front and back (thickness `t` m away from the camera side). */
export function panelBox(s: PlacedV2, z: number, camZ: number, t: number) {
  const a = (s.yaw * Math.PI) / 180;
  const dx = Math.sin(a), dz = s.side === 'left' ? Math.cos(a) : -Math.cos(a);
  let nx = -dz, nz = dx;
  if ((0 - s.x) * nx + (camZ - z) * nz < 0) { nx = -nx; nz = -nz; }
  const h = s.w / s.aspect;
  const F = (u: number, vy: number): [number, number, number] => [s.x + (u - 0.5) * s.w * dx, s.y + vy * h / 2, z + (u - 0.5) * s.w * dz];
  const B = (u: number, vy: number): [number, number, number] => { const p = F(u, vy); return [p[0] - nx * t, p[1], p[2] - nz * t]; };
  return { F, B, dx, dz, h };
}
