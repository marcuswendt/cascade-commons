// pen-live-data — fixed data for nodes/pen-live (New Conditions Vol 1, Pen Live): the pens, the
// piece titles and the machine geometry in u (1000 per short side; the 4:5 frame is 1000 × 1250 u).
import { hex, oklch } from './plotter-kit';

export type RGB = [number, number, number];
/** Pen 0 is black for type; pens 1..8 are the piece inks from the 5 Nov pages demo, in OKLCH. */
export const INKS: [number, number, number][] = [[0.87, 0.18, 98], [0.56, 0.21, 262], [0.66, 0.2, 148], [0.61, 0.23, 28], [0.6, 0.13, 115], [0.71, 0.19, 52], [0.67, 0.23, 355], [0.74, 0.13, 228]];
export const PEN_RGB: RGB[] = [hex('#1a1815'), ...INKS.map(([l, c, h]) => oklch(l, c, h))];
export const PIECES = ['Human First', 'Being Human Now', 'Resonant Spaces', 'Agency', 'Material Library', 'Being There', 'Leave More Gaps', 'Cloud Observatory'];
export const SHEET = { x0: 46, y0: 40, x1: 954, y1: 1110 };
export const COVER = { x0: 115, y0: 40, x1: 885, y1: 1110 };
export const RACK_Y = 1186;
export function slotX(i: number) { return 110 + (i * 780) / 8; }
export function css(c: RGB, a = 1) { return `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`; }
/** A neutral machine grey, by OKLCH lightness. */
export function ok(l: number, c = 0.004, h = 75) { return css(oklch(l, c, h)); }
