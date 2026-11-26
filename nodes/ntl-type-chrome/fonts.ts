// Headless font parity for ntl-type-chrome. The browser canvas (Studio, the WebGL2 harness) matches the
// layout's weight 900 against the Mac's own faces: SF Pro Rounded Black, Helvetica Neue Bold, Snell
// Roundhand Black. The headless canvas (@napi-rs/canvas) ignores weight for the system collections and
// never sees /Library/Fonts, so it drew Arial Rounded, Helvetica Neue Regular and Snell Regular.
// Here those exact faces are read from the machine (never copied into the project), a single face is cut
// out of each .ttc, and each is registered under its own family name, so engine.js's font strings stay
// word for word. Where the files can't be read (a browser, another OS) nothing is registered and the
// canvas matches natively, as before.
import { registerFont } from 'cascade/image';
// node:fs is loaded only under Node, by a computed specifier, so the exported browser editor bundles
// without it (in a browser the canvas already matches the system faces natively).
const isNode = typeof process !== 'undefined' && !!(process as { versions?: { node?: string } }).versions?.node;

const FACES: { family: string; path: string; face?: string }[] = [
  { family: 'SF Pro Rounded', path: '/Library/Fonts/SF-Pro-Rounded-Black.otf' },
  { family: 'Helvetica Neue', path: '/System/Library/Fonts/HelveticaNeue.ttc', face: 'Helvetica Neue Bold' },
  { family: 'Snell Roundhand', path: '/System/Library/Fonts/Supplemental/SnellRoundhand.ttc', face: 'Snell Roundhand Black' },
];

const u32 = (b: DataView, o: number) => b.getUint32(o);
const u16 = (b: DataView, o: number) => b.getUint16(o);

/** The full name (name ID 4) of the sfnt whose table directory starts at `dir`. */
function fullName(bytes: Uint8Array, dir: number): string {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = u16(v, dir + 4);
  for (let i = 0; i < n; i++) {
    const rec = dir + 12 + i * 16;
    if (String.fromCharCode(...bytes.subarray(rec, rec + 4)) !== 'name') continue;
    const t = u32(v, rec + 8), count = u16(v, t + 2), strings = t + u16(v, t + 4);
    for (let k = 0; k < count; k++) {
      const r = t + 6 + k * 12;
      const platform = u16(v, r), nameId = u16(v, r + 6), len = u16(v, r + 8), off = strings + u16(v, r + 10);
      if (nameId !== 4) continue;
      if (platform === 3 || platform === 0) {
        let s = ''; for (let j = 0; j < len; j += 2) s += String.fromCharCode(u16(v, off + j));
        return s;
      }
      if (platform === 1) return String.fromCharCode(...bytes.subarray(off, off + len));
    }
  }
  return '';
}

/** One face of a TrueType collection, rebuilt as a standalone sfnt (tables copied, offsets rewritten). */
export function ttcFace(bytes: Uint8Array, name: string): Uint8Array | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'ttcf') return null;
  const fonts = u32(v, 8);
  for (let f = 0; f < fonts; f++) {
    const dir = u32(v, 12 + f * 4);
    if (fullName(bytes, dir) !== name) continue;
    const n = u16(v, dir + 4);
    let size = 12 + 16 * n;
    for (let i = 0; i < n; i++) size += (u32(v, dir + 12 + i * 16 + 12) + 3) & ~3;
    const out = new Uint8Array(size), o = new DataView(out.buffer);
    out.set(bytes.subarray(dir, dir + 12));
    let at = 12 + 16 * n;
    for (let i = 0; i < n; i++) {
      const rec = dir + 12 + i * 16, off = u32(v, rec + 8), len = u32(v, rec + 12);
      out.set(bytes.subarray(rec, rec + 8), 12 + i * 16);
      o.setUint32(12 + i * 16 + 8, at); o.setUint32(12 + i * 16 + 12, len);
      out.set(bytes.subarray(off, off + len), at);
      at += (len + 3) & ~3;
    }
    return out;
  }
  return null;
}

let done: Promise<void> | null = null;

/** Register the Mac faces the browser would pick, once per process; silent where they can't be read. */
export function headlessFonts(): Promise<void> {
  if (!done) done = (async () => {
    if (!isNode) return;
    const spec = ['node', 'fs'].join(':');
    const { existsSync, readFileSync } = await import(/* @vite-ignore */ spec) as typeof import('node:fs');
    for (const F of FACES) {
      try {
        if (!existsSync(F.path)) continue;
        const bytes = new Uint8Array(readFileSync(F.path));
        const face = F.face ? ttcFace(bytes, F.face) : bytes;
        if (face) await registerFont(F.family, face);
      } catch { /* not readable here: the canvas matches natively */ }
    }
  })();
  return done;
}
