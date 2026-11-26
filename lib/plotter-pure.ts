// plotter-pure — the host-free half of plotter-kit: noise, colour, easing. No node:*, no
// @napi-rs/canvas, so the portable plotter-social nodes (plotter, social-layout, foil) can import it
// and still run in an exported browser editor. plotter-kit re-exports all of it for the server nodes.
// Drawing, files and fonts come from `cascade/image` (6 Nov 2026).
import { hexToSrgb, oklchToSrgb, srgbToOklab } from '@field/cascade-kit/colour';
import { fbm2, hash1, hash2, smoothstep, valueNoise1, valueNoise2 } from '@field/cascade-kit/noise';

export { hash1, hash2, smoothstep, srgbToOklab };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Ctx = any;

export const refPath = (r: unknown) => (r && typeof r === 'object' && 'path' in r ? String((r as { path: string }).path) : '');

/* ---- the HTML tool's noise (JS + its GLSL), from the kit under the names these nodes use ---- */
export const vnoise1 = valueNoise1;
export const vn = valueNoise2;
export const fbm = fbm2;

/* ---- colour: hex, sRGB <-> OKLab / OKLCH, from the kit ---- */
export const hex = hexToSrgb;
/** OKLCH -> sRGB 0..1. Out-of-gamut colours lose chroma (same L and hue), never get per-channel clipped. */
export function oklch(L: number, Cc: number, hDeg: number): [number, number, number] {
  return oklchToSrgb(Math.min(1, Math.max(0, L)), Cc, hDeg, { gamut: 'shrink' });
}

/* ---- easing for the plot-in ---- */
export function ease(name: string, t: number) {
  t = Math.min(1, Math.max(0, t));
  switch (name) {
    case 'linear': return t;
    case 'in': return t * t * t;
    case 'out': return 1 - (1 - t) ** 3;
    case 'sine': return 0.5 - 0.5 * Math.cos(Math.PI * t);
    default: return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2; // in-out cubic
  }
}
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
