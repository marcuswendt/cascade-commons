// year-pace — the stream's pace from the month counts. Every month gets the same screen time and a stream length of
// k * count^(1 - exponent), so a busy month both crowds and rushes and a sparse month drifts. Inside a month the moments
// sit by when they happened (blended with even spacing), so busy days knot and quiet stretches open; a moment's width
// follows the room around it and its weight. The camera path through the month boundaries is a monotone cubic, so speed
// eases between months. The stream loops (November runs into December). One position and speed per frame.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Year Pace (month counts to stream path)',
  description: 'Lays the moments out along a looping stream (width per moment shrinks with its month count) and writes a smooth camera path, equal time per month, one sample per frame.',
  category: 'data',
  tags: ['pace', 'timeline', 'month', 'speed', 'camera path', 'pchip', 'observatory', 'launch film'],
  icon: 'Gauge',
  runsOn: 'server',
  inputs: { json: { kind: 'data', type: 'string', description: 'Moments json (graded or not), sorted by month.' } },
  outputs: {
    json: { kind: 'data', type: 'string', description: 'Path of the pace json: centres, widths, month bounds, x and speed per frame.' },
    report: { kind: 'data', type: 'object', description: 'Frames, stream length and mid-month speeds (frame widths per second).' },
  },
  props: {
    out: { type: 'string', default: 'renders/launch-scene2/pace.json', label: 'Output json', description: 'Project-relative json path.' },
    seconds: { type: 'float', default: 60, label: 'Duration (s)', description: 'Length of the year.' },
    fps: { type: 'float', default: 30, label: 'Frames per second', description: 'Frame rate.' },
    widthExponent: { type: 'float', default: 0.45, label: 'Width exponent', description: 'Moment width = k / count^exponent. 0 = every moment the same width (pace fully proportional), 1 = every month the same length (no pace).' },
    cluster: { type: 'float', default: 0.6, label: 'Cluster by time', description: 'Inside a month, share 0..1 of each moment\'s place taken from when it happened (rest: even spacing). Busy days knot, quiet stretches open.' },
    peakSpeed: { type: 'float', default: 0.4, label: 'Peak speed (frame widths / s)', description: 'Screen speed of the busiest month.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const json = context.inputs.json as string | undefined;
  if (!json) return;
  const r = (await runStage('year_pace', { json, out: P.out, seconds: P.seconds, fps: P.fps, widthExponent: P.widthExponent, peakSpeed: P.peakSpeed, cluster: P.cluster })) as { json: string };
  context.outputs.json.set(r.json);
  context.outputs.report.set(r);
}
