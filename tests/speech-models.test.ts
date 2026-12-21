import { describe, expect, it } from "vitest";
import {
  DEFAULT_SPEECH_MODEL,
  SPEECH_MODELS,
  getSpeechModel,
  workingSpeechModel,
} from "../src/lib/speech-models";

describe("audited local speech model registry", () => {
  it("defaults to Tiny and exposes only fixed, immutable q8 snapshots", () => {
    expect(DEFAULT_SPEECH_MODEL).toBe("tiny");
    expect(getSpeechModel()).toBe(getSpeechModel("tiny"));
    expect(SPEECH_MODELS.map((model) => model.id)).toEqual(["tiny", "base"]);
    expect(Object.isFrozen(SPEECH_MODELS)).toBe(true);
    for (const model of SPEECH_MODELS) {
      expect(model.repository).toBe(`onnx-community/whisper-${model.id}`);
      expect(model.revision).toMatch(/^[a-f0-9]{40}$/);
      expect(Number.isSafeInteger(model.modelDownloadBytes)).toBe(true);
      expect(model.modelDownloadBytes).toBeGreaterThan(40_000_000);
      expect(Object.isFrozen(model)).toBe(true);
    }
    expect(getSpeechModel("base").modelDownloadBytes).toBeGreaterThan(
      getSpeechModel("tiny").modelDownloadBytes,
    );
  });
  it.each([
    null,
    "",
    "large",
    "Tiny",
    "__proto__",
    "https://example.com/model",
    0,
    {},
    ["tiny"],
  ])("rejects unrecognized runtime input %j", (value) => {
    expect(() => getSpeechModel(value)).toThrow(
      "Choose a supported speech model",
    );
  });
});

it("listens on the device while a hosted model has no key", () => {
  expect(workingSpeechModel("scribe-v2", true)).toBe("scribe-v2");
  expect(workingSpeechModel("scribe-v2", false)).toBe("tiny");
  expect(workingSpeechModel("base", false)).toBe("base");
});
