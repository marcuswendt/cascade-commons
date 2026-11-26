// ntl-tunnel-v2 — shared pieces for v2 of the Mare Street neon tunnel (P371, 16 Nov 2026): the
// score (ride clock plus build and flood), sign looks (glow variants, solid fills, lightbox blocks),
// the layered placement, and drawing helpers (panels in perspective, near-plane clipped polygons).
// Builds on lib/ntl-tunnel (v1), which stays as it is. Host-free.
import { project, sstep, type Cam, type PlacedSign, type Ride, type RouteSign } from './ntl-tunnel';

/** A route sign with its looks: glow variants (recoloured inside the grade), flat-fill letters, lightbox block. */
export type Looks = { glow: string[]; fill: string | null; block: string | null; colour: string };
export type LookSign = RouteSign & { looks: Looks };

export type Style = 'glow' | 'fill' | 'block';
export type Layer = 'wall' | 'near' | 'overhead' | 'ghost';

export type PlacedV2 = PlacedSign & {
  layer: Layer;
  style: Style;
  /** texture used (project-relative) */
  tex: string;
  /** glow texture for the light trail */
  trail: string;
  flip: boolean;
  /** forward drift of the panel itself (m/s); ghosts float ahead of the camera */
  drift: number;
  /** extra alpha (ghosts are semi-transparent) */
  alpha: number;
};

/** A small street detail (blade sign, pharmacy cross, traffic light…), keyed to light on black. */
export type Detail = { slug: string; kind: 'cross' | 'traffic' | 'lamp' | 'plate' | 'other'; tex: string; aspect: number };

/** A huge cropped-letter event (screen space). */
export type Hit = { t0: number; dur: number; seed: number };

/** The ride clock plus the score. Same fields as v1's Ride, so v1 layers (the arch gate) read it too. */
export type Score = Ride & {
  W: number; H: number;
  /** 0..1 over the build */
  build: number;
  /** full-frame flood this frame, 0..1, and its colour step */
  flood: number; floodStep: number; floodInvert: boolean;
  /** master level for the sign layer (intro fade, outro drop to dark) */
  signGain: number;
  /** master level for the street furniture */
  streetGain: number;
  hits: Hit[];
  phase: 'ride' | 'build' | 'flood' | 'outro';
};

/** The effective world z of a sign at time t (ghosts drift). */
export const signZ = (s: PlacedV2, t: number) => s.z + s.drift * t;

/**
 * A sign panel drawn in perspective as thin vertical strips (v1's method), with mirroring and a
 * single-quad path for panels facing the camera. Caller sets the composite op.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function drawPanelV2(g: any, cam: Cam, s: PlacedV2, z: number, tex: any, v: number, failV: number) {
  const a = (s.yaw * Math.PI) / 180;
  const dx = Math.sin(a), dz = s.side === 'left' ? Math.cos(a) : -Math.cos(a);
  const h = s.w / s.aspect;
  const at = (u: number) => {
    const x = s.x + (u - 0.5) * s.w * dx, zz = z + (u - 0.5) * s.w * dz;
    const top = project(cam, x, s.y + h / 2, zz), bot = project(cam, x, s.y - h / 2, zz);
    return top && bot ? { x: top[0], top: top[1], bot: bot[1] } : null;
  };
  const TW = tex.width, TH = tex.height;
  const facing = Math.abs(dz) < 0.02;
  const e0 = at(0), e1 = at(1);
  if (facing && e0 && e1) {
    // flat to the camera: one quad (mirrored by flipping the source rect via a negative scale)
    const x0 = Math.min(e0.x, e1.x), x1 = Math.max(e0.x, e1.x);
    if (x1 < 0 || x0 > cam.W || e0.bot < 0 || e0.top > cam.H) return;
    let alpha = v;
    while (alpha > 0.002) {
      g.globalAlpha = Math.min(1, alpha);
      if (s.flip) {
        g.save(); g.translate(x1, 0); g.scale(-1, 1);
        g.drawImage(tex, 0, 0, TW, TH, 0, e0.top, x1 - x0, e0.bot - e0.top);
        g.restore();
      } else g.drawImage(tex, 0, 0, TW, TH, x0, e0.top, x1 - x0, e0.bot - e0.top);
      alpha -= 1;
    }
    g.globalAlpha = 1;
    return;
  }
  const span = e0 && e1 ? Math.abs(e1.x - e0.x) : cam.W;
  const count = Math.min(240, Math.max(6, Math.ceil(span / 2.5)));
  const us: number[] = [];
  for (let i = 0; i <= count; i++) us.push(i / count);
  if (s.fail) us.push(s.fail[0], s.fail[1]);
  us.sort((p, q) => p - q);
  let prev = at(us[0]);
  for (let i = 1; i < us.length; i++) {
    const u0 = us[i - 1], u1 = us[i];
    const cur = at(u1);
    if (u1 - u0 < 1e-5) { prev = cur; continue; }
    if (prev && cur) {
      const x0 = Math.min(prev.x, cur.x), x1 = Math.max(prev.x, cur.x);
      if (x1 > 0 && x0 < cam.W) {
        const top = (prev.top + cur.top) / 2, bot = (prev.bot + cur.bot) / 2;
        const mid = (u0 + u1) / 2;
        let alpha = v * (s.fail && mid > s.fail[0] && mid < s.fail[1] ? failV : 1);
        const su = s.flip ? 1 - u1 : u0;
        while (alpha > 0.002) {
          g.globalAlpha = Math.min(1, alpha);
          g.drawImage(tex, su * TW, 0, (u1 - u0) * TW, TH, x0, top, Math.max(0.05, x1 - x0), bot - top);
          alpha -= 1;
        }
      }
    }
    prev = cur;
  }
  g.globalAlpha = 1;
}

export type V3 = [number, number, number];

/** A world polygon clipped against the near plane and projected; null when nothing is left. */
export function projectPoly(cam: Cam, pts: V3[]): Array<[number, number]> | null {
  const near = cam.near + 0.02;
  const inside = (p: V3) => p[2] - cam.camZ >= near;
  const out: V3[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const ia = inside(a), ib = inside(b);
    if (ia) out.push(a);
    if (ia !== ib) {
      const za = a[2] - cam.camZ, zb = b[2] - cam.camZ;
      const k = (near - za) / (zb - za);
      out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, cam.camZ + near]);
    }
  }
  if (out.length < 2) return null;
  return out.map((p) => { const q = project(cam, p[0], p[1], p[2])!; return [q[0], q[1]]; });
}

/** Fill a world polygon (near-clipped). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function fillPoly(g: any, cam: Cam, pts: V3[], style: string) {
  const q = projectPoly(cam, pts);
  if (!q || q.length < 3) return;
  g.fillStyle = style;
  g.beginPath();
  g.moveTo(q[0][0], q[0][1]);
  for (let i = 1; i < q.length; i++) g.lineTo(q[i][0], q[i][1]);
  g.closePath();
  g.fill();
}

/** Stroke a world polyline as light, segment by segment clipped at the near plane; width in metres. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function strokeLine(g: any, cam: Cam, pts: V3[], style: string, widthM: number, minPx = 0.8) {
  g.strokeStyle = style;
  const near = cam.near + 0.02;
  for (let i = 1; i < pts.length; i++) {
    let a = pts[i - 1], b = pts[i];
    const za = a[2] - cam.camZ, zb = b[2] - cam.camZ;
    if (za < near && zb < near) continue;
    if (za < near || zb < near) {
      const k = (near - za) / (zb - za);
      const c: V3 = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, cam.camZ + near];
      if (za < near) a = c; else b = c;
    }
    const pa = project(cam, a[0], a[1], a[2]), pb = project(cam, b[0], b[1], b[2]);
    if (!pa || !pb) continue;
    const mz = Math.max(near, (a[2] + b[2]) / 2 - cam.camZ);
    g.lineWidth = Math.min(cam.W * 0.05, Math.max(minPx, (cam.f / mz) * widthM));
    g.beginPath();
    g.moveTo(pa[0], pa[1]);
    g.lineTo(pb[0], pb[1]);
    g.stroke();
  }
}

export const rgba = (c: [number, number, number], a: number) =>
  `rgba(${Math.round(Math.min(1, Math.max(0, c[0])) * 255)},${Math.round(Math.min(1, Math.max(0, c[1])) * 255)},${Math.round(Math.min(1, Math.max(0, c[2])) * 255)},${Math.max(0, Math.min(1, a))})`;

export const parse3 = (s: string): V3 => {
  const v = String(s).split(',').map((x) => Number(x.trim()));
  return [v[0] || 0, v[1] || 0, v[2] || 0];
};

export const parseList = (s: string) => String(s).split(',').map((x) => x.trim()).filter(Boolean);
export const parseNums = (s: string) => parseList(s).map(Number).filter((n) => Number.isFinite(n));

export { sstep };
