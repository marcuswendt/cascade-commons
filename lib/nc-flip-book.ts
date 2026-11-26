// nc-flip-book geometry: the open book as textured grids. Spine along z at x = 0, right page x > 0,
// head at z = -H/2 (top of the page image), foot toward the camera. A leaf is a strip-sliced sheet
// hinged at the spine: each of nu vertical strips turns by its own angle, the fore-edge trailing the
// spine (a page bowing as it is released), a little more at the foot corner than the head, so the
// curl runs slightly diagonal. Pages dip into the gutter near the spine. Stack heights follow how far
// into the 37-spread book the run is, so the block shifts from right to left as the pages go over.
import type { Grid, SpreadSet, V3 } from './nc-flip';
import { lerp, smooth } from './nc-flip';

export const EDGE = 999;
export const texLeft = (i: number) => 2 * i;
export const texRight = (i: number) => 2 * i + 1;

export type BookOpts = { thick: number; dip: number; bend: number; nu: number; nv: number };
export type Shadow = { pts: V3[]; h: number };
export type BookGeo = { grids: Grid[]; shadows: Shadow[]; footprint: V3[][]; hMean: number };

function leafPoints(s: number, bend: number, hy: number, dip: number, W: number, H: number, nu: number, nv: number): V3[][] {
  const P: V3[][] = [];
  const b = bend * Math.sin(Math.PI * s);
  for (let j = 0; j <= nv; j++) {
    const v = j / nv, z = -H / 2 + v * H;
    let x = 0, y = hy;
    const row: V3[] = [[x, y, z]];
    for (let i = 1; i <= nu; i++) {
      const u = (i - 0.5) / nu;
      const al = Math.atan(((dip / 1.6) * Math.exp((-u * W) / 1.6)));
      const a = lerp(al, Math.PI - al, s) - b * (1 + 0.5 * (v - 0.5)) * Math.pow(u, 1.3);
      x += (Math.cos(a) * W) / nu; y += (Math.sin(a) * W) / nu;
      row.push([x, y, z]);
    }
    P.push(row);
  }
  return P;
}

const quad = (o: V3, du: V3, dv: V3, n = 2): V3[][] => {
  const P: V3[][] = [];
  for (let j = 0; j <= n; j++) {
    const row: V3[] = [];
    for (let i = 0; i <= n; i++) row.push([o[0] + (du[0] * i) / n + (dv[0] * j) / n, o[1] + (du[1] * i) / n + (dv[1] * j) / n, o[2] + (du[2] * i) / n + (dv[2] * j) / n]);
    P.push(row);
  }
  return P;
};

export function buildBook(set: SpreadSet, turns: number[], o: BookOpts): BookGeo {
  const W = set.pageW, H = set.pageH, n = turns.length;
  const f = (i: number) => set.pages[i].idx / Math.max(1, set.total - 1);
  let fe = f(0);
  for (let k = 0; k < n; k++) fe += turns[k] * (f(k + 1) - f(k));
  const base = 0.12;
  const hL = base + o.thick * fe, hR = base + o.thick * (1 - fe);
  const dip = o.dip * smooth(turns[0] * 1.6);
  const R = turns.filter((s) => s > 0).length, L = turns.filter((s) => s >= 1).length;
  const id = (u: number, v: number): [number, number] => [u, v];
  const mirror = (u: number, v: number): [number, number] => [1 - u, v];
  const gutter = (u: number) => 1 - 0.2 * Math.exp((-u * W) / 1.1) * (dip / Math.max(1e-6, o.dip));
  const grids: Grid[] = [];
  const shadows: Shadow[] = [];

  // the resting right page (the cover while closed) and, once a leaf has landed, the left page
  const right = leafPoints(0, 0, hR - dip, dip, W, H, o.nu, o.nv);
  grids.push({ P: right, texF: id, texB: id, idF: texRight(Math.min(R, n)), idB: texRight(Math.min(R, n)), stat: 1, ao: gutter });
  let left: V3[][] | null = null;
  if (L >= 1) {
    left = leafPoints(1, 0, hL - dip, dip, W, H, o.nu, o.nv);
    grids.push({ P: left, texF: mirror, texB: mirror, idF: texLeft(L), idB: texLeft(L), stat: 1, ao: gutter });
  }
  // leaves in the air
  for (let k = 0; k < n; k++) {
    const s = turns[k];
    if (s <= 0 || s >= 1) continue;
    const rank = s < 0.5 ? n - k : k;
    const hy = lerp(hR, hL, s) - dip + 0.03 * (1 + 0.4 * rank);
    const P = leafPoints(s, o.bend, hy, dip, W, H, o.nu, o.nv);
    grids.push({ P, texF: id, texB: mirror, idF: texRight(k), idB: texLeft(k + 1), stat: 0, ao: (u) => 1 - 0.12 * Math.exp((-u * W) / 1.1) });
    const nu = o.nu, nv = o.nv;
    const pts: V3[] = [];
    for (let i = 0; i <= nu; i++) pts.push(P[0][i]);
    for (let j = 1; j <= nv; j++) pts.push(P[j][nu]);
    for (let i = nu - 1; i >= 0; i--) pts.push(P[nv][i]);
    for (let j = nv - 1; j > 0; j--) pts.push(P[j][0]);
    let hs = 0; for (const p of pts) hs += p[1];
    shadows.push({ pts, h: hs / pts.length });
  }
  // the block's cut edges: fore-edge, head and foot of each stack
  const edgeTex = (u: number, v: number): [number, number] => [u, v];
  const block = (x0: number, x1: number, h: number) => {
    if (h <= 0.01) return;
    const xf = Math.abs(x0) > Math.abs(x1) ? x0 : x1; // the fore-edge is the side away from the spine
    grids.push({ P: quad([xf, h, -H / 2], [0, 0, H], [0, -h, 0]), texF: edgeTex, texB: edgeTex, idF: EDGE, idB: EDGE, stat: 1 });
    grids.push({ P: quad([x0, h, H / 2], [x1 - x0, 0, 0], [0, -h, 0]), texF: edgeTex, texB: edgeTex, idF: EDGE, idB: EDGE, stat: 1 });
    grids.push({ P: quad([x0, h, -H / 2], [x1 - x0, 0, 0], [0, -h, 0]), texF: edgeTex, texB: edgeTex, idF: EDGE, idB: EDGE, stat: 1 });
  };
  const xr = right[0][o.nu][0];
  block(0, xr, hR - 0.02);
  if (left) block(left[0][o.nu][0], 0, hL - 0.02);
  // the block's top outline (cast onto the ground by the light): right stack, plus left once it exists
  const footprint: V3[][] = [[[0, hR, -H / 2], [xr, hR, -H / 2], [xr, hR, H / 2], [0, hR, H / 2]]];
  if (left) { const xl = left[0][o.nu][0]; footprint.push([[xl, hL, -H / 2], [0, hL, -H / 2], [0, hL, H / 2], [xl, hL, H / 2]]); }
  return { grids, shadows, footprint, hMean: (hL + hR) / 2 };
}
