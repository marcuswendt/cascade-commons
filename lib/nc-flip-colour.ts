// nc-flip-colour — fast per-pixel sRGB8 <-> OKLab for the nc-flip nodes (millions of samples a frame).
// Same matrices as @field/cascade-kit/colour (Ottosson's OKLab); here with lookup tables for the sRGB
// transfer so a frame resolves in well under a second. Shading changes L only; averaging (supersample
// resolve) happens in OKLab, so every blend in the book render is an OKLab blend.

const S2L = new Float32Array(256);
for (let i = 0; i < 256; i++) { const c = i / 255; S2L[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
const LN = 4096;
const L2S = new Uint8Array(LN + 1);
for (let i = 0; i <= LN; i++) { const c = i / LN; const v = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055; L2S[i] = Math.max(0, Math.min(255, Math.round(v * 255))); }

/** sRGB bytes -> OKLab, written to out[o..o+2]. */
export function rgb8ToLab(r: number, g: number, b: number, out: Float32Array, o: number) {
  const lr = S2L[r], lg = S2L[g], lb = S2L[b];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  out[o] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[o + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[o + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

const enc = (v: number) => L2S[v <= 0 ? 0 : v >= 1 ? LN : (v * LN + 0.5) | 0];

/** OKLab -> sRGB bytes into d[o..o+2] (alpha untouched). Out-of-gamut channels clip; the book's
 * shaded paper and inks stay well inside sRGB. */
export function labToRgb8(L: number, a: number, b: number, d: Uint8ClampedArray, o: number) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
  d[o] = enc(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  d[o + 1] = enc(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  d[o + 2] = enc(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
}

/** OKLCH -> OKLab triple. */
export function lch(L: number, C: number, hDeg: number): [number, number, number] {
  const h = (hDeg * Math.PI) / 180;
  return [L, C * Math.cos(h), C * Math.sin(h)];
}
