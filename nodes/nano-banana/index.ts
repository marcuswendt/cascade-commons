// nano-banana — one image from Google's Gemini image model (Nano Banana).
// Paid per call, so it is off until `enabled` is set. Never overwrites `out`:
// an existing file is returned as-is with no call, so a re-cook is free.
// `references` are image paths (project-relative) sent with the prompt: a
// procedural render to dress, a sketch to follow, an earlier image to edit.
// Connect an image to the `reference` input to add it in front of those.
// Key: GOOGLE_API_KEY / GEMINI_API_KEY from the environment, the project's .env, or the shared commons/.env (the stage resolves it).
import type { ImageRef, NodeDefinition, NodeExecutionContext } from 'cascade/contracts';
import { runStage } from 'cascade/stage';

export const definition = {
  apiVersion: 1,
  label: 'Nano Banana (Gemini image, costs money)',
  description: 'Generates or edits one image with Google’s Gemini image model from a prompt and optional reference images. Costs money per call, needs GOOGLE_API_KEY or GEMINI_API_KEY, and is off until enabled.',
  category: 'generate',
  tags: ['gemini', 'google', 'ai', 'text-to-image', 'edit', 'paid'],
  icon: 'Sparkles',
  runsOn: 'server',
  ioBound: true,
  inputs: {
    reference: { kind: 'data', type: 'image', description: 'Optional reference image, sent in front of the references prop.' },
  },
  outputs: {
    image: { kind: 'data', type: 'image', description: 'The generated image (or the existing file at out).' },
    info: { kind: 'data', type: 'object', description: 'The stage result: image, whether a call was made, a note and the model.' },
  },
  props: {
    enabled: { type: 'bool', default: false, label: 'Enabled (paid call)', description: 'Allow the paid call; off returns only an existing file at out.' },
    prompt: { type: 'string', default: '', label: 'Prompt', description: 'Text prompt for the image.' },
    references: { type: 'string', default: '', label: 'Reference images (paths)', description: 'Project-relative reference image paths, separated by commas or spaces.' },
    out: { type: 'string', default: '', label: 'Output file (never overwritten)', description: 'Output image path; required, and an existing file is returned without a call.' },
    aspect: { type: 'string', default: '1:1', label: 'Aspect ratio', description: 'Aspect ratio, e.g. 1:1, 16:9, 4:5.' },
    size: { type: 'string', default: '', label: 'Image size (1K, 2K, 4K; empty = model default)', description: 'Image size 1K, 2K or 4K; empty uses the model default.' },
    model: { type: 'string', default: 'gemini-3-pro-image-preview', label: 'Gemini image model', description: 'Gemini image model id.' },
    by: { type: 'string', default: '', label: 'Requested by (agent)', description: 'Who asked for the image, recorded in renders/_generated.json.' },
  },
} as const satisfies NodeDefinition;

export async function execute(context: NodeExecutionContext<typeof definition>) {
  const linked = context.inputs.reference as ImageRef | undefined;
  const refs = [linked?.path, ...String(context.props.references).split(/[\s,]+/)].filter(Boolean);
  const result = (await runStage('nano_banana', {
    enabled: context.props.enabled,
    prompt: context.props.prompt,
    references: refs,
    out: context.props.out,
    aspect: context.props.aspect,
    size: context.props.size,
    model: context.props.model,
    by: context.props.by,
  })) as { image: ImageRef | null };
  if (result.image) context.outputs.image.set(result.image);
  context.outputs.info.set(result);
}
