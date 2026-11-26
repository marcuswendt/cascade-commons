// The Vikos capsule's ground, baked from the photograph's own pixels.
//
// This is globe_prep.py (Observatory film-sim/scripts) ported into TypeScript so it
// runs as a Cascade node and not as an ad-hoc script: the dark pixels of the photo
// below the sky are read as ridges at three guessed heights (far crest, mid ridge
// standing in the fog, low), and every ground cell picks up the height at which the
// ORIGINAL camera saw it. What comes out is a heightfield of the valley and two
// top-down albedo plates (natural and amplified), each sampled from the real photo
// ONCE per texel, never marched through depth.
import type { Raster } from './capsule-pixels';

export const SPAN = 2.4;
export const CAM = { x: 0, y: 0.8, z: 3.3, tanV: 0.625 };

export interface Bake {
  n: number; // height grid edge
  na: number; // albedo grid edge
  height: Float32Array; // n*n, rows are z
  land: Float32Array; // n*n ridge mask 0..1
  albedoA: Uint8Array; // na*na*4, natural
  albedoB: Uint8Array; // na*na*4, amplified
}

const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const ss = (x: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Box/area downscale of an RGBA raster to a float RGB buffer in 0..1 (sRGB encoded). */
export function downscale(src: Raster, w: number): { data: Float32Array; w: number; h: number } {
  const h = Math.round((w * src.height) / src.width);
  const out = new Float32Array(w * h * 3);
  const sx = src.width / w;
  const sy = src.height / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.min(src.height, Math.floor((y + 1) * sy)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.min(src.width, Math.floor((x + 1) * sx)));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * src.width + xx) * 4;
          r += src.data[i]; g += src.data[i + 1]; b += src.data[i + 2]; n++;
        }
      }
      const o = (y * w + x) * 3;
      out[o] = r / n / 255; out[o + 1] = g / n / 255; out[o + 2] = b / n / 255;
    }
  }
  return { data: out, w, h };
}

function blur(a: Float32Array, w: number, h: number, sigma: number): Float32Array {
  if (sigma <= 0.01) return a;
  const rad = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(rad * 2 + 1);
  let s = 0;
  for (let i = -rad; i <= rad; i++) { k[i + rad] = Math.exp(-(i * i) / (2 * sigma * sigma)); s += k[i + rad]; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  const tmp = new Float32Array(a.length);
  const out = new Float32Array(a.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let i = -rad; i <= rad; i++) v += k[i + rad] * a[y * w + Math.min(w - 1, Math.max(0, x + i))];
      tmp[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let i = -rad; i <= rad; i++) v += k[i + rad] * tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x];
      out[y * w + x] = v;
    }
  }
  return out;
}

function hash2(x: number, y: number, seed: number) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function fbm(n: number, sc: number, oct: number, seed: number): Float32Array {
  const out = new Float32Array(n * n);
  let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const f = sc * 2 ** o;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const u = (x / n) * f, v = (y / n) * f;
        const xi = Math.floor(u), yi = Math.floor(v);
        const fx = ss(u - xi, 0, 1), fy = ss(v - yi, 0, 1);
        const a = hash2(xi, yi, seed + o * 17), b = hash2(xi + 1, yi, seed + o * 17);
        const c = hash2(xi, yi + 1, seed + o * 17), d = hash2(xi + 1, yi + 1, seed + o * 17);
        out[y * n + x] += amp * ((a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy);
      }
    }
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}

function sample1(img: Float32Array, w: number, h: number, col: number, row: number) {
  const x = Math.min(1, Math.max(0, col)) * (w - 1), y = Math.min(1, Math.max(0, row)) * (h - 1);
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  return (img[y0 * w + x0] * (1 - fx) + img[y0 * w + x1] * fx) * (1 - fy) + (img[y1 * w + x0] * (1 - fx) + img[y1 * w + x1] * fx) * fy;
}

function sample3(img: Float32Array, w: number, h: number, col: number, row: number, out: number[]) {
  const x = Math.min(1, Math.max(0, col)) * (w - 1), y = Math.min(1, Math.max(0, row)) * (h - 1);
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  for (let c = 0; c < 3; c++) {
    out[c] = (img[(y0 * w + x0) * 3 + c] * (1 - fx) + img[(y0 * w + x1) * 3 + c] * fx) * (1 - fy)
      + (img[(y1 * w + x0) * 3 + c] * (1 - fx) + img[(y1 * w + x1) * 3 + c] * fx) * fy;
  }
}

// `tan` overrides the half-FOV tangents when the plate is a crop of the original photo (the 16:9 crop of the 4:3 frame keeps the width,
// so tanH stays 0.625 * 4/3 and tanV shrinks by 3/4 * 9/16 ... = tanH / aspect).
export function bakeVikos(photo: Raster, amplified: Raster, n = 384, na = 512, tan?: { h: number; v: number }): Bake {
  const P = downscale(photo, 1100);
  const A = downscale(amplified, 1100);
  const aspect = photo.width / photo.height;
  const tanH = tan ? tan.h : CAM.tanV * aspect;
  const tanV = tan ? tan.v : CAM.tanV;
  const lpRaw = new Float32Array(P.w * P.h);
  for (let i = 0; i < lpRaw.length; i++) lpRaw[i] = lum(P.data[i * 3], P.data[i * 3 + 1], P.data[i * 3 + 2]);
  const lp = blur(lpRaw, P.w, P.h, 1.5);

  const sc = n / 256; // the original sigmas were chosen on a 256 grid
  const g = new Float32Array(n);
  for (let i = 0; i < n; i++) g[i] = ((i + 0.5) / n) * SPAN - SPAN / 2;

  const landmask = (hg: number) => {
    const m = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      const z = g[j];
      for (let i = 0; i < n; i++) {
        const x = g[i];
        const dz = CAM.z - z;
        const c = 0.5 + (0.5 * (x - CAM.x)) / dz / tanH;
        const r = 0.5 + (0.5 * (CAM.y - hg)) / dz / tanV;
        if (!(c > 0 && c < 1 && r < 1)) continue;
        m[j * n + i] = r > 0.45 ? ss(0.52 - sample1(lp, P.w, P.h, c, r), -0.0, 0.18) : 0;
      }
    }
    return m;
  };
  const L1 = landmask(0.6), L2 = landmask(0.35), L3 = landmask(0.2);
  const landRaw = new Float32Array(n * n);
  const landH = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    landRaw[i] = Math.max(L1[i], L2[i], L3[i]);
    landH[i] = Math.max(L1[i] * 0.62, L2[i] * 0.34, L3[i] * 0.2);
  }
  const land = blur(landRaw, n, n, 1.4 * sc);
  const landHb = blur(landH, n, n, 6.0 * sc);
  const f1 = fbm(n, 3, 3, 1), f2 = fbm(n, 4, 4, 2), f3 = fbm(n, 5, 4, 3), f4 = fbm(n, 9, 3, 4), f5 = fbm(n, 14, 3, 5);

  const h = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    const Z = g[j];
    for (let i = 0; i < n; i++) {
      const X = g[i];
      const k = j * n + i;
      const Q = Math.max(Math.abs(X), Math.max(-Z, 0), Math.abs(Z) * 0.3);
      const rim = ss(Q, 0.7, 1.3) ** 2.0;
      const back = ss(-Z, 0.1, 1.2);
      const floor = 0.02 + 0.06 * f1[k];
      const va = Math.exp(-(((Z + 0.1 * Math.sin(X * 2.2) + 0.25) / 0.75) ** 2));
      let hh = floor + rim * (0.25 + 0.2 * f2[k]) * (1 - 0.55 * va);
      hh += back * 0.22 * f3[k] * (1 - 0.6 * va);
      const lh = landHb[k] * 1.5 * (0.25 + 0.75 * ss(-Z, -0.2, 0.9));
      hh = Math.max(hh, floor + lh * (0.7 + 0.3 * f4[k]));
      h[k] = hh;
    }
  }
  const hs = blur(h, n, n, 1.2 * sc);
  for (let i = 0; i < n * n; i++) {
    const rd = 1 - Math.abs(2 * f5[i] - 1);
    hs[i] = Math.min(0.95, Math.max(0.02, hs[i] + land[i] * 0.035 * rd));
  }

  // top-down albedo, projected from the original camera at the final height
  const ga = new Float32Array(na);
  for (let i = 0; i < na; i++) ga[i] = ((i + 0.5) / na) * SPAN - SPAN / 2;
  const landA = new Float32Array(na * na);
  const hA = new Float32Array(na * na);
  for (let j = 0; j < na; j++) {
    for (let i = 0; i < na; i++) {
      const u = (i / (na - 1)) * (n - 1), v = (j / (na - 1)) * (n - 1);
      hA[j * na + i] = sample1(hs, n, n, u / (n - 1), v / (n - 1));
      landA[j * na + i] = sample1(land, n, n, u / (n - 1), v / (n - 1));
    }
  }
  const bake = (src: { data: Float32Array; w: number; h: number }) => {
    const out = new Float32Array(na * na * 3);
    const tmp = [0, 0, 0];
    const ground = [0.30, 0.36, 0.38], ridge = [0.20, 0.26, 0.33];
    for (let j = 0; j < na; j++) {
      const z = ga[j];
      const dz = CAM.z - z;
      for (let i = 0; i < na; i++) {
        const x = ga[i];
        const k = j * na + i;
        const cA = 0.5 + (0.5 * (x - CAM.x)) / dz / tanH;
        const rA = 0.5 + (0.5 * (CAM.y - hA[k])) / dz / tanV;
        const rF = 0.5 + (0.5 * (CAM.y - 0.2)) / dz / tanV;
        let best = [0, 0, 0], bl = 9;
        for (let s = 0; s < 7; s++) {
          const t = s / 6;
          sample3(src.data, src.w, src.h, cA, rA + (rF - rA) * t, tmp);
          const l = lum(tmp[0], tmp[1], tmp[2]);
          if (l < bl) { bl = l; best = [tmp[0], tmp[1], tmp[2]]; }
        }
        const sky = ss(bl, 0.45, 0.7);
        const wl = Math.min(1, landA[k] * 1.6);
        for (let c = 0; c < 3; c++) {
          const al = best[c] * (1 - sky) + ridge[c] * sky;
          out[k * 3 + c] = Math.min(1, ground[c] * (1 - wl) + al * wl * 1.05);
        }
      }
    }
    const bytes = new Uint8Array(na * na * 4);
    const ch = [0, 1, 2].map((c) => {
      const p = new Float32Array(na * na);
      for (let i = 0; i < p.length; i++) p[i] = out[i * 3 + c];
      return blur(p, na, na, 1.0);
    });
    for (let i = 0; i < na * na; i++) {
      bytes[i * 4] = Math.round(ch[0][i] * 255);
      bytes[i * 4 + 1] = Math.round(ch[1][i] * 255);
      bytes[i * 4 + 2] = Math.round(ch[2][i] * 255);
      bytes[i * 4 + 3] = 255;
    }
    return bytes;
  };
  return { n, na, height: hs, land, albedoA: bake(P), albedoB: bake(A) };
}
