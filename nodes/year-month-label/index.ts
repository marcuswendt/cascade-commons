// year-month-label — which month the stream is in at this frame, and how present its label is: fades in after each
// month boundary and out before the next, so the margin is empty while the months change.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Year Month Label',
  description: 'The month name at a frame of the year stream (equal time per month) and an opacity that eases across month boundaries.',
  category: 'data',
  tags: ['month', 'label', 'caption', 'timeline', 'launch film'],
  icon: 'Calendar',
  runsOn: 'server',
  inputs: { pace: { kind: 'data', type: 'string', description: 'Pace json from Year Pace.' } },
  outputs: {
    text: { kind: 'data', type: 'string', description: 'Month and year, e.g. "August 2026".' },
    alpha: { kind: 'data', type: 'float', description: 'Opacity 0..1.' },
  },
  props: {
    frame: { type: 'int', default: 1, label: 'Frame', description: 'Frame number (1-based); drive with $F.' },
    fade: { type: 'float', default: 0.9, label: 'Fade (s)', description: 'Seconds to fade in after a boundary and out before the next.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const pace = context.inputs.pace as string | undefined;
  if (!pace) return;
  const r = (await runStage('year_month_label', { pace, frame: P.frame, fade: P.fade })) as { text: string; alpha: number };
  context.outputs.text.set(r.text);
  context.outputs.alpha.set(r.alpha);
}
