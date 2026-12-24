import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HeardSound } from "../src/lib/clip-sounds";
import type { AnySound, FilmSound } from "../src/lib/effect-sounds";

const loadOwnSound = vi.hoisted(() => vi.fn());
const loadFilmSound = vi.hoisted(() => vi.fn());
const synthesize = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/music-store", () => ({ loadOwnSound }));
vi.mock("../src/lib/film-sound", () => ({ loadFilmSound }));
vi.mock("../src/lib/synthesizer", () => ({ synthesize }));

const heard = (sound: AnySound, time = 0): HeardSound => ({
  ...{ sound, time, gain: 1 },
});
const gong = { id: "file", name: "Gong" };
const own = { planes: [new Float32Array(9)], lead: 0 };

let library: typeof import("../src/lib/sound-library");
beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  synthesize.mockImplementation((id: string) => [
    new Float32Array(id.length),
    new Float32Array(id.length),
  ]);
  loadOwnSound.mockResolvedValue(own);
  library = await import("../src/lib/sound-library");
});

describe("the sounds over a clip", () => {
  it("are made once, however often they are heard", async () => {
    // Vitest only gives the first of two imports at once what is mocked.
    const pop = await library.loadSound("pop");
    const loaded = await library.loadSounds([
      ...[heard("pop", 1), heard("clock", 2), heard("pop", 3)],
      heard(gong, 4),
    ]);
    expect([...loaded.keys()]).toEqual(["pop", "clock", "file"]);
    expect(loaded.get("file")).toBe(own);
    expect(loaded.get("clock")).toMatchObject({ every: 3, lead: 0 });
    expect(loaded.get("pop")!.every).toBeUndefined();
    expect(loaded.get("pop")).toBe(pop);
    expect(synthesize).toHaveBeenCalledTimes(2);
  });

  it("know when they are loudest", async () => {
    expect((await library.loadSound("whoosh")).lead).toBeCloseTo(0.42, 2);
  });

  it("are not all there if one of them is missing", async () => {
    loadOwnSound.mockRejectedValue(new Error("“Gong” is not here."));
    await expect(
      library.loadSounds([heard("pop"), heard(gong)]),
    ).rejects.toThrow("“Gong” is not here.");
  });

  it("can be made later if that failed once", async () => {
    synthesize.mockImplementationOnce(() => {
      throw new RangeError("Out of memory");
    });
    await expect(library.loadSound("pop")).rejects.toThrow("Out of memory");
    await expect(library.loadSound("pop")).resolves.toMatchObject({ lead: 0 });
  });
});

describe("the own sound of videos over a clip", () => {
  const film = (id: string): FilmSound => ({
    ...{ id, name: `${id}.mp4` },
    film: { from: 0, until: 9, seconds: 3 },
  });
  const source = () => ({
    projectId: "project",
    signal: new AbortController().signal,
  });

  it("is read from its file", async () => {
    loadFilmSound.mockResolvedValue(own);
    const from = source();
    const later = { ...film("a"), film: { from: 2, until: 9, seconds: 3 } };
    const list = [heard("pop"), heard(later, 1), heard(later, 4)];
    const loaded = await library.loadSounds(list, from);
    expect(loadFilmSound.mock.calls).toEqual([[later, from]]);
    expect([...loaded.keys()].sort()).toEqual(["a,2,3", "pop"]);
    expect(loaded.get("a,2,3")).toBe(own);
  });

  it("is left out where a video has none, or is not there", async () => {
    // The library has been loaded anew, and with it this kind of an error.
    const { NoAudioError } = await import("../src/lib/no-audio-error");
    loadFilmSound.mockRejectedValue(new NoAudioError());
    const list = [heard(film("silent")), heard("pop")];
    const loaded = await library.loadSounds(list, source());
    expect([...loaded.keys()]).toEqual(["pop"]);
    expect(loadFilmSound).toHaveBeenCalledOnce();
    // Nobody says where to look for it.
    await expect(library.loadSound(film("a"))).rejects.toThrow(NoAudioError);
    expect(loadFilmSound).toHaveBeenCalledOnce();
  });

  it("is never left out silently where it cannot be read", async () => {
    const cause = new Error("This browser cannot read the sound.");
    loadFilmSound.mockRejectedValue(cause);
    await expect(
      library.loadSounds([heard(film("trip"))], source()),
    ).rejects.toMatchObject({
      message:
        "The sound of the B-roll video “trip.mp4” cannot be read here. Turn its own sound off, or save the video as an H.264 MP4 file and choose it again.",
      cause,
    });
  });

  it("can be given up", async () => {
    const controller = new AbortController();
    loadFilmSound.mockImplementation(async () => {
      controller.abort();
      throw new Error("Closed");
    });
    const { signal } = controller;
    await expect(
      library.loadSounds([heard(film("a"))], { projectId: "project", signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
