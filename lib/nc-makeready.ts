// nc-makeready data — the 8 pieces of New Conditions Vol 1, the dither matrix, OKLCH LUTs and the
// separation cache for nodes/nc-makeready (nodes may not hold module-level values).
import { oklch } from './plotter-kit';

export const MR_WORK = 'renders/nc-makeready/_work';
export const MR_SEP_VERSION = 5;

export type Art = 'rings' | 'scan' | 'rays' | 'bars' | 'waves';
export interface Piece { n: string; title: string[]; kind: string; line: string; gS: number; art: Art; scan?: string; artPlate: 'S' | 'K'; under: number }
export interface Seps { S: Float32Array; K: Float32Array }

// The 8 pieces in book order. gS = silver tint behind the title page; the artwork sits on the right
// page in one plate over a flat tint (`under`) of the other, as on the 5 Nov press sheet.
export const PIECES: Piece[] = [
  { n: '01', title: ['Human', 'First'], kind: 'Editorial', line: 'Why this volume starts with people, not tools.', gS: 1, art: 'rings', artPlate: 'S', under: 0.3 },
  { n: '02', title: ['Being', 'Human Now'], kind: 'Conversation', line: "On attention, care and what a machine can't hold.", gS: 0, art: 'scan', scan: 'plot-being-human-now-drawing.jpg', artPlate: 'K', under: 0.2 },
  { n: '03', title: ['Resonant', 'Spaces'], kind: 'Project', line: 'Rooms that listen: light, sound and the hotel as instrument.', gS: 0.4, art: 'scan', scan: 'plot-resonant-spaces-sound-waves.jpg', artPlate: 'S', under: 0.2 },
  { n: '04', title: ['Agency'], kind: 'Essay', line: 'Who decides, when the system can decide for you?', gS: 0, art: 'scan', scan: 'plot-agency-fingerprint.jpg', artPlate: 'K', under: 1 },
  { n: '05', title: ['Material', 'Library'], kind: 'Research', line: 'Surfaces catalogued by how they behave under light.', gS: 0.6, art: 'scan', scan: 'plot-material-library-pattern.jpg', artPlate: 'S', under: 0.1 },
  { n: '06', title: ['Being', 'There'], kind: 'Essay', line: "Presence as the one thing you can't stream.", gS: 0, art: 'rays', artPlate: 'K', under: 0 },
  { n: '07', title: ['Leave More', 'Gaps'], kind: 'Essay', line: 'On restraint, and the space that lets work breathe.', gS: 0.3, art: 'bars', artPlate: 'S', under: 0 },
  { n: '08', title: ['Cloud', 'Observatory'], kind: 'Essay', line: 'Weather as a slow screen we all share.', gS: 0, art: 'waves', artPlate: 'K', under: 0.5 },
];

export const sepCache = new Map<string, Seps>();

export const BAYER8 = [[0, 32, 8, 40, 2, 34, 10, 42], [48, 16, 56, 24, 50, 18, 58, 26], [12, 44, 4, 36, 14, 46, 6, 38], [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41], [51, 19, 59, 27, 49, 17, 57, 25], [15, 47, 7, 39, 13, 45, 5, 37], [63, 31, 55, 23, 61, 29, 53, 21]].flat().map((v) => (v + 0.5) / 64);

/** L (0..1) -> sRGB bytes for one OKLCH hue/chroma, 512 steps. */
function lut(C0: number, h: number) {
  const t = new Uint8Array(512 * 3);
  for (let i = 0; i < 512; i++) { const [r, g, b] = oklch(i / 511, C0, h); t[i * 3] = r * 255; t[i * 3 + 1] = g * 255; t[i * 3 + 2] = b * 255; }
  return t;
}
export const LUT = { paper: lut(0.008, 88), bg: lut(0.004, 80), silver: lut(0.009, 250), black: lut(0.006, 60), board: lut(0.012, 70) };
