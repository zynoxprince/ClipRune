/** OpenRouter model presets. Users can still type any other OpenRouter text model. */
export const MODEL_ID_PATTERN = /^[a-zA-Z0-9_.:/-]{3,150}$/;

export type ModelChoice = Readonly<{
  id: string;
  name: string;
  detail: string;
}>;

export const DEFAULT_TEXT_MODEL = "anthropic/claude-sonnet-5.5";
export const TEXT_MODEL_CHOICES: readonly ModelChoice[] = Object.freeze([
  Object.freeze({
    id: DEFAULT_TEXT_MODEL,
    name: "Claude Sonnet 5.5",
    detail: "Default: strong editorial judgment for clips and translation",
  }),
  Object.freeze({
    id: "anthropic/claude-haiku-5.5",
    name: "Claude Haiku 5.5",
    detail: "Fast and economical",
  }),
]);

export type ImageQuality = "low" | "medium" | "high";
export const IMAGE_QUALITIES: readonly ImageQuality[] = Object.freeze([
  "low",
  "medium",
  "high",
]);
export const DEFAULT_IMAGE_QUALITY: ImageQuality = "low";

export type ImageModel = ModelChoice &
  Readonly<{
    /** Whether the model honors the `quality` setting. */
    quality: boolean;
  }>;

export const DEFAULT_IMAGE_MODEL = "openai/gpt-image-2.6-sunburst";
export const IMAGE_MODELS: readonly ImageModel[] = Object.freeze([
  Object.freeze({
    id: DEFAULT_IMAGE_MODEL,
    name: "GPT Image 2.6 Sunburst",
    detail: "Default, sharp detail",
    quality: true,
  }),
  Object.freeze({
    id: "google/gemini-nano-banana-2.1",
    name: "Nano Banana 2.1",
    detail: "Google, fast",
    quality: false,
  }),
]);

export function getImageModel(value: unknown): ImageModel {
  return (
    IMAGE_MODELS.find((model) => model.id === value) ??
    (IMAGE_MODELS[0] as ImageModel)
  );
}

export function getImageQuality(value: unknown): ImageQuality {
  return IMAGE_QUALITIES.includes(value as ImageQuality)
    ? (value as ImageQuality)
    : DEFAULT_IMAGE_QUALITY;
}
