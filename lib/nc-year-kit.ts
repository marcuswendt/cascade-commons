// nc-year-kit — state-free helpers for nodes/nc-year-tape (the Edge Smear hero: a year of research).
import { hash1, smoothstep, vn } from './plotter-kit';

export const START = [15, 3, 6, 2, 8, 10, 12, 5]; // fortnight each article's topic starts (01 … 08)
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DAY0 = Date.UTC(2025, 11, 8);
export const label = (j: number) => { const d = new Date(DAY0 + j * 14 * 864e5); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
export const SCANS = ['being-human-now', 'resonant-spaces', 'agency', 'material-library'];

export type Item = { x: number; y: number; w: number; h: number; type: number; art: number; s: number };

/** The files on board j, in board units (0..1 of width / height). Deterministic per board. */
export function items(j: number, n: number, nb: number, seed: number): Item[] {
  const c = smoothstep(0.05, 1, j / (nb - 1)); // convergence: scatter → the book's grid
  const active = START.map((s, k) => (s <= j ? k : -1)).filter((k) => k >= 0);
  const out: Item[] = [];
  for (let i = 0; i < n; i++) {
    const h = (a: number) => hash1(j * 131.7 + i * 17.13 + a * 7.31 + seed * 3.7);
    const noise = !active.length || h(1) > 0.35 + 0.6 * c; // unassigned experiments
    const art = noise ? -1 : active[Math.floor(h(2) * active.length)];
    // scatter: clumped around a few wandering centres
    const cx = vn(j * 0.6 + Math.floor(h(3) * 4) * 3.1, seed), cy = vn(j * 0.5 + Math.floor(h(3) * 4) * 5.7, seed + 9);
    let x = cx + (h(4) - 0.5) * 0.7, y = cy + (h(5) - 0.5) * 0.7;
    let w = 0.04 + 0.22 * h(6) ** 2, hh = 0.03 + 0.16 * h(7) ** 2;
    if (art >= 0) { // the article's cell in a 2 × 4 grid, the way the book will order it
      const gx = (art % 2) * 0.5 + 0.06 + h(8) * 0.3, gy = Math.floor(art / 2) * 0.235 + 0.09 + h(9) * 0.12;
      x = x * (1 - c) + gx * c; y = y * (1 - c) + gy * c;
      w = w * (1 - c) + (0.08 + 0.12 * h(10)) * c; hh = hh * (1 - c) + (0.04 + 0.07 * h(11)) * c;
    }
    out.push({ x: Math.min(0.97 - w, Math.max(0.03, x)), y: Math.min(0.95 - hh, Math.max(0.08, y)), w, h: hh, type: Math.floor(h(12) * 6), art, s: h(13) });
  }
  return out;
}

/** Best-effort read of data/nc-timeline.json: any array of {date|week|start, count|n|items} bucketed into fortnights. */
export function fromTimeline(j: unknown, nb: number): number[] | null {
  const arr = Array.isArray(j) ? j : j && typeof j === 'object' ? (Object.values(j as object).find(Array.isArray) as unknown[] | undefined) : undefined;
  if (!arr?.length) return null;
  const out = new Array(nb).fill(0);
  for (const e of arr as Record<string, unknown>[]) {
    const d = Date.parse(String(e.date ?? e.week ?? e.start ?? ''));
    const n = Number(e.count ?? e.n ?? (Array.isArray(e.items) ? e.items.length : e.items) ?? 0);
    if (!Number.isFinite(d) || !Number.isFinite(n)) continue;
    const b = Math.floor((d - DAY0) / (14 * 864e5));
    if (b >= 0 && b < nb) out[b] += n;
  }
  return out.some((v) => v > 0) ? out : null;
}
