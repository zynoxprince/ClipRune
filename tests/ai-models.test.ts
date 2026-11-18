import { describe, expect, it } from "vitest";
import {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_IMAGE_QUALITY,
  DEFAULT_TEXT_MODEL,
  IMAGE_MODELS,
  MODEL_ID_PATTERN,
  TEXT_MODEL_CHOICES,
  getImageModel,
  getImageQuality,
} from "@/lib/ai-models";

describe("AI model presets", () => {
  it("offers Sonnet by default and Haiku as the economical choice", () => {
    expect(DEFAULT_TEXT_MODEL).toBe("anthropic/claude-sonnet-5.5");
    expect(TEXT_MODEL_CHOICES.map((m) => m.id)).toEqual([
      "anthropic/claude-sonnet-5.5",
      "anthropic/claude-haiku-5.5",
    ]);
    for (const m of TEXT_MODEL_CHOICES) expect(m.id).toMatch(MODEL_ID_PATTERN);
  });

  it("defaults images to GPT Image 2.6 Sunburst at low quality", () => {
    expect(DEFAULT_IMAGE_MODEL).toBe("openai/gpt-image-2.6-sunburst");
    expect(DEFAULT_IMAGE_QUALITY).toBe("low");
    expect(IMAGE_MODELS.map((m) => m.id)).toEqual([
      "openai/gpt-image-2.6-sunburst",
      "google/gemini-nano-banana-2.1",
    ]);
  });

  it("falls back to defaults for unknown stored values", () => {
    expect(getImageModel("google/gemini-nano-banana-2.1").name).toBe(
      "Nano Banana 2.1",
    );
    expect(getImageModel("removed/model").id).toBe(DEFAULT_IMAGE_MODEL);
    expect(getImageQuality("high")).toBe("high");
    expect(getImageQuality("ultra")).toBe("low");
    expect(getImageQuality(null)).toBe("low");
  });
});
