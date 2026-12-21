// sky-scale: a colour system from sky physics, IBM-style families x grades, where every swatch is sunlight either
// scattered (cold: looking away from the sun) or transmitted (hot: looking towards it). Each family is a sky phenomenon
// with one physical parameter that runs along its grades (air mass for transmitted light, column depth or illuminant
// path for scattered light), so the hue drifts along a ramp the way a real sky does. Spectra: a blackbody sun, Rayleigh
// (lambda^-4), Mie haze and ozone Chappuis absorption in a simplified plane-parallel column, 31 wavelengths 400-700 nm,
// CIE XYZ by the Wyman-Sloan-Shirley fit (as sky-light), white-balanced to a blackbody, then OKLab.
// Physics sets hue and the chroma direction; lightness comes from the grade:
//   locked:  the same grade has the same OKLab lightness in every family (IBM's rule: a grade gap guarantees contrast);
//   natural: each family keeps its own physical brightness (one exposure for the whole sky), grades spread round it.
// The filter (Cahan's "film-maker's filters") is the one artistic control: chroma gain at the same lightness, clipped
// to the sRGB gamut. An anchor family can be rotated so one grade lands exactly on a brand colour (FIELD Blue).
// Outputs a labelled sheet and the tokens ({ families: [{ id, grades: { 10: hex, ... }, physics }] }). Pure CPU.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { surface, writeImage } from 'cascade/image';

export const definition = {
  apiVersion: 1,
  label: 'Sky Scale',
  description: 'A families x grades colour system (IBM-style 10-100) computed from sky physics: nine sky phenomena plus airglow green, each sunlight scattered (cold) or transmitted (hot), with the grade as a physical parameter (air mass, column depth), and two neutral greys (cloud, haze). Locked lightness per grade (contrast rule) or natural brightness per family. Optional anchor pins one grade to a brand colour. Outputs a labelled sheet and the tokens.',
  category: 'generate',
  tags: ['palette', 'colour system', 'tokens', 'sky', 'physics', 'rayleigh', 'mie', 'ozone', 'blackbody', 'grades', 'field-pulse'],
  icon: 'Palette',
  runsOn: 'portable',
  capabilities: ['assets'],
  inputs: {},
  outputs: {
    image: { kind: 'data', type: 'image', description: 'The sheet: one row per family, grades 10 (light) to 100 (dark) left to right.' },
    tokens: { kind: 'data', type: 'object', description: '{ mode, families: [{ id, label, side, pair, grades: { "10": hex, ... } (neutrals add 85, 95, 105), physics }] }' },
  },
  props: {
    mode: { type: 'string', control: 'select', options: ['locked', 'natural'], default: 'locked', label: 'Lightness', description: 'locked: one lightness per grade across all families. natural: each family keeps its physical brightness.' },
    filter: { type: 'float', default: 3, label: 'Filter (chroma gain)', description: 'Chroma gain on the physical colour at the same lightness, clipped to sRGB. 1 = as computed (pale, real); 3 = Cahan-bold.' },
    whiteBalance: { type: 'float', default: 6000, label: 'White balance (K)', description: 'A blackbody at this temperature reads white. Above the sun (5778) errs warm, per the theory.' },
    anchorFamily: { type: 'string', default: 'zenith', label: 'Anchor family', description: 'Family rotated so one grade hits the anchor colour exactly (blank = none).' },
    anchorGrade: { type: 'int', default: 70, label: 'Anchor grade', description: 'The grade pinned to the anchor colour.' },
    anchorHex: { type: 'string', default: '#0000ff', label: 'Anchor colour', description: 'FIELD Blue (field.io --accent-color).' },
    title: { type: 'string', default: '', label: 'Title', description: 'Sheet title (blank = from the mode).' },
    cell: { type: 'int', default: 84, label: 'Cell (px)', description: 'Swatch width; height is 0.75 of it.' },
  },
} as const satisfies NodeDefinition;

type V3 = [number, number, number];
/** The spectral tables, colour maths and the nine families, built per cook (node modules hold no state). */
function model() {
const WL = Array.from({ length: 31 }, (_, i) => 400 + i * 10);
const gauss = (x: number, mu: number, s1: number, s2: number) => { const t = (x - mu) / (x < mu ? s1 : s2); return Math.exp(-0.5 * t * t); };
const XB = WL.map((l) => 1.056 * gauss(l, 599.8, 37.9, 31.0) + 0.362 * gauss(l, 442.0, 16.0, 26.7) - 0.065 * gauss(l, 501.1, 20.4, 26.2));
const YB = WL.map((l) => 0.821 * gauss(l, 568.8, 46.9, 40.5) + 0.286 * gauss(l, 530.9, 16.3, 31.1));
const ZB = WL.map((l) => 1.217 * gauss(l, 437.0, 11.8, 36.0) + 0.681 * gauss(l, 459.0, 26.0, 13.8));
// Vertical optical depths of one standard atmosphere (sky-light's coefficients times their scale heights).
const TR = WL.map((l) => 5.8e-6 * Math.pow(680 / l, 4) * 8000);           // Rayleigh: 0.37 at 400 nm, 0.05 at 680
const TM = WL.map((l) => 0.028 * Math.pow(550 / l, 1.3));                // Mie haze, Angstrom 1.3
// Ozone Chappuis band at its real column (0.036 at 600 nm); sky-light's 3.3x boost stands in for multiple scatter in
// twilight, which the families below model as explicit ozone paths instead.
const TO = WL.map((l) => (8.0e-6 * Math.exp(-0.5 * ((l - 600) / 55) ** 2) + 0.02e-6) * 15e3 / 3.3);
const MIE = WL.map((l) => Math.pow(550 / l, 0.3)); // large haze droplets: nearly grey scatter
const planck = (l: number, T: number) => { const m = l * 1e-9; return 1 / (m ** 5 * (Math.exp(1.4388e-2 / (m * T)) - 1)); };
const SUN = (() => { const e = WL.map((l) => planck(l, 5778)); const m = Math.max(...e); return e.map((x) => x / m); })();

function xyz(s: number[]): V3 { let X = 0, Y = 0, Z = 0; for (let i = 0; i < 31; i++) { X += s[i] * XB[i]; Y += s[i] * YB[i]; Z += s[i] * ZB[i]; } return [X, Y, Z]; }
const xyzToLin = ([X, Y, Z]: V3): V3 => [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.2040 * Y + 1.0570 * Z];
function linToOklab([r, g, b]: V3): V3 {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function oklabToLin([L, a, b]: V3): V3 {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
const enc = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
const dec = (x: number) => (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
const hexOf = (c: V3) => '#' + c.map((x) => Math.round(Math.min(1, Math.max(0, enc(x))) * 255).toString(16).padStart(2, '0')).join('');
const inGamut = (c: V3) => c.every((x) => x >= -1e-4 && x <= 1.0001);
/** Largest chroma at lightness L and hue h (radians) inside sRGB. */
function maxChroma(L: number, h: number) { let lo = 0, hi = 0.4; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (inGamut(oklabToLin([L, m * Math.cos(h), m * Math.sin(h)]))) lo = m; else hi = m; } return lo; }

// Light that has crossed m air masses (with haze and an ozone path mo), and light scattered once by a column of depth k.
const transmit = (m: number, haze: number, mo = m) => SUN.map((e, i) => e * Math.exp(-(TR[i] + haze * TM[i]) * m - TO[i] * mo));
const scatter = (light: number[], k: number, haze: number, mieShare = 1) => light.map((e, i) => e * (1 - Math.exp(-(TR[i] + mieShare * haze * TM[i]) * k)));

/** Nine colour families and two neutrals. p runs 0 (grade 10, light end) to 1 (grade 100, dark end). */
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
// Multiple scattering, which single scatter misses, is the blue skylight that lights the twilight arches; it is
// modelled as a share of the zenith sky added to the reddened light (Belt of Venus pink = red backscatter + blue).
const sky = (k = 0.4) => scatter(transmit(1.15, 0.6), k, 0.6, 0.6);
const mix = (a: number[], b: number[], w: number) => a.map((x, i) => x + w * b[i]);
const FAMILIES: Fam[] = [
  { id: 'zenith', label: 'Zenith', side: 'cold', pair: 'sun', filter: 1, physics: 'Rayleigh scatter, high sun; column 6 (towards the horizon) to 0.25 (stratosphere)',
    spec: (p) => scatter(transmit(1.15, 1), Math.pow(10, lerp(0.78, -0.6, p)), 0.6, 0.6) },
  { id: 'sun', label: 'Sun', side: 'hot', pair: 'zenith', filter: 1, physics: 'Transmitted sunlight, air mass 2 (pale) to 22 (dark): a dimmer sun is a lower, longer-path sun, so its darks go amber-brown, never olive',
    spec: (p) => transmit(lerp(2, 22, Math.pow(p, 1.3)), 1) },
  { id: 'horizon', label: 'Horizon', side: 'cold', pair: 'golden', filter: 1, physics: 'Blue scatter of a warmed sun (air mass 6 pale to 1.2 dark), haze 1.5, deep column towards the horizon: mint to teal',
    spec: (p) => scatter(transmit(lerp(6, 1.2, Math.sqrt(p)), 1.5), lerp(5, 1, p), 1.5, 0.5) },
  { id: 'golden', label: 'Golden', side: 'hot', pair: 'horizon', filter: 1, physics: 'Transmitted, air mass 12 to 24, haze 1.5',
    spec: (p) => transmit(lerp(12, 24, p), 1.5) },
  { id: 'ozone', label: 'Ozone', side: 'cold', pair: 'sunset', filter: 1, physics: 'Blue hour: sunlight through an ozone path 120 to 260, scattered at the zenith, a trace of red: indigo',
    spec: (p) => mix(scatter(transmit(lerp(4, 8, p), 0.3, lerp(120, 260, p)), 0.6, 0.3, 0.2), transmit(35, 1.2).map((x, i) => x * MIE[i]), 0.12) },
  { id: 'sunset', label: 'Sunset', side: 'hot', pair: 'ozone', filter: 1, physics: 'Transmitted, air mass 28 to 45, haze 2',
    spec: (p) => transmit(lerp(28, 45, p), 2) },
  { id: 'twilight', label: 'Twilight', side: 'cold', pair: 'venus', filter: 1, physics: 'Purple light: red-lit stratosphere (air mass 35) over the blue-hour zenith (ozone 60 to 120): violet',
    spec: (p) => mix(scatter(transmit(lerp(4, 8, p), 0.3, lerp(60, 120, p)), 0.6, 0.3, 0.2), transmit(35, 1.2).map((x, i) => x * MIE[i]), lerp(0.9, 0.6, p)) },
  { id: 'venus', label: 'Venus', side: 'hot', pair: 'twilight', filter: 1, physics: 'Belt of Venus: reddened sun (air mass 22 to 32) scattered back by haze, over blue skylight',
    spec: (p) => mix(transmit(lerp(22, 32, p), 1.2).map((x, i) => x * MIE[i]), sky(), lerp(1.1, 0.3, p)) },
  // Alpenglow: the last sun, below the horizon for the valley but not the peaks, its light crossing air mass 40-55 so
  // only red survives, lands on snow that is also lit by the blue-hour sky. Redder than Sunset, less blue than Venus:
  // crimson (Ensemble's icon, r167, 21 Dec 2026).
  { id: 'alpenglow', label: 'Alpenglow', side: 'hot', pair: 'ozone', filter: 1.5, physics: 'Alpenglow: the last sun (air mass 40 to 55, haze 1.5) on snow, with a trace of blue-hour skylight: crimson',
    spec: (p) => mix(transmit(lerp(40, 55, p), 1.5), sky(), lerp(0.015, 0.005, p)) },
  { id: 'airglow', label: 'Airglow', side: 'emission', pair: '', filter: 1, physics: 'Oxygen emission at 557.7 nm (airglow, aurora): sodium 589 nm warms the pale end to spring green, the night sky cools the dark end to blue-green',
    spec: (p) => WL.map((l, i) => Math.exp(-0.5 * ((l - 557.7) / 8) ** 2) + lerp(0.18, 0, p) * Math.exp(-0.5 * ((l - 589) / 8) ** 2) + lerp(0, 0.5, p) * sky()[i] / 0.15) },
  // Neutrals, IBM-style three temperatures. Cloud droplets (~10 um) scatter every wavelength alike, which is why clouds
  // are grey; the temperature of a grey is only the light falling on it: the sun (warm), the open sky (cool), or both.
  { id: 'cloud', label: 'Cloud grey', side: 'neutral', note: 'true · droplets scatter all colours alike', pair: '', filter: 0, physics: 'Cloud droplets scatter every wavelength equally (flat Mie): a true grey, chroma 0. Grade = cloud depth',
    spec: (p) => transmit(lerp(1.2, 2, p), 1) },
  { id: 'haze', label: 'Haze grey', side: 'neutral', note: 'warm · Mie haze of a high sun', pair: '', filter: 0.12, physics: 'Mie scatter (nearly grey) of a high sun (air mass 1.5 to 4), haze 3, with a trace of skylight: warm-leaning greys',
    spec: (p) => mix(transmit(lerp(1.5, 4, p), 3).map((x, i) => x * MIE[i]), sky(), 0.3) },
];

const GRADES = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
const LOCKED = [0.97, 0.91, 0.83, 0.74, 0.65, 0.555, 0.452, 0.36, 0.27, 0.19]; // grade 70 = FIELD Blue's lightness
// Neutrals carry half-steps at the dark end (85, 95, 105): dark mode stacks base, sheet, hover, field and thumb within
// L 0.15-0.36, which three full grades cannot hold (Pulse screen test, 20 Dec 2026). Half-steps are neutral-only, so the
// locked rule (same grade, same lightness, every family) still holds for 10-100.
const NEUTRAL_GRADES = [10, 20, 30, 40, 50, 60, 70, 80, 85, 90, 95, 100, 105];
const HALF: Record<number, number> = { 85: 0.315, 95: 0.23, 105: 0.15 };
const lockedL = (g: number) => HALF[g] ?? LOCKED[GRADES.indexOf(g)];
  return { WL, xyz, xyzToLin, linToOklab, oklabToLin, dec, hexOf, maxChroma, transmit, planck, lerp, FAMILIES, GRADES, NEUTRAL_GRADES, lockedL };
}
type Fam = { id: string; label: string; side: 'cold' | 'hot' | 'neutral' | 'emission'; note?: string; pair: string; physics: string; filter: number; spec: (p: number) => number[] };

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const { WL, xyz, xyzToLin, linToOklab, oklabToLin, dec, hexOf, maxChroma, transmit, planck, lerp, FAMILIES, GRADES, NEUTRAL_GRADES, lockedL } = model();
  const wbX = xyz(WL.map((l) => planck(l, P.whiteBalance))), wbRgb = xyzToLin(wbX), wbY = wbX[1];
  const balance = (s: number[]): V3 => { const c = xyzToLin(xyz(s)); return [c[0] / (wbRgb[0] / wbY), c[1] / (wbRgb[1] / wbY), c[2] / (wbRgb[2] / wbY)]; };
  const sunY = xyz(transmit(1.15, 1))[1];
  const anchorLab = linToOklab(P.anchorHex.replace('#', '').match(/../g)!.map((h) => dec(parseInt(h, 16) / 255)) as V3);
  const anchorH = Math.atan2(anchorLab[2], anchorLab[1]);

  const tokens: { mode: string; whiteBalance: number; filter: number; families: unknown[] } = { mode: P.mode, whiteBalance: P.whiteBalance, filter: P.filter, families: [] };
  const rows: { fam: Fam; grades: number[]; hexes: string[]; labs: V3[] }[] = [];
  for (const fam of FAMILIES) {
    const grades = fam.side === 'neutral' ? NEUTRAL_GRADES : GRADES;
    const pOf = (g: number) => (g - 10) / 90;
    const phys = grades.map((g) => { const p = pOf(g), s = fam.spec(p), c = balance(s); return { lab: linToOklab(c.map((x) => Math.max(0, x)) as V3), Y: xyz(s)[1] }; });
    // Hue rotation so the anchor grade's physical hue lands on the anchor colour.
    let rot = 0;
    const ai = grades.indexOf(P.anchorGrade);
    if (fam.id === P.anchorFamily && ai >= 0) rot = anchorH - Math.atan2(phys[ai].lab[2], phys[ai].lab[1]);
    // Natural: the family's physical lightness under one exposure for the whole sky (the high sun's light = L 0.97).
    let Ls = grades.map(lockedL);
    if (P.mode === 'natural') {
      const Ymid = Math.max(1e-9, phys[4].Y / sunY), L0 = Math.min(0.9, Math.max(0.22, Math.cbrt(Ymid) * 0.97 * (fam.side === 'hot' ? 1 : 1.35)));
      const hi = Math.min(0.975, L0 + 0.28), lo = Math.max(0.16, L0 - 0.38);
      Ls = grades.map((g) => Math.max(0.12, lerp(hi, lo, pOf(g))));
    }
    const labs: V3[] = phys.map(({ lab }, gi) => {
      const h = Math.atan2(lab[2], lab[1]) + rot, C0 = Math.hypot(lab[1], lab[2]), L = Ls[gi];
      if (fam.id === P.anchorFamily && gi === ai && P.mode === 'locked') return anchorLab;
      const C = Math.min(maxChroma(L, h) * 0.97 * Math.min(1, fam.filter * 1.6), C0 * P.filter * fam.filter);
      return [L, C * Math.cos(h), C * Math.sin(h)];
    });
    const hexes = labs.map((l) => hexOf(oklabToLin(l)));
    rows.push({ fam, grades, hexes, labs });
    tokens.families.push({ id: fam.id, label: fam.label, side: fam.side, pair: fam.pair, physics: fam.physics, grades: Object.fromEntries(grades.map((g, i) => [String(g), hexes[i]])) });
  }

  // Sheet: label column, then ten swatches per row; header with grade numbers.
  const cw = Math.max(40, P.cell | 0), ch = Math.round(cw * 0.75), lw = 230, pad = 36, top = 104;
  const W = pad * 2 + lw + cw * (GRADES.length + 1), H = top + ch * rows.length + (rows.some((x) => x.fam.side === 'neutral') ? 56 : 0) + 70;
  const { canvas, context: g } = surface(W, H);
  g.fillStyle = '#f4f3f0'; g.fillRect(0, 0, W, H);
  const font = (w: number, s: number) => `${w} ${s}px Inter, "Helvetica Neue", Helvetica, Arial, sans-serif`;
  g.fillStyle = '#1b1a18'; g.font = font(500, 26);
  g.fillText(P.title || (P.mode === 'locked' ? 'Sky scale · locked lightness' : 'Sky scale · natural brightness'), pad, 48);
  g.fillStyle = '#6b6862'; g.font = font(400, 14);
  g.fillText(P.mode === 'locked' ? 'Same grade, same lightness in every family: 50 grades apart is a contrast pair. Physics sets hue and chroma.' : 'Each family keeps its physical brightness under one exposure: the sun is light, twilight is dark.', pad, 72);
  g.font = font(500, 12); g.fillStyle = '#6b6862';
  GRADES.forEach((gr, i) => g.fillText(String(gr), pad + lw + i * cw + 6, top - 8));
  rows.forEach(({ fam, grades, hexes, labs }, r) => {
    // Neutrals sit apart from the colour families, under their own heading (IBM keeps its greys off the main grid).
    const first = rows.findIndex((x) => x.fam.side === 'neutral'), y = top + r * ch + (first >= 0 && r >= first ? 56 : 0);
    if (r === first) { g.fillStyle = '#6b6862'; g.font = font(500, 13); g.fillText('Neutrals · Cloud grey is the grey; Haze is its warm variant · half-steps 85, 95, 105 hold dark mode', pad, y - 18); }
    g.fillStyle = '#1b1a18'; g.font = font(600, 15); g.fillText(fam.label, pad, y + 24);
    g.fillStyle = '#6b6862'; g.font = font(400, 11.5);
    g.fillText(fam.note ? fam.note : fam.side === 'neutral' ? 'neutral · Mie' : fam.side === 'emission' ? 'emission · O 557.7 nm' : `${fam.side} · pairs ${fam.pair}`, pad, y + 42);
    // Full grades sit on the grade columns; a neutral's dark end (80-105, six cells) shares the last three columns plus one.
    const cellX = (gi: number) => (gi < 7 ? gi * cw : 7 * cw + (gi - 7) * (cw * 4 / 6));
    const cellW = (gi: number) => (fam.side === 'neutral' && gi >= 7 ? cw * 4 / 6 : cw);
    hexes.forEach((hx, i) => {
      const x = pad + lw + (fam.side === 'neutral' ? cellX(i) : i * cw), w = cellW(i);
      g.fillStyle = hx; g.fillRect(x, y, w + 0.5, ch);
      g.fillStyle = labs[i][0] > 0.62 ? 'rgba(20,20,20,0.55)' : 'rgba(255,255,255,0.7)'; g.font = font(400, 10);
      if (fam.side === 'neutral' && i >= 7) { g.font = font(600, 10); g.fillText(String(grades[i]), x + 5, y + 16); g.font = font(400, 9); }
      g.fillText(hx, x + 5, y + ch - 8);
      if (fam.id === P.anchorFamily && grades[i] === P.anchorGrade && P.mode === 'locked') { g.font = font(600, 10); g.fillText('FIELD Blue', x + 6, y + 16); }
    });
  });
  g.fillStyle = '#6b6862'; g.font = font(400, 12);
  g.fillText(`Spectra: blackbody sun, Rayleigh, Mie, ozone, single scatter · white balance ${P.whiteBalance} K · filter ×${P.filter} · OKLab`, pad, H - 28);
  context.outputs.tokens.set(tokens as never);
  context.outputs.image.set((await writeImage(context, canvas, `${context.nodeId}.png`)) as never);
}
