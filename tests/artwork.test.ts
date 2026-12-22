import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  artworkOf,
  behindArtwork,
  linesOf,
  loadArtwork,
  PLAIN_ARTWORK,
} from "@/lib/artwork";
import { clearPicture } from "@/lib/picture-registry";

const URL_OF_IT = "data:image/jpeg;base64,AAAA";
const decode = vi.fn();
let texts: string[] = [];
beforeEach(() => {
  texts = [];
  decode.mockReset().mockResolvedValue({ close: vi.fn() });
  vi.stubGlobal("createImageBitmap", decode);
  const context = () =>
    new Proxy({} as Record<string, unknown>, {
      get: (known, key: string) =>
        known[key] ??
        {
          measureText: (text: string) => ({ width: text.length * 60 }),
          createLinearGradient: () => ({ addColorStop: vi.fn() }),
          fillText: (text: string) => void texts.push(text),
        }[key] ??
        vi.fn(),
    });
  vi.stubGlobal("document", {
    createElement: () => {
      const only = context();
      return { getContext: () => only };
    },
  });
});
afterEach(() => {
  clearPicture(URL_OF_IT);
  vi.unstubAllGlobals();
});

describe("breaking a name into lines", () => {
  const upTo = (letters: number) => (text: string) => text.length <= letters;
  it("goes from word to word", () => {
    expect(linesOf("Why night people are right", upTo(12))).toEqual([
      "Why night",
      "people are",
      "right",
    ]);
    expect(linesOf("Short", upTo(12))).toEqual(["Short"]);
  });
  it("cuts words that are longer than a line", () => {
    expect(linesOf("The Donaudampfschiff", upTo(8))).toEqual([
      "The",
      "Donaudam",
      "pfschiff",
    ]);
    // Not every language puts spaces between its words.
    expect(linesOf("夜の人たちは正しい", upTo(4))).toEqual([
      "夜の人た",
      "ちは正し",
      "い",
    ]);
  });
  it("never hangs, whatever fits", () => {
    expect(linesOf("ab c", () => false)).toEqual(["a", "b", "c"]);
    expect(linesOf("", upTo(5))).toEqual([]);
  });
});

describe("the picture of a recording", () => {
  const named = { name: "Night shift", accent: "#ff8800" };
  it("is its cover art, as soon as that is there", async () => {
    const project = { ...named, artwork: URL_OF_IT, audioOnly: true };
    expect(artworkOf(project)).toBeUndefined();
    await loadArtwork(project);
    expect(artworkOf(project)).toBe(await decode.mock.results[0].value);
    await loadArtwork(project);
    expect(decode).toHaveBeenCalledOnce();
    expect(texts).toEqual([]);
  });

  it("has its name without any cover art", async () => {
    await loadArtwork({ audioOnly: true });
    expect(decode).not.toHaveBeenCalled();
    const picture = artworkOf(named)!;
    expect(picture).toMatchObject(PLAIN_ARTWORK);
    expect(texts.join(" ")).toBe("Night shift");
    // Every frame of a video asks for it.
    expect(artworkOf({ ...named })).toBe(picture);
    expect(artworkOf({ ...named, accent: "#0088ff" })).not.toBe(picture);
    // Its big letters would only be stains behind it.
    expect(behindArtwork(picture)).not.toBe(picture);
    const own = {};
    expect(behindArtwork(own)).toBe(own);
  });

  it("belongs only to recordings, and tells when it cannot be read", async () => {
    await loadArtwork({ artwork: URL_OF_IT });
    expect(decode).not.toHaveBeenCalled();
    decode.mockRejectedValue(new Error("Broken"));
    await expect(
      loadArtwork({ artwork: URL_OF_IT, audioOnly: true }),
    ).rejects.toThrow(/Choose its file again under Layout/);
  });
});
