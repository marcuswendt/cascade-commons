// pdf-page-render — GENERAL: one PDF page to a PNG (pdftoppm), cached by name.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'PDF Page Render',
  description: 'Renders one page of a PDF to a PNG with pdftoppm at a chosen dpi. The file is cached (an existing output is reused).',
  category: 'data',
  tags: ['pdf', 'page', 'raster', 'render'],
  icon: 'Film',
  runsOn: 'server',
  outputs: { image: { kind: 'data', type: 'image', description: 'The rendered page.' } },
  props: {
    pdf: { type: 'string', default: '', label: 'PDF path', description: 'Absolute or project-relative PDF.' },
    page: { type: 'int', default: 1, label: 'Page (1-based)', description: 'Page number.' },
    dpi: { type: 'int', default: 100, label: 'DPI', description: 'Render resolution.' },
    out: { type: 'string', default: '', label: 'Output png', description: 'Empty = renders/pdf-pages/<name>-pNN-<dpi>dpi.png.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  if (!context.props.pdf) return;
  const r = (await runStage('pdf_page_render', { ...context.props })) as { image: unknown };
  context.outputs.image.set(r.image as never);
}
