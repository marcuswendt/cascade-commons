// still-tiff-export: 8-bit sRGB TIFF (LZW, ICC profile embedded, set ppi), a preview jpg, and 100% detail crops. `crops` is one "name,cx,cy" per line (fractions of the frame).
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Still Export (TIFF, preview, detail crops)',
  icon: 'Download',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'any' },
  },
  outputs: {
    info: { kind: 'data', type: 'any' },
    preview: { kind: 'data', type: 'image' },
  },
  props: {
    outDir: { type: 'string', default: '', label: 'Output folder' },
    name: { type: 'string', default: 'print', label: 'File name stem' },
    ppi: { type: 'int', default: 150, label: 'Resolution (ppi)' },
    writeTiff: { type: 'bool', default: true, label: 'Write the TIFF' },
    previewPx: { type: 'int', default: 2400, label: 'Preview long side (px)' },
    cropPx: { type: 'int', default: 1600, label: 'Detail crop size (px)' },
    crops: { type: 'string', default: '', label: 'One "name,cx,cy" per line' },
    base: { type: 'string', default: '', label: 'Folder that relative paths resolve against' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image) return;
  const r = (await runStage('still_export', {
    out_dir: P.outDir,
    name: P.name,
    ppi: P.ppi,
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
