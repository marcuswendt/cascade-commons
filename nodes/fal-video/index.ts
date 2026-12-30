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
  description: 'Generates one video clip from an image with any fal.ai model (Veo, Kling, Luma and others). Costs money per call, needs FAL_KEY, and is off until enabled; results are cached so a re-cook never pays twice.',
  category: 'video',
  tags: ['fal', 'veo', 'kling', 'luma', 'image-to-video', 'ai', 'paid'],
  icon: 'Film',
  runsOn: 'server',
  ioBound: true,
  inputs: {
    image: { kind: 'data', type: 'image', description: 'Start image for the clip; overrides imagePath.' },
  },
  outputs: {
    video: { kind: 'data', type: 'string', description: 'Path of the generated mp4 (unset until a clip exists).' },
    info: { kind: 'data', type: 'object', description: 'The stage result: video path, whether a call was made, a note, endpoint, request id, price and cache hash.' },
  },
  props: {
    enabled: { type: 'bool', default: false, label: 'Enabled (paid call)', description: 'Allow the paid call; off returns only an existing or cached clip.' },
    endpoint: { type: 'string', default: 'fal-ai/veo3.1/image-to-video', label: 'fal endpoint id', description: 'fal model endpoint id, e.g. fal-ai/veo3.1/image-to-video.' },
    imagePath: { type: 'string', default: '', label: 'Image path (used when no image is connected)', description: 'Start image path, used when no image is connected.' },
    imageField: { type: 'string', default: 'image_url', label: 'Request field for the image (Kling: start_image_url)', description: 'Request field the image is sent in (image_url; Kling uses start_image_url).' },
    videoPath: { type: 'string', default: '', label: 'Source clip to extend (extend-video endpoints; replaces the image)', description: 'Clip to extend for extend-video endpoints; replaces the image.' },
    prompt: { type: 'string', default: '', label: 'Prompt', description: 'Text prompt describing the motion and scene.' },
    negativePrompt: { type: 'string', default: '', label: 'Negative prompt', description: 'What the model should avoid; empty sends none.' },
    aspectRatio: { type: 'string', default: '16:9', label: 'Aspect ratio (16:9 or 9:16; empty = model default)', description: 'Aspect ratio, 16:9 or 9:16; empty uses the model default.' },
    duration: { type: 'string', default: '8s', label: 'Duration in the endpoint format (8s, 5)', description: 'Clip duration in the endpoint’s own format (e.g. 8s or 5).' },
    resolution: { type: 'string', default: '', label: 'Resolution (720p, 1080p; empty = model default)', description: 'Output resolution, e.g. 720p or 1080p; empty uses the model default.' },
    seed: { type: 'int', default: 0, label: 'Seed (0 = random)', description: 'Generation seed; 0 lets the model pick.' },
    params: { type: 'string', default: '', label: 'Extra request fields (JSON object)', description: 'JSON object merged into the request for model-specific fields (generate_audio, cfg_scale).' },
    out: { type: 'string', default: '', label: 'Output mp4 (never overwritten)', description: 'Output mp4 path; required, and an existing file is never overwritten.' },
    by: { type: 'string', default: '', label: 'Requested by (agent)', description: 'Who asked for the clip, recorded in renders/_generated.json.' },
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
