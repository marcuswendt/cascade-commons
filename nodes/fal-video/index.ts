// fal-video — one image-to-video clip from any fal.ai model (set `endpoint`): Veo 3.1, Kling, Luma, Hailuo, Seedance…
// Paid per call, so it is off until `enabled` is set. Never overwrites `out`. Results are cached by a hash of
// endpoint + image + request, so a re-cook never pays twice. Every call is logged in renders/_generated.json.
// Key: FAL_KEY from the env, the project's .env, or the shared ~/Documents/Cascade/commons/.env (never printed).
// `params` is a JSON object merged into the request for model-specific fields (generate_audio, cfg_scale…).
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'fal Video (image to video, costs money)',
  icon: 'Film',
  runsOn: 'server',
  inputs: {
    image: { kind: 'data', type: 'image' },
  },
  outputs: {
    video: { kind: 'data', type: 'any' },
    info: { kind: 'data', type: 'any' },
  },
  props: {
    enabled: { type: 'bool', default: false, label: 'Enabled (paid call)' },
    endpoint: { type: 'string', default: 'fal-ai/veo3.1/image-to-video', label: 'fal endpoint id' },
    imagePath: { type: 'string', default: '', label: 'Image path (used when no image is connected)' },
    imageField: { type: 'string', default: 'image_url', label: 'Request field for the image (Kling: start_image_url)' },
    videoPath: { type: 'string', default: '', label: 'Source clip to extend (extend-video endpoints; replaces the image)' },
    prompt: { type: 'string', default: '', label: 'Prompt' },
    negativePrompt: { type: 'string', default: '', label: 'Negative prompt' },
    aspectRatio: { type: 'string', default: '16:9', label: 'Aspect ratio (16:9 or 9:16; empty = model default)' },
    duration: { type: 'string', default: '8s', label: 'Duration in the endpoint format (8s, 5)' },
    resolution: { type: 'string', default: '', label: 'Resolution (720p, 1080p; empty = model default)' },
    seed: { type: 'int', default: 0, label: 'Seed (0 = random)' },
    params: { type: 'string', default: '', label: 'Extra request fields (JSON object)' },
    out: { type: 'string', default: '', label: 'Output mp4 (never overwritten)' },
    by: { type: 'string', default: '', label: 'Requested by (agent)' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const P = context.props;
  const linked = context.inputs.image as ImageRef | undefined;
  const result = (await runStage('fal_video', {
    enabled: P.enabled,
    endpoint: P.endpoint,
    image: linked?.path ?? P.imagePath,
    image_field: P.imageField,
    video: P.videoPath,
    prompt: P.prompt,
    negative_prompt: P.negativePrompt,
    aspect_ratio: P.aspectRatio,
    duration: P.duration,
    resolution: P.resolution,
    seed: P.seed,
    params: P.params,
    out: P.out,
    by: P.by,
  })) as { video: string | null };
  if (result.video) context.outputs.video.set(result.video);
  context.outputs.info.set(result);
}
