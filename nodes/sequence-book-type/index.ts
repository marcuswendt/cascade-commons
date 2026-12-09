// sequence-book-type — the Human First p46/p47 caption on a frame: the time small at the image centre, three lines bottom left.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Sequence Book Type',
  description: 'Sets the book plate type from slots json (time, date, event, right = weather): the time small and centred on the image (tabular digits), and a three-line caption at bottom left, date in white Helvetica Now Display Medium, event . place and weather in silver Regular. Sentence case, no shadow, scrim or dimming. layout=perimeter puts the same subtle type in the four-edge perimeter positions (date top, GPS . place up the left, weather down the right, age . distance bottom) for comparison.',
  category: 'data',
  tags: ['caption', 'type', 'time', 'book', 'launch film'],
  icon: 'Type',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'image', description: 'Image to set type on.' },
    slots: { kind: 'data', type: 'string', description: 'Slots json (sequence-timelapse-plan).' },
  },
  outputs: { image: { kind: 'data', type: 'image', description: 'The image with the caption.' } },
  props: {
    layout: { type: 'string', default: 'book', label: 'Layout (book | perimeter)', description: 'book = caption bottom left; perimeter = the four edges.' },
    fontDir: { type: 'string', default: 'assets/void-opener', label: 'Font folder', description: 'Project-relative folder holding the fonts.' },
    fontRegular: { type: 'string', default: 'HelveticaNowDisplay.otf', label: 'Regular font', description: 'Time and silver lines.' },
    fontMedium: { type: 'string', default: 'HelveticaNowDisplayMedium.otf', label: 'Medium font', description: 'Date line.' },
    timeWeight: { type: 'string', default: 'regular', label: 'Time weight (regular | medium)', description: 'Weight of the time.' },
    timeSize: { type: 'float', default: 0.026, label: 'Time size (share of height)', description: 'Font size of the time as a share of frame height.' },
    captionSize: { type: 'float', default: 0.022, label: 'Caption size (share of height)', description: 'Font size of the caption lines.' },
    leading: { type: 'float', default: 1.2, label: 'Leading (x size)', description: 'Line pitch as a multiple of the caption size (book: 6/7.2 pt).' },
    tracking: { type: 'float', default: 0, label: 'Tracking (share of size)', description: 'Extra letter spacing.' },
    timeY: { type: 'float', default: 0.5, label: 'Time centre (share of height)', description: 'Where the time\'s cap height is centred.' },
    captionX: { type: 'float', default: 0.06, label: 'Caption left (share of width)', description: 'Left inset of the caption.' },
    captionBottom: { type: 'float', default: 0.92, label: 'Caption last baseline (share of height)', description: 'Baseline of the weather line.' },
    margin: { type: 'float', default: 0.05, label: 'Perimeter margin (share of height)', description: 'Perimeter layout only.' },
    white: { type: 'string', default: '0.96,0.97,0.98', label: 'Paper white (r,g,b or hex)', description: 'Time and date colour.' },
    silver: { type: 'string', default: '#a7abb0', label: 'Silver (hex)', description: 'Event and weather colour (on-screen PANTONE 877).' },
    frame: { type: 'int', default: 0, label: 'Frame number', description: 'Names the output file.' },
    prefix: { type: 'string', default: 'book', label: 'File prefix', description: 'Output name prefix.' },
    outDir: { type: 'string', default: '', label: 'Output folder (in the project)', description: 'Empty = renders/launch-film-sequence-book/_work.' },
    copyDir: { type: 'string', default: '', label: 'Copy folder (outside the project)', description: 'Also save each frame here (e.g. a delivery folder); Cascade outputs themselves must stay in the project.' },
    out: { type: 'string', default: '', label: 'Output png (overrides folder)', description: 'Explicit output file.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const image = context.inputs.image;
  const slots = context.inputs.slots as string | undefined;
  if (!image || !slots) return;
  const r = (await runStage('sequence_book_type', { ...context.props, image, slots })) as { image: unknown };
  context.outputs.image.set(r.image as never);
}
