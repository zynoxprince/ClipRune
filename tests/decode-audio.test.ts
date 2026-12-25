import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeFile } from "../src/lib/decode-audio";
import type { readSourceFile as Read } from "../src/lib/source-file";

const readSourceFile = vi.hoisted(() => vi.fn<typeof Read>());
vi.mock("../src/lib/source-file", () => ({ readSourceFile }));

/** What this browser can decode, and how long a player says that a file is. */
const known = new Map<Blob, AudioBuffer>();
const lengths = new Map<Blob, number>();
const bufferOf = (name: string) => ({ name }) as unknown as AudioBuffer;
const decode = vi.fn<(bytes: ArrayBuffer) => Promise<AudioBuffer>>();
const files = new Map<string, Blob>();
/** A file that is known by its bytes. */
function fileOf(name: string, { seconds = 5, isKnown = true } = {}) {
  const file = new File([name], name);
  files.set(name, file);
  lengths.set(file, seconds);
  if (isKnown) known.set(file, bufferOf(name));
  return file;
}
const named = (bytes: ArrayBuffer) =>
  files.get(new TextDecoder().decode(bytes))!;

const controller = () => new AbortController();
const waiting = ({ signal } = controller()) => ({
  signal,
  onProgress: vi.fn(),
});
const tooLong = new Error("Choose something shorter.");
const check = vi.fn<(seconds: number) => void>();
beforeEach(() => {
  check.mockImplementation((seconds) => {
    if (seconds > 60) throw tooLong;
  });
  decode.mockImplementation(async (bytes) => {
    const buffer = known.get(named(bytes));
    if (!buffer) throw new DOMException("Unknown", "EncodingError");
    return buffer;
  });
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      decodeAudioData = decode;
    },
  );
  const urls = new Map<string, Blob>();
  vi.spyOn(URL, "createObjectURL").mockImplementation((file) => {
    const url = `blob:${urls.size}`;
    urls.set(url, file as Blob);
    return url;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.stubGlobal(
    "Audio",
    class {
      duration = NaN;
      onloadedmetadata?: () => void;
      removeAttribute() {}
      set src(url: string) {
        this.duration = lengths.get(urls.get(url)!)!;
        queueMicrotask(() => this.onloadedmetadata?.());
      }
    },
  );
});
afterEach(() => {
  known.clear();
  lengths.clear();
  files.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});
/** The converter makes this of whatever it gets. */
const makes = (media: Blob, seconds = 5) =>
  readSourceFile.mockImplementation(async (_, converting) => {
    converting?.check?.(seconds);
    return { media, duration: seconds, width: 1080, height: 1080 };
  });
const REFUSED =
  "This browser cannot read this file as music. Try an MP3, M4A or WAV file.";

describe("the sound of a file that somebody has chosen", () => {
  it("is decoded right away if this browser can do it", async () => {
    const file = fileOf("song.mp3");
    const converting = waiting();
    expect(await decodeFile(file, { check, converting })).toEqual({
      ...{ media: file, buffer: bufferOf("song.mp3") },
    });
    expect(check.mock.calls).toEqual([[5]]);
    expect(readSourceFile).not.toHaveBeenCalled();
  });

  it("is refused before it takes any memory if it is too long", async () => {
    const file = fileOf("mix.mp3", { seconds: 61 });
    const converting = waiting();
    await expect(decodeFile(file, { check, converting })).rejects.toBe(tooLong);
    expect(decode).not.toHaveBeenCalled();
    expect(readSourceFile).not.toHaveBeenCalled();
  });

  it("comes from a converted file if this browser cannot do it", async () => {
    // Players do not know the length of such a file.
    const file = fileOf("song.wma", { seconds: Infinity, isKnown: false });
    const media = fileOf("song.m4a");
    makes(media);
    const converting = waiting();
    expect(await decodeFile(file, { check, converting })).toEqual({
      ...{ media, buffer: bufferOf("song.m4a") },
    });
    const [from, options] = readSourceFile.mock.calls[0];
    expect(from).toBe(file);
    expect(options).toMatchObject(converting);
    // Nobody knew before how long it is.
    expect(check.mock.calls).toEqual([[0], [5]]);
  });

  it("says what is wrong with it if nothing helps", async () => {
    const file = fileOf("notes.txt", { isKnown: false });
    const refused = (options: Partial<Parameters<typeof decodeFile>[1]>) =>
      expect(decodeFile(file, { check, ...options })).rejects;
    // Nobody can wait for a converted one.
    await refused({}).toThrow(REFUSED);
    expect(readSourceFile).not.toHaveBeenCalled();
    // An advice about videos would not help anybody here.
    readSourceFile.mockRejectedValue(new Error("Save it as an H.264 MP4."));
    await refused({ converting: waiting() }).toThrow(REFUSED);
    await refused({ converting: waiting(), as: "a voice" }).toThrow(
      "This browser cannot read this file as a voice.",
    );
    makes(fileOf("strange.m4a", { isKnown: false }));
    await refused({ converting: waiting() }).toThrow(REFUSED);
    // This is something that somebody can change.
    makes(fileOf("long.m4a"), 61);
    await refused({ converting: waiting() }).toBe(tooLong);
  });

  it("is nothing any more if somebody has called it off", async () => {
    const file = fileOf("song.wma", { isKnown: false });
    const stopping = controller();
    readSourceFile.mockImplementation(async () => {
      stopping.abort();
      throw new Error("Stopped");
    });
    await expect(
      decodeFile(file, { check, converting: waiting(stopping) }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
