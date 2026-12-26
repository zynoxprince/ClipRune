import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getSpeechModel,
  getTranscriptionModel,
  localSpeechModel,
  speechModelFor,
  speechModelsFor,
  SPEECH_MODELS,
  SPOKEN_LANGUAGES,
  timesWords,
  workingSpeechModel,
} from "../src/lib/speech-models";

afterEach(() => vi.unstubAllGlobals());
const visitWith = (device: object) =>
  vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0", ...device });

describe("audited local speech model registry", () => {
  it("exposes only fixed, immutable snapshots", () => {
    expect(SPEECH_MODELS.map(({ id }) => id)).toEqual([
      ...["cohere", "indic", "gigaam", "base", "tiny"],
    ]);
    expect(Object.isFrozen(SPEECH_MODELS)).toBe(true);
    for (const model of SPEECH_MODELS) {
      expect(model.repository).toMatch(/^[\w-]+\/[\w.-]+$/);
      expect(model.revision).toMatch(/^[a-f0-9]{40}$/);
      expect(Object.isFrozen(model)).toBe(true);
      expect(Object.isFrozen(model.files)).toBe(true);
      const sizes = Object.values(model.files);
      expect(sizes.every(Number.isSafeInteger)).toBe(true);
      const bytes = sizes.reduce((sum, size) => sum + size, 0);
      // Transformers.js asks for a few more settings of Whisper.
      const more = model.modelDownloadBytes - bytes;
      if (model.label.startsWith("Whisper"))
        expect(more).toBeGreaterThan(200_000);
      else expect(more).toBe(0);
    }
  });
  it.each([
    undefined,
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
  it("still knows what somebody has chosen in an earlier version", () => {
    for (const id of ["scribe-v2", "gemini-3.5-transcribe", "tiny", "base"])
      expect(getTranscriptionModel(id)).toBe(id);
  });
});

describe("the model for a language", () => {
  it("is there for each of them, and the best one is the first", () => {
    const best = new Map(
      SPOKEN_LANGUAGES.map((name) => [name, speechModelsFor(name)[0]?.id]),
    );
    expect(best.get("hindi")).toBe("indic");
    expect(best.get("russian")).toBe("gigaam");
    best.delete("hindi");
    best.delete("russian");
    expect(new Set(best.values())).toEqual(new Set(["cohere"]));
  });
  it("is never Whisper for Hindi, which it cannot write", () => {
    expect(speechModelsFor("hindi").map(({ id }) => id)).toEqual(["indic"]);
    expect(speechModelsFor("spanish").map(({ id }) => id)).toEqual([
      ...["cohere", "base", "tiny"],
    ]);
  });
  it("follows the language, unless it knows the next one as well", () => {
    expect(speechModelFor("cohere", "hindi")).toBe("indic");
    expect(speechModelFor("indic", "russian")).toBe("gigaam");
    expect(speechModelFor("gigaam", "german")).toBe("cohere");
    expect(speechModelFor("tiny", "german")).toBe("tiny");
    expect(speechModelFor("tiny", "hindi")).toBe("indic");
    expect(speechModelFor("scribe-v2", "hindi")).toBe("scribe-v2");
  });
  it("is one on this device while a hosted model has no key", () => {
    visitWith({});
    expect(workingSpeechModel("scribe-v2", true, "english")).toBe("scribe-v2");
    expect(workingSpeechModel("scribe-v2", false, "english")).toBe("cohere");
    expect(workingSpeechModel("scribe-v2", false, "hindi")).toBe("indic");
    expect(workingSpeechModel("base", false, "english")).toBe("base");
    expect(localSpeechModel("scribe-v2", "klingon")).toBe("cohere");
  });
  it("tells when each word is said, except for some of them", () => {
    const exact = ["scribe-v2", "gemini-3.5-transcribe", "cohere", "indic"];
    for (const id of exact)
      expect(timesWords(getTranscriptionModel(id))).toBe(true);
    for (const id of ["gigaam", "base", "tiny"] as const)
      expect(timesWords(id)).toBe(false);
  });
});

describe("a small device", () => {
  it.each([
    ["Mozilla/5.0 (Linux; Android 16; Pixel 11) Chrome/151 Mobile", 5, 8],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 20_1 like Mac OS X)", 5, undefined],
    // This is what an iPad says.
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5, undefined],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/151", 0, 4],
  ])("gets the lightest model at first: %s", (agent, touch, memory) => {
    visitWith({
      ...{ userAgent: agent, maxTouchPoints: touch, deviceMemory: memory },
    });
    expect(workingSpeechModel("scribe-v2", false, "english")).toBe("tiny");
    expect(workingSpeechModel("scribe-v2", false, "hindi")).toBe("indic");
    // Whoever has asked for the best one gets it.
    expect(workingSpeechModel("cohere", false, "english")).toBe("cohere");
    expect(workingSpeechModel("indic", false, "russian")).toBe("gigaam");
  });
  it.each([
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0, undefined],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/151", 10, 8],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:148.0) Firefox/148.0", 0, undefined],
  ])("is no computer: %s", (agent, touch, memory) => {
    visitWith({
      ...{ userAgent: agent, maxTouchPoints: touch, deviceMemory: memory },
    });
    expect(workingSpeechModel("scribe-v2", false, "english")).toBe("cohere");
  });
});
