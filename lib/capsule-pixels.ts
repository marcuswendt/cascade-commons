// Raster in and out for the capsule bake, on commons' own canvas (plotter-kit), so a node can write plates to any project path
// (cascade/io writes are confined to .cascade-cache). Same Raster shape as cloud-volumes/lib/pixels.ts.
import { C, abs, loadImage, savePng } from './plotter-kit';

export interface Raster {
  /** RGBA, 8 bits a channel, row-major from the top left */
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export async function readRaster(ref: { path: string }): Promise<Raster> {
  const img = await loadImage(ref.path);
  const cv = C.createCanvas(img.width, img.height);
  const g = cv.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, img.width, img.height);
  return { data: d.data, width: img.width, height: img.height };
}

export function writeRaster(raster: Raster, path: string) {
  const cv = C.createCanvas(raster.width, raster.height);
  const g = cv.getContext('2d');
  const d = g.createImageData(raster.width, raster.height);
  d.data.set(raster.data);
  g.putImageData(d, 0, 0);
  return savePng(cv, abs(path));
}

export function blankRaster(width: number, height: number): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { data, width, height };
}
