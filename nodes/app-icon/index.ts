// app-icon — a picture in, a macOS app icon out: the squircle (macOS Big Sur+ icon shape) cut from
// the picture, optionally on a background colour, at every size an .icns holds (16 to 512 at 1x and
// 2x, so 16 to 1024 px), written as <out>/<name>.icns, <out>/<name>.iconset/icon_*.png (what
// `iconutil -c icns` expects) and <out>/<name>-1024.png. The .icns is assembled here from the PNGs
// (type codes icp4…ic14), so it needs no macOS tool and no Python.
// Built 25 Nov 2026 for Cairn's "Download Mac app" (one Dock icon per space). General: any picture.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { readImage, surface, writeImage } from 'cascade/image';
import { mkdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { ROOT } from '../../lib/plotter-kit';

export const definition = {
  apiVersion: 1,
  label: 'App Icon (macOS .icns)',
  description: 'Cuts a picture into a macOS app icon shape and writes the .icns, the .iconset PNGs and a 1024 px PNG.',
  category: 'export',
  tags: ['icns', 'iconset', 'squircle', 'dock', 'mac'],
  icon: 'AppWindow',
  runsOn: 'server',
  capabilities: ['assets'],
  inputs: { image: { kind: 'data', type: 'image', description: 'The picture to make the icon from.' } },
  outputs: {
    image: { kind: 'data', type: 'image', description: 'The 1024 px icon as a preview.' },
    info: { kind: 'data', type: 'object', description: 'Paths of the written .icns, .iconset and 1024 px PNG (null when not written), and the size table.' },
  },
  props: {
    name: { type: 'string', default: 'AppIcon', label: 'File name (no extension)', description: 'Base file name for the .icns, .iconset and -1024.png, without extension.' },
    out: { type: 'string', default: 'renders/app-icon', label: 'Output folder (project-relative, or absolute)', description: 'Folder the files are written to, project-relative or absolute.' },
    background: { type: 'string', default: '', label: 'Background colour (#rrggbb or #rrggbbaa; empty = the picture alone, transparent corners)', description: 'Colour behind the picture inside the shape, #rrggbb or #rrggbbaa; empty leaves it transparent.' },
    shape: { type: 'string', control: 'select', options: ['squircle', 'circle', 'square'], default: 'squircle', label: 'Shape', description: 'Outline of the icon body: Apple squircle, circle or square.' },
    inset: { type: 'float', default: 0.0977, label: 'Transparent margin round the body (Apple template: 100 of 1024 = 0.0977; 0 fills the canvas)', description: 'Transparent margin round the body as a fraction of the icon size (0.0977 = Apple template, 0 fills the canvas).' },
    fit: { type: 'string', control: 'select', options: ['cover', 'contain'], default: 'cover', label: 'Picture in the body (cover crops, contain letterboxes onto the background)', description: 'How the picture fills the body: cover crops, contain letterboxes onto the background.' },
    scale: { type: 'float', default: 1, label: 'Picture zoom (1 = fitted; above 1 crops in)', description: 'Picture zoom; 1 is fitted, above 1 crops in.' },
    focusX: { type: 'float', default: 0.5, label: 'Focus x (0–1, where a cover crop is centred)', description: 'Horizontal position of the crop, 0 (left) to 1 (right).' },
    focusY: { type: 'float', default: 0.5, label: 'Focus y (0–1)', description: 'Vertical position of the crop, 0 (top) to 1 (bottom).' },
    exponent: { type: 'float', default: 5, label: 'Squircle exponent (5 ≈ Apple; 2 is a circle)', description: 'Superellipse exponent of the squircle; 5 is close to Apple, 2 is a circle.' },
    write: { type: 'bool', default: true, label: 'Write the files', description: 'Write the files to the output folder; off only previews.' },
  },
} as const satisfies NodeDefinition;

// iconset name → pixel size, and the .icns type code for the same pixels.
function sizes(): Array<{ file: string; px: number; type: string }> { return [
  { file: 'icon_16x16.png', px: 16, type: 'icp4' },
  { file: 'icon_16x16@2x.png', px: 32, type: 'ic11' },
  { file: 'icon_32x32.png', px: 32, type: 'icp5' },
  { file: 'icon_32x32@2x.png', px: 64, type: 'ic12' },
  { file: 'icon_128x128.png', px: 128, type: 'ic07' },
  { file: 'icon_128x128@2x.png', px: 256, type: 'ic13' },
  { file: 'icon_256x256.png', px: 256, type: 'ic08' },
  { file: 'icon_256x256@2x.png', px: 512, type: 'ic14' },
  { file: 'icon_512x512.png', px: 512, type: 'ic09' },
  { file: 'icon_512x512@2x.png', px: 1024, type: 'ic10' },
]; }

function parseColour(s: string): [number, number, number, number] | null {
  const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, m[2] ? parseInt(m[2], 16) : 255];
}

/** Coverage (0–1) of the unit shape at a point; 4×4 supersampled by the caller. */
function inside(shape: string, n: number, x: number, y: number): boolean {
  if (shape === 'square') return true;
  const ax = Math.abs(x), ay = Math.abs(y);
  if (shape === 'circle') return ax * ax + ay * ay <= 1;
  return Math.pow(ax, n) + Math.pow(ay, n) <= 1;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + data.length);
  const v = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) out[i] = type.charCodeAt(i);
  v.setUint32(4, out.length);
  out.set(data, 8);
  return out;
}

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const src = context.inputs.image as { path: string } | undefined;
  if (!src) throw new Error('app-icon: wire a picture into image');
  const img = await readImage(context, src.path ?? (src as unknown as string));
  const bg = P.background ? parseColour(P.background) : null;
  if (P.background && !bg) throw new Error(`app-icon: background "${P.background}" is not #rrggbb or #rrggbbaa`);
  const outDir = isAbsolute(P.out) ? P.out : join(ROOT, P.out);
  const name = P.name.replace(/[^\w.-]+/g, '-') || 'AppIcon';

  const render = async (S: number) => {
    const body = Math.max(1, Math.round(S * (1 - 2 * P.inset)));
    const off = (S - body) / 2;
    // The picture, fitted into the body square.
    const iw = (img as { width: number }).width, ih = (img as { height: number }).height;
    const base = (P.fit === 'cover' ? Math.max(body / iw, body / ih) : Math.min(body / iw, body / ih)) * P.scale;
    const dw = iw * base, dh = ih * base;
    const dx = off + (body - dw) * P.focusX, dy = off + (body - dh) * P.focusY;
    const layer = surface(S, S);
    const g = layer.context as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.clearRect(0, 0, S, S);
    g.drawImage(img, dx, dy, dw, dh);
    const px = g.getImageData(0, 0, S, S);
    const d = px.data as Uint8ClampedArray;
    const half = body / 2, cx = off + half, cy = off + half;
    const ss = 4;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        // Shape coverage for this pixel.
        let hit = 0;
        for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) {
          if (inside(P.shape, P.exponent, (x + (i + 0.5) / ss - cx) / half, (y + (j + 0.5) / ss - cy) / half)) hit++;
        }
        const cov = hit / (ss * ss);
        const o = (y * S + x) * 4;
        if (cov === 0) { d[o] = d[o + 1] = d[o + 2] = d[o + 3] = 0; continue; }
        // Picture over the background (straight alpha), then the shape's coverage.
        let r = d[o], gg = d[o + 1], b = d[o + 2], a = d[o + 3] / 255;
        if (bg) {
          const ba = bg[3] / 255;
          const oa = a + ba * (1 - a);
          if (oa > 0) {
            r = (r * a + bg[0] * ba * (1 - a)) / oa;
            gg = (gg * a + bg[1] * ba * (1 - a)) / oa;
            b = (b * a + bg[2] * ba * (1 - a)) / oa;
          }
          a = oa;
        }
        d[o] = r; d[o + 1] = gg; d[o + 2] = b; d[o + 3] = Math.round(a * cov * 255);
      }
    }
    g.putImageData(px, 0, 0);
    return layer;
  };

  // Render each distinct size once. Small sizes are drawn from the picture, not shrunk from 1024,
  // so the edge stays crisp.
  const bytes = new Map<number, Uint8Array>();
  let preview: unknown;
  const SIZES = sizes();
  for (const px of [...new Set(SIZES.map((s) => s.px))]) {
    const layer = await render(px);
    const ref = await writeImage(context, layer.canvas, `${context.nodeId}-${px}.png`);
    if (px === 1024) preview = ref;
    const blob = await (layer.canvas as any).convertToBlob({ type: 'image/png' }); // eslint-disable-line @typescript-eslint/no-explicit-any
    bytes.set(px, new Uint8Array(await blob.arrayBuffer()));
  }

  const files: string[] = [];
  if (P.write) {
    const set = join(outDir, `${name}.iconset`);
    mkdirSync(set, { recursive: true });
    const parts: Uint8Array[] = [];
    for (const s of SIZES) {
      const b = bytes.get(s.px)!;
      writeFileSync(join(set, s.file), b);
      parts.push(chunk(s.type, b));
    }
    const body = Buffer.concat(parts);
    const head = new Uint8Array(8);
    for (let i = 0; i < 4; i++) head[i] = 'icns'.charCodeAt(i);
    new DataView(head.buffer).setUint32(4, 8 + body.length);
    const icns = join(outDir, `${name}.icns`);
    writeFileSync(icns, Buffer.concat([head, body]));
    const png = join(outDir, `${name}-1024.png`);
    writeFileSync(png, bytes.get(1024)!);
    files.push(icns, set, png);
  }
  context.outputs.image.set(preview as never);
  context.outputs.info.set({ icns: files[0] ?? null, iconset: files[1] ?? null, png1024: files[2] ?? null, sizes: SIZES.map((s) => ({ file: s.file, px: s.px, type: s.type })) });
}
