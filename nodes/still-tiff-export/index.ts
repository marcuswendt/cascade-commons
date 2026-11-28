// still-tiff-export: 8-bit sRGB TIFF (LZW, ICC profile embedded, set dpi; was `ppi`, renamed to the library convention), a preview jpg, and 100% detail crops. Plain TIFF export lives in image-export-tiff; this node stays for the preview and detail crops. `crops` is one "name,cx,cy" per line (fractions of the frame).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Still Export (TIFF, preview, detail crops)',
  description: 'Exports a still as an 8-bit sRGB TIFF plus a preview JPEG and 100% detail crops at chosen points. For a plain print TIFF use Image Export (TIFF). Kept for the still pipeline: it takes still handles and writes the preview and detail crops that cascade.image.ExportBatch and Image Export (TIFF) do not.',
  category: 'export',
  tags: ['tiff', 'preview', 'detail crops', 'proof', 'print', 'dpi'],
  icon: 'Download',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'any', description: 'Image to export: a still-pipeline image handle or a native image reference.' },
  },
  outputs: {
    info: { kind: 'data', type: 'object', description: 'What was written: file paths, sizes and the detail crop list.' },
    preview: { kind: 'data', type: 'image', description: 'Small preview of the exported image for the viewer.' },
  },
  props: {
    outDir: { type: 'string', default: '', label: 'Output folder', description: 'Folder the files are written to; created if missing.' },
    name: { type: 'string', default: 'print', label: 'File name stem', description: 'File name without extension; the TIFF, preview and crops are named from it.' },
    dpi: { type: 'int', default: 150, label: 'Resolution (dpi)', description: 'Resolution written into the TIFF in dots per inch; does not resample the pixels.' },
    writeTiff: { type: 'bool', default: true, label: 'Write the TIFF', description: 'Write the TIFF file; off writes only the preview and crops.' },
    previewPx: { type: 'int', default: 2400, label: 'Preview long side (px)', description: 'Long side of the preview JPEG in pixels.' },
    cropPx: { type: 'int', default: 1600, label: 'Detail crop size (px)', description: 'Width and height in pixels of each 100% detail crop.' },
    crops: { type: 'string', default: '', label: 'One "name,cx,cy" per line', description: 'Detail crops, one per line as name,cx,cy where cx and cy are the crop centre as fractions 0 to 1 of the frame.' },
    base: { type: 'string', default: '', label: 'Folder that relative paths resolve against', description: 'Folder that relative paths resolve against; empty uses the project folder.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image) return;
  const r = (await runStage('still_export', {
    out_dir: P.outDir,
    name: P.name,
    ppi: P.dpi,
    write_tiff: P.writeTiff,
    preview_px: P.previewPx,
    crop_px: P.cropPx,
    base: P.base,
    crops: String(P.crops).split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [n, x, y] = l.split(','); return [n.trim(), Number(x), Number(y)]; }),
    image: context.inputs.image,
  })) as any;
  context.outputs.info.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
}
