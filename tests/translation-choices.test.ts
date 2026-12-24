import { afterEach, describe, expect, it, vi } from "vitest";
import {
  keepTranslationChoices,
  readTranslationChoices,
  usualTarget,
} from "@/lib/translation-choices";

afterEach(() => vi.unstubAllGlobals());
function storage(stored?: string) {
  const kept = new Map(stored ? [["cliprune:translation", stored]] : []);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  });
}

describe("how somebody likes to translate", () => {
  it("is remembered in this browser", () => {
    storage();
    expect(readTranslationChoices()).toEqual({ both: false });
    keepTranslationChoices({ by: "hand", into: "Hindi", both: true });
    expect(readTranslationChoices()).toEqual({
      ...{ by: "hand", into: "Hindi", both: true },
    });
  });

  it("starts with what is usual where anything is wrong", () => {
    storage(JSON.stringify({ by: "magic", into: "Klingon", both: true }));
    expect(readTranslationChoices()).toEqual({ both: true });
    for (const stored of ["{", "null", "5", "[]"]) {
      storage(stored);
      expect(readTranslationChoices(), stored).toEqual({ both: false });
    }
    // Some browsers do not let anybody keep anything.
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("Not allowed");
      },
      setItem: () => {
        throw new Error("Not allowed");
      },
    });
    expect(readTranslationChoices()).toEqual({ both: false });
    expect(() => keepTranslationChoices({ both: true })).not.toThrow();
  });

  it("never means the language that people speak in the video", () => {
    expect(usualTarget("English", {})).toBe("Spanish");
    expect(usualTarget(undefined, {})).toBe("Spanish");
    expect(usualTarget("Spanish", {})).toBe("English");
    expect(usualTarget("English", { into: "Hindi" })).toBe("Hindi");
    expect(usualTarget("Hindi", { into: "Hindi" })).toBe("Spanish");
    expect(usualTarget("Spanish", { into: "Spanish" })).toBe("English");
  });
});
