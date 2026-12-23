import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HeardSound } from "../src/lib/clip-sounds";
import type { SoundChoice } from "../src/lib/types";

const loadOwnSound = vi.hoisted(() => vi.fn());
const synthesize = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/music-store", () => ({ loadOwnSound }));
vi.mock("../src/lib/synthesizer", () => ({ synthesize }));

const heard = (sound: SoundChoice, time = 0): HeardSound => ({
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
