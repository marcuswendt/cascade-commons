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
  icon: 'Sparkles',
  runsOn: 'server',
  inputs: {
    reference: { kind: 'data', type: 'image' },
  },
  outputs: {
    image: { kind: 'data', type: 'image' },
    info: { kind: 'data', type: 'any' },
  },
  props: {
    enabled: { type: 'bool', default: false, label: 'Enabled (paid call)' },
    prompt: { type: 'string', default: '', label: 'Prompt' },
    references: { type: 'string', default: '', label: 'Reference images (paths)' },
    out: { type: 'string', default: '', label: 'Output file (never overwritten)' },
    aspect: { type: 'string', default: '1:1', label: 'Aspect ratio' },
    size: { type: 'string', default: '', label: 'Image size (1K, 2K, 4K; empty = model default)' },
    model: { type: 'string', default: 'gemini-3-pro-image-preview', label: 'Gemini image model' },
    by: { type: 'string', default: '', label: 'Requested by (agent)' },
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
