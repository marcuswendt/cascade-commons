// image-export-tiff: any image to an RGB TIFF for print. No alpha channel (transparent pixels are flattened over `background`), sRGB profile embedded, `dpi` set, 8 or 16 bit, deflate-compressed, written by strips so an A0 plate fits. Takes a native image or a still-pipeline image; 16 bit is only finer than 8 for float images (still-* nodes, Image Upscale Topaz, Image Film Grain), a PNG source is 8 bit. `out` is the file, absolute or relative to the project; an existing file is replaced.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Image Export (TIFF, RGB, sRGB, dpi)',
  description: 'Writes any image to an RGB sRGB TIFF for print, with the dpi set, flattened over a background colour.',
  category: 'export',
  tags: ['tiff', 'tif', 'print', 'dpi', 'save', 'srgb', 'write'],
  icon: 'Download',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'object', description: 'Image to write: a still-pipeline image handle or a native image reference.' },
  },
  outputs: {
    info: { kind: 'data', type: 'object', description: 'What was written: file path, pixel size, bits, dpi and byte count.' },
    preview: { kind: 'data', type: 'image', description: 'Small preview of the exported image for the viewer.' },
  },
  props: {
    out: { type: 'string', default: 'renders/export/print.tif', label: 'Output file (.tif)', description: 'Output file path, absolute or relative to the project; .tif is added if missing and an existing file is replaced.' },
    dpi: { type: 'int', default: 300, label: 'Resolution (dpi)', description: 'Resolution written into the TIFF in dots per inch; does not resample the pixels.' },
    bits: { type: 'int', default: 8, label: 'Bits per channel (8 or 16)', description: 'Bit depth per channel, 8 or 16; 16 is only finer than 8 for float images such as upscale or grain output.' },
    compression: {
      type: 'string', default: 'deflate', label: 'Compression', control: 'select',
      description: 'TIFF compression: deflate is lossless and smaller, none is largest.',
      options: [{ value: 'deflate', label: 'Deflate (lossless)' }, { value: 'none', label: 'None' }],
    },
    background: { type: 'string', default: 'ffffff', label: 'Flatten transparency over (hex)', description: 'Hex colour (without #) that transparent pixels are flattened over, since the TIFF has no alpha channel.' },
    base: { type: 'string', default: '', label: 'Folder that relative paths resolve against', description: 'Folder that a relative output path resolves against; empty uses the project folder.' },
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
