// pen-live-year — the year of research behind New Conditions Vol 1, for nodes/pen-live layout 'year'
// (the hero visual: a year of research plotted layer on layer until it becomes the book).
// PLACEHOLDER until Work/Projects/New Conditions/data/nc-timeline.json lands: 48 weeks from
// Dec 2025 (Claude Code lands) to Nov 2026, about 1,000 research items, each fed into one of the 8 pieces.
import { hash1, smoothstep } from './plotter-kit';

export const WEEKS = 48;
export const TARGET_ITEMS = 1000;
/** Where each piece's work gathers on the sheet (fractions of the sheet), above the title band. */
export const ZONES: [number, number][] = [[0.28, 0.17], [0.72, 0.15], [0.5, 0.34], [0.2, 0.46], [0.8, 0.43], [0.36, 0.64], [0.68, 0.66], [0.52, 0.5]];
/** Relative weight of each piece in the year's research (Resonant Spaces and Material Library ran longest). */
export const WEIGHTS = [1.0, 0.8, 1.4, 0.9, 1.3, 0.8, 0.7, 1.1];

/** Items per week: a slow start after Dec 2025, a busy spring of experiments and talks, a summer dip, the autumn push to print. */
export function weeklyCounts(): number[] {
  const raw: number[] = [];
  for (let w = 0; w < WEEKS; w++) {
    const t = w / (WEEKS - 1);
    const ramp = smoothstep(0, 0.35, t), summer = 1 - 0.55 * Math.exp(-(((t - 0.62) / 0.06) ** 2));
    const spike = hash1(w * 7.31 + 2) > 0.86 ? 1.8 : 1;
    raw.push((2 + 30 * ramp) * summer * spike * (0.75 + 0.5 * hash1(w * 3.7)));
  }
  const s = raw.reduce((a, b) => a + b, 0);
  return raw.map((v) => Math.max(1, Math.round((v * TARGET_ITEMS) / s)));
}

/** Which piece an item fed, by weight. */
export function pieceOf(k: number): number {
  const tot = WEIGHTS.reduce((a, b) => a + b, 0); let r = hash1(k) * tot;
  for (let i = 0; i < 8; i++) { r -= WEIGHTS[i]; if (r <= 0) return i + 1; }
  return 8;
}
