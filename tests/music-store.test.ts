import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { measureLoudness } from "../src/lib/loudness";
import type { readSourceFile as Read } from "../src/lib/source-file";

const readSourceFile = vi.hoisted(() => vi.fn<typeof Read>());
vi.mock("../src/lib/source-file", () => ({ readSourceFile }));

const RATE = 48_000;
/** What the browser finds in a file, by its name. */
const contents = new Map<string, { seconds: number; heard: number[] }>();
const names = new WeakMap<ArrayBuffer, string>();

/** A tone of 440 Hz that is heard from one time to another. */
const plane = ({ seconds, heard: [from, to, level] }: Content) =>
  Float32Array.from({ length: Math.round(seconds * RATE) }, (_, at) =>
    at >= from * RATE && at < to * RATE
      ? level * Math.sin((2 * Math.PI * 440 * at) / RATE)
      : 0,
  );
type Content = { seconds: number; heard: number[] };

/** A file that is `seconds` long, and heard in between. */
function file(name: string, content?: Partial<Content>) {
  if (content)
    contents.set(name, { seconds: 2, heard: [0, 2, 0.1], ...content });
  const made = new File([name], name);
  Object.defineProperty(made, "arrayBuffer", {
    value: async () => {
      const bytes = new TextEncoder().encode(name).buffer;
      names.set(bytes, name);
      return bytes;
    },
  });
  return made;
}

/** What comes out of the database are copies of files, without their names. */
const readable = () =>
  vi.spyOn(Blob.prototype, "arrayBuffer").mockImplementation(async function (
    this: Blob,
  ) {
    return new Response(this).arrayBuffer();
  });

let store: typeof import("../src/lib/music-store");
const decoded = vi.fn();
beforeEach(async () => {
  vi.resetModules();
  contents.clear();
  decoded.mockClear();
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      async decodeAudioData(bytes: ArrayBuffer) {
        const content = contents.get(new TextDecoder().decode(bytes));
        decoded();
        if (!content) throw new DOMException("Unknown", "EncodingError");
        const channel = plane(content);
        return {
          sampleRate: RATE,
          length: channel.length,
          numberOfChannels: 1,
          getChannelData: () => channel,
        };
      }
    },
  );
  vi.stubGlobal(
    "Audio",
    class {
      duration = NaN;
      onloadedmetadata?: () => void;
      onerror?: () => void;
      removeAttribute() {}
      set src(url: string) {
        const content = contents.get(decodeURIComponent(url.slice(5)));
        this.duration = content?.seconds ?? NaN;
        queueMicrotask(() =>
          content ? this.onloadedmetadata?.() : this.onerror?.(),
        );
      }
    },
  );
  vi.spyOn(URL, "createObjectURL").mockImplementation(
    (file) => `blob:${encodeURIComponent((file as File).name)}`,
  );
  readSourceFile.mockReset().mockRejectedValue(new Error("Nothing helps."));
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  store = await import("../src/lib/music-store");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("sounds of somebody's own", () => {
  it("are kept apart from music", async () => {
    const gong = await store.addOwnSound(file("Gong.final.wav", {}));
    const song = await store.addTrack(file("Song.mp3", { seconds: 60 }));
    expect(gong).toMatchObject({ kind: "sound", name: "Gong.final" });
    expect(await store.listOwnSounds()).toEqual([gong]);
    expect(await store.listTracks()).toEqual([song]);
  });

  it("begin where they are heard, as loud as others", async () => {
    const gong = file("Gong.wav", { heard: [0.5, 1.75, 0.02] });
    const { id, name, from, to } = await store.addOwnSound(gong);
    expect(from).toBeCloseTo(0.5, 2);
    expect(to).toBeCloseTo(1.75, 2);
    const { planes, lead, every } = await store.loadOwnSound({ id, name });
    expect(lead).toBe(0);
    expect(every).toBeUndefined();
    expect(planes[0].length / RATE).toBeCloseTo(1.25, 2);
    // It was 28 dB quieter than it should be.
    expect(measureLoudness(planes, RATE)).toBeCloseTo(-14, 0);
    // What is in memory needs no reading.
    expect(decoded).toHaveBeenCalledOnce();
  });

  it("are read again by whoever opens the app the next time", async () => {
    const { id, name } = await store.addOwnSound(file("Gong.wav", {}));
    const before = await store.loadOwnSound({ id, name });
    vi.resetModules();
    const later = await import("../src/lib/music-store");
    decoded.mockClear();
    readable();
    const [first, second] = await Promise.all([
      later.loadOwnSound({ id, name }),
      later.loadOwnSound({ id, name }),
    ]);
    expect(first.planes[0]).toEqual(before.planes[0]);
    expect(second).toBe(first);
    expect(decoded).toHaveBeenCalledOnce();
  });

  it("say so when they are gone, and can come back", async () => {
    const gong = file("Gong.wav", {});
    const { id, name } = await store.addOwnSound(gong);
    await store.removeTrack(id);
    expect(await store.listOwnSounds()).toEqual([]);
    const missing = "The sound “Gong” is not on this device.";
    await expect(store.loadOwnSound({ id, name })).rejects.toThrow(missing);
    // Under its id, clips find it again, also in tabs that have missed it.
    const failed = store;
    vi.resetModules();
    store = await import("../src/lib/music-store");
    const again = await store.addOwnSound(file("Bell.wav", {}), { id });
    readable();
    await expect(failed.loadOwnSound({ id, name })).resolves.toBeDefined();
    expect(again).toMatchObject({ id, name: "Bell" });
    await expect(store.loadOwnSound({ id, name })).resolves.toBeDefined();
  });

  it("are short, audible, and something that the browser can read", async () => {
    const add = (name: string, content?: Partial<Content>) =>
      store.addOwnSound(file(name, content));
    await expect(add("Song.wav", { seconds: 30.1 })).rejects.toThrow(
      "Choose a sound of up to 30 seconds. Add longer ones as music.",
    );
    await expect(add("Nothing.wav", { heard: [0, 2, 0.001] })).rejects.toThrow(
      "This file is silent. Choose another one.",
    );
    await expect(add("Notes.txt")).rejects.toThrow(
      "This browser cannot read this file as a sound.",
    );
    expect(await store.listOwnSounds()).toEqual([]);
    await expect(add("Long.wav", { seconds: 30 })).resolves.toBeDefined();
  });

  it("are kept in a kind of file that this browser can read", async () => {
    const converting = {
      signal: new AbortController().signal,
      onProgress: vi.fn(),
    };
    const makes = (name: string, content: Partial<Content>) =>
      readSourceFile.mockImplementation(async (_, converting) => {
        const media = file(name, content);
        converting?.check?.(contents.get(name)!.seconds);
        return { media, duration: 2, width: 1080, height: 1080 };
      });
    makes("converted gong", {});
    const old = file("Gong.aiff");
    const { id, name, bytes } = await store.addOwnSound(old, { converting });
    expect([name, bytes]).toEqual(["Gong", "converted gong".length]);
    makes("converted song", { seconds: 90 });
    const song = await store.addTrack(file("Song.wma"), { converting });
    expect([song.name, song.bytes]).toEqual(["Song", "converted song".length]);
    // What comes back later can be read without any help.
    vi.resetModules();
    const later = await import("../src/lib/music-store");
    readSourceFile.mockClear();
    readable();
    await expect(later.loadOwnSound({ id, name })).resolves.toBeDefined();
    await expect(later.loadMusic(song)).resolves.toMatchObject({ id: song.id });
    expect(readSourceFile).not.toHaveBeenCalled();
    // The limits are the same.
    makes("converted mix", { seconds: 601 });
    await expect(
      store.addTrack(file("Mix.wma"), { converting }),
    ).rejects.toThrow("Choose music of up to 10 minutes.");
    makes("converted talk", { seconds: 31 });
    await expect(
      store.addOwnSound(file("Talk.wma"), { converting }),
    ).rejects.toThrow("Choose a sound of up to 30 seconds.");
  });
});

describe("music", () => {
  it("is known by how loud it is, and says when it is gone", async () => {
    const song = file("Song.mp3", { seconds: 4, heard: [1, 4, 0.1] });
    const track = await store.addTrack(song);
    expect(track.from).toBeCloseTo(1, 2);
    // A sine of 0.1 comes out of both speakers.
    expect(track.loudness).toBeCloseTo(-20.7, 0);
    const { id, name } = track;
    const music = await store.loadMusic({ id, name });
    expect(music.from).toBe(Math.round(track.from * RATE));
    expect(music.to).toBe(music.planes[0].length);
    // That makes it as loud as posts are.
    expect(20 * Math.log10(music.gain)).toBeCloseTo(-14 - track.loudness, 5);
    await store.removeTrack(id);
    await expect(store.loadMusic({ id, name })).rejects.toThrow(
      "“Song” is not on this device.",
    );
    await expect(
      store.addTrack(file("Long.mp3", { seconds: 601 })),
    ).rejects.toThrow("Choose music of up to 10 minutes.");
  });
});
