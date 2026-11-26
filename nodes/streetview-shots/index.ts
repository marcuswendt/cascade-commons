// streetview-shots — the image list for a run of panoramas: per panorama, each chosen side looking
// perpendicular to the road (left = bearing − 90, right = bearing + 90), per field of view. No network:
// it only counts what the disk cache already holds, so the plan (requests, cost) is known before any
// image is fetched.
import type { NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { imageKey, parseFovs, parseSize, round, shotsFor, sidesOf, STATIC_USD_PER_IMAGE, type Pano } from '../../lib/streetview-geo';
import { ROOT, streetviewCache } from '../../lib/streetview-google';

export const definition = {
  apiVersion: 1,
  label: 'Street View Shots',
  description: 'Lists the Street View images to take for a run of panoramas, looking left and/or right of the road at each field of view, and estimates the fetch cost. Makes no network calls.',
  category: 'project',
  tags: ['streetview', 'shots', 'plan', 'cost'],
  icon: 'Grid3x3',
  runsOn: 'server',
  inputs: {
    panos: { kind: 'data', type: 'array', description: 'Panoramas from Street View Panoramas, each with id, location and road bearing.' },
  },
  outputs: {
    shots: { kind: 'data', type: 'array', description: 'One entry per image to fetch: panorama, heading, side, fov, pitch, size and file name.' },
    info: { kind: 'data', type: 'object', description: 'Plan: panoramas, sides, fovs, image count, already cached, to fetch and approximate cost in USD.' },
  },
  props: {
    side: { type: 'string', control: 'select', options: ['both', 'left', 'right'], default: 'both', label: 'Side', description: 'Which side of the road to look at, perpendicular to the bearing: both, left or right.' },
    fovs: { type: 'string', default: '30, 60', label: 'Fields of view (degrees)', description: 'Comma-separated horizontal fields of view in degrees; one image per fov per side.' },
    pitch: { type: 'float', default: 8, min: -90, max: 90, label: 'Pitch (degrees)', description: 'Camera tilt in degrees, -90 down to 90 up.' },
    size: { type: 'string', default: '640x640', label: 'Size (max 640x640)', description: 'Image size as WIDTHxHEIGHT in pixels, at most 640x640.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  parseSize(P.size);
  const panos = (context.inputs.panos ?? []) as Pano[];
  const sides = sidesOf(P.side), fovs = parseFovs(P.fovs);
  const shots = shotsFor(panos, sides, fovs, P.pitch, P.size.trim());
  const cache = streetviewCache(ROOT);
  const cached = shots.filter((s) => cache.has(`img/${imageKey(s)}`)).length;
  const toFetch = shots.length - cached;
  context.outputs.shots.set(shots);
  context.outputs.info.set({
    panos: panos.length, sides, fovs, images: shots.length, cached, to_fetch: toFetch,
    approx_usd: round(toFetch * STATIC_USD_PER_IMAGE, 2),
    price_note: '$7 per 1,000 Street View Static images, list price before any free monthly allowance',
  });
}
