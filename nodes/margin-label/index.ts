// margin-label — a small, quiet line of text in a frame's margin (month, date, place), letter-spaced grotesk at a
// low opacity, faded by an alpha input so it can come and go. General: any image in, the same image out.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Margin Label',
  description: 'Sets a small letter-spaced line of text in an image margin at low opacity, with an alpha for fades.',
  category: 'type',
  tags: ['caption', 'label', 'margin', 'text', 'type', 'month'],
  icon: 'Type',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'image', description: 'Image to label.' },
    caption: { kind: 'data', type: 'string', description: 'Text; overrides the Text prop when connected.' },
    fade: { kind: 'data', type: 'float', description: 'Fade 0..1; overrides the Alpha prop when connected.' },
  },
  outputs: { image: { kind: 'data', type: 'image', description: 'The labelled image (png).' } },
  props: {
    text: { type: 'string', default: '', label: 'Text', description: 'Used when no text is connected.' },
    alpha: { type: 'float', default: 1, label: 'Alpha', description: 'Used when no alpha is connected.' },
    x: { type: 'float', default: 0.045, label: 'Left margin (share of width)', description: 'Left edge of the text.' },
    y: { type: 'float', default: 0.06, label: 'Bottom margin (share of height)', description: 'Baseline distance from the bottom.' },
    size: { type: 'float', default: 0.017, label: 'Size (share of height)', description: 'Font size as a share of the image height.' },
    tracking: { type: 'float', default: 0.12, label: 'Tracking (em)', description: 'Extra letter spacing.' },
    upper: { type: 'bool', default: true, label: 'Upper case', description: 'Set in capitals.' },
    opacity: { type: 'float', default: 0.6, label: 'Opacity', description: 'Opacity at full alpha.' },
    colour: { type: 'string', default: '0.95,0.95,0.93', label: 'Colour (sRGB 0..1)', description: 'Text colour "r,g,b".' },
    font: { type: 'string', default: 'assets/void-opener/HelveticaNowDisplayMedium.otf', label: 'Font file', description: 'Project-relative font path.' },
    out: { type: 'string', default: '', label: 'Output png', description: 'Empty = label.<rest of the input name> beside the input.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const image = context.inputs.image;
  if (!image) return;
  const text = (context.inputs.caption as string | undefined) ?? P.text;
  const alpha = (context.inputs.fade as number | undefined) ?? P.alpha;
  const r = (await runStage('margin_label', { ...P, image, text, alpha })) as { image: unknown };
  context.outputs.image.set(r.image as never);
}
