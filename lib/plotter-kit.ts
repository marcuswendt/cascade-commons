// plotter-kit — shared helpers for the plotter-social nodes (plotter-source, plotter, social-layout,
// foil, frames-to-video): project paths, @napi-rs/canvas, PNG refs, fonts, easing.
// The noise, OKLCH maths, paper and ink shader now come from @field/cascade-kit (the same
// expressions, pinned bit for bit by the kit's tests); the old copy is in _archive/lib/plotter-kit.ts.
// Lives outside nodes/ because a node may not import another node's folder.
import type { ImageRef } from 'cascade/contracts';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
// The host-free half (noise, colour, easing, refPath, Ctx) lives in ./plotter-pure so portable nodes
// can use it without pulling in node:fs or @napi-rs/canvas; re-exported here unchanged.
export * from './plotter-pure';
import type { Ctx } from './plotter-pure';
export { inkShade } from '@field/cascade-kit/pen';
export { paperSheet } from '@field/cascade-kit/paper';

// Nodes are bundled into <project>/.cascade-cache/nodes/<id>.mjs; the project root sits above that.
const here = fileURLToPath(import.meta.url);
export const ROOT = here.includes('/.cascade-cache/')
  ? here.slice(0, here.indexOf('/.cascade-cache/'))
  : join(dirname(here), '..');

// @napi-rs/canvas ships with Cascade (optional dependency), so resolve it from there.
const req = createRequire(join(ROOT, 'node_modules', 'cascade', 'package.json'));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const C: any = req('@napi-rs/canvas');

export const abs = (p: string) => (isAbsolute(p) ? p : join(ROOT, p));
export const rel = (p: string) => (p.startsWith(ROOT + '/') ? p.slice(ROOT.length + 1) : p);
export const WORK = 'renders/plotter-social/_work';
export const ASSETS = 'renders/plotter-social/_assets';

export function canvas(w: number, h: number) {
  const cv = C.createCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  return { cv, g: cv.getContext('2d') as Ctx };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function savePng(cv: any, path: string): ImageRef {
  const file = abs(path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, cv.toBuffer('image/png'));
  return { path: rel(file), size: [cv.width, cv.height], channels: 'rgba', depth: 'u8', space: 'srgb' } as unknown as ImageRef;
}

export async function loadImage(path: string) {
  return C.loadImage(readFileSync(abs(path)));
}
export const exists = (p: string) => !!p && existsSync(abs(p));

/** Fetch a font (or any asset) once into renders/plotter-social/_assets; null when offline. */
export async function asset(urls: string[], name: string): Promise<string | null> {
  const file = abs(join(ASSETS, name));
  if (existsSync(file) && readFileSync(file).length > 1000) return file;
  for (const url of urls) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'cascade-commons' } });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1000) continue;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, buf);
      return file;
    } catch {
      /* try the next source */
    }
  }
  return null;
}
