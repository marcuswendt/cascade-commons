// image-export-tiff: any image to an RGB TIFF for print. No alpha channel (transparent pixels are flattened over `background`), sRGB profile embedded, `dpi` set, 8 or 16 bit, deflate-compressed, written by strips so an A0 plate fits. Takes a native image or a still-pipeline image; 16 bit is only finer than 8 for float images (still-* nodes, Image Upscale Topaz, Image Film Grain), a PNG source is 8 bit. `out` is the file, absolute or relative to the project; an existing file is replaced.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Image Export (TIFF, RGB, sRGB, dpi)',
  description: 'Writes any image to an RGB sRGB TIFF for print, with the dpi set, flattened over a background colour.',
  category: 'export',
  tags: ['tiff', 'print', 'dpi'],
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
    out: { type: 'string', default: 'renders/export/print.tif', label: 'Output file (.tif)' },
    dpi: { type: 'int', default: 300, label: 'Resolution (dpi)' },
    bits: { type: 'int', default: 8, label: 'Bits per channel (8 or 16)' },
    compression: {
      type: 'string', default: 'deflate', label: 'Compression', control: 'select',
      options: [{ value: 'deflate', label: 'Deflate (lossless)' }, { value: 'none', label: 'None' }],
    },
    background: { type: 'string', default: 'ffffff', label: 'Flatten transparency over (hex)' },
    base: { type: 'string', default: '', label: 'Folder that relative paths resolve against' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  if (!context.inputs.image) return;
  const r = (await runStage('image_export_tiff', {
    out: P.out,
    dpi: P.dpi,
    bits: P.bits,
    compression: P.compression,
    background: P.background,
    base: P.base,
    image: context.inputs.image,
  })) as any;
  context.outputs.info.set(r);
  if (r.preview) context.outputs.preview.set(r.preview);
}
