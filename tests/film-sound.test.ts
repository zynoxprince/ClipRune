import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AudioReader } from "../src/lib/audio-reader";
import type { FilmSound } from "../src/lib/effect-sounds";
import { measureLoudness } from "../src/lib/loudness";
import { MIX_RATE } from "../src/lib/mix-audio";
import { NoAudioError } from "../src/lib/no-audio-error";
import type { OpenedSound } from "../src/lib/open-sound";

const state = vi.hoisted(() => ({
  findBrollFile: vi.fn<(...of: string[]) => Promise<Blob | undefined>>(),
  openSound: vi.fn(),
  decodeAudio: vi.fn(),
}));
vi.mock("../src/lib/broll-store", () => ({
  findBrollFile: state.findBrollFile,
}));
vi.mock("../src/lib/open-sound", async (original) => ({
  ...(await original<object>()),
  openSound: state.openSound,
}));
vi.mock("../src/lib/decode-audio", async (original) => ({
  ...(await original<object>()),
  decodeAudio: state.decodeAudio,
}));
import { loadFilmSound } from "../src/lib/film-sound";
import { SoundUnsupportedError } from "../src/lib/open-sound";

const RATE = MIX_RATE;
/** Another pitch for every second, so that everybody knows where it is. */
const wave = (time: number, level = 0.1) =>
  level * Math.sin(2 * Math.PI * (300 + 100 * Math.floor(time)) * time);
const sound = (seconds: number, level?: number) =>
  Float32Array.from({ length: seconds * RATE }, (_, at) =>
    wave(at / RATE, level),
  );

const dispose = vi.fn();
const decoded = vi.fn();
/** A file that is read in small pieces, like a real one. */
function opened(planes: Float32Array[], sampleRate = RATE): OpenedSound {
  const reader: AudioReader = {
    metadata: { sampleRate, numberOfChannels: planes.length },
    async decode(consume, { startTime = 0, endTime = Infinity } = {}) {
      decoded(startTime, endTime);
      const last = Math.round(endTime * sampleRate);
      for (let at = Math.round(startTime * sampleRate); at < last;) {
        const end = Math.min(last, at + 1000);
        const part = planes.map((plane) => {
          const piece = new Float32Array(end - at);
          piece.set(plane.subarray(at, end));
          return piece;
        });
        await consume({
          startFrame: at,
          sampleRate,
          numberOfChannels: planes.length,
          numberOfFrames: end - at,
          planes: part,
        });
        at = end;
      }
    },
  };
  return { kind: "generic", reader, dispose };
}

const file = new Blob(["film"]);
const load = (
  film: Partial<FilmSound["film"]> = {},
  signal = new AbortController().signal,
  id = "one",
) =>
  loadFilmSound(
    { id, name: "Bakery", film: { from: 0, until: 10, seconds: 3, ...film } },
    { projectId: "project", signal },
  );
/** What is left after everything about loudness is put aside. */
const shape = (plane: Float32Array, at: number, count: number) => {
  const part = plane.subarray(at, at + count);
  const peak = part.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  return Array.from(part, (value) => value / peak);
};

beforeEach(() => {
  vi.clearAllMocks();
  state.findBrollFile.mockResolvedValue(file);
  state.openSound.mockResolvedValue(opened([sound(10)]));
});

describe("the own sound of a video over a clip", () => {
  it("is heard from where it begins, and only for as long as it is seen", async () => {
    const { planes, lead, every } = await load({ from: 2.5, seconds: 3 });
    expect(state.findBrollFile).toHaveBeenCalledWith("project", "one");
    expect(state.openSound.mock.calls[0]).toMatchObject([
      file,
      { duration: 10 },
    ]);
    expect(decoded.mock.calls).toEqual([[2.5, 5.5]]);
    expect(dispose).toHaveBeenCalledOnce();
    expect([planes.length, lead, every]).toEqual([1, 0, undefined]);
    expect(planes[0]).toHaveLength(3 * RATE);
    // One second in, it is where the file is after three and a half.
    const heard = shape(planes[0], RATE, 960);
    const wanted = shape(sound(10), 3.5 * RATE, 960);
    for (const [at, value] of heard.entries())
      expect(value).toBeCloseTo(wanted[at], 4);
  });

  it("comes and goes with its picture, without a click", async () => {
    const { planes } = await load({ seconds: 3 });
    const loudest = (from: number, to: number) =>
      planes[0]
        .subarray(from * RATE, to * RATE)
        .reduce((most, value) => Math.max(most, Math.abs(value)), 0);
    const usual = loudest(1, 2);
    expect(loudest(0, 0.01)).toBeLessThan(usual / 50);
    expect(loudest(0.095, 0.105)).toBeCloseTo(usual / 2, 1);
    expect(loudest(0.2, 0.22)).toBeGreaterThan(usual * 0.95);
    expect(loudest(2.78, 2.8)).toBeGreaterThan(usual * 0.95);
    expect(loudest(2.99, 3)).toBeLessThan(usual / 50);
  });

  it("is heard for a moment, too, however short that is", async () => {
    const { planes } = await load({ from: 1, seconds: 0.3 });
    const loudest = (from: number, to: number) =>
      planes[0]
        .subarray(from * RATE, to * RATE)
        .reduce((most, value) => Math.max(most, Math.abs(value)), 0);
    const usual = loudest(0.14, 0.16);
    for (const at of [0.1, 0.12, 0.17, 0.19])
      expect(loudest(at, at + 0.01)).toBeCloseTo(usual, 2);
    expect(loudest(0, 0.005)).toBeLessThan(usual / 50);
    expect(loudest(0.295, 0.3)).toBeLessThan(usual / 50);
  });

  it("starts over where it begins when it is over, like its picture", async () => {
    const { planes } = await load({ from: 8.5, seconds: 4 });
    expect(decoded.mock.calls).toEqual([[8.5, 10]]);
    expect(planes[0]).toHaveLength(4 * RATE);
    const first = planes[0].subarray(0.5 * RATE, RATE);
    const second = planes[0].subarray(2 * RATE, 2.5 * RATE);
    const third = planes[0].subarray(3.5 * RATE, 3.7 * RATE);
    expect(second).toEqual(first);
    expect(third).toEqual(first.subarray(0, third.length));
    // It leaves and comes back within a moment where it starts over.
    expect(Math.abs(planes[0][1.5 * RATE - 1])).toBeLessThan(1e-4);
    expect(Math.abs(planes[0][1.5 * RATE])).toBeLessThan(1e-4);
    const joint = planes[0].subarray(1.52 * RATE, 1.54 * RATE);
    const usual = planes[0].subarray(0.6 * RATE, 0.62 * RATE);
    expect(Math.max(...joint)).toBeCloseTo(Math.max(...usual), 2);
    // With its picture, it takes a little more time.
    const [begin, end] = [0.02, 3.97].map((at) =>
      planes[0].subarray(at * RATE, (at + 0.01) * RATE),
    );
    expect(Math.max(...begin)).toBeLessThan(Math.max(...usual) / 10);
    expect(Math.max(...end)).toBeLessThan(Math.max(...usual) / 10);
  });

  it("never asks for more than there is in the file", async () => {
    // In binary fractions, 0.3 + (0.9 - 0.3) is more than 0.9.
    for (const [from, until] of [
      [0.3, 0.9],
      [0.7, 2.9],
      [1.4, 5.7],
    ]) {
      expect(from + (until - from)).toBeGreaterThan(until);
      decoded.mockClear();
      await load({ from, until, seconds: 20 });
      expect(decoded.mock.calls[0][1]).toBeLessThanOrEqual(until);
    }
  });

  it("does not mind getting more than it has asked for", async () => {
    const one = opened([sound(10)]);
    const { decode } = one.reader;
    one.reader.decode = (consume, { startTime } = {}) =>
      decode(consume, { startTime, endTime: 3.1 });
    state.openSound.mockResolvedValueOnce(one);
    // It ends in the middle of a piece, and there is another one after that.
    const wanted = { from: 1, seconds: 2.01 };
    const { planes } = await load(wanted);
    expect(planes).toEqual((await load(wanted)).planes);
  });

  it("is as loud as a voice, whatever the file is like", async () => {
    const loudness = async (level: number, sides = 1) => {
      const planes = Array.from({ length: sides }, () => sound(10, level));
      state.openSound.mockResolvedValue(opened(planes));
      const heard = await load({ from: 1, seconds: 5 });
      expect(heard.planes).toHaveLength(sides);
      return measureLoudness(heard.planes, RATE);
    };
    expect(await loudness(0.03)).toBeCloseTo(-14, 0);
    expect(await loudness(0.3)).toBeCloseTo(-14, 0);
    expect(await loudness(0.1, 2)).toBeCloseTo(-14, 0);
    // The hiss of an empty room does not become as loud as a voice.
    const hiss = sound(10, 0.002).subarray(RATE, 6 * RATE);
    const before = measureLoudness([hiss], RATE)!;
    expect(before).toBeLessThan(-50);
    expect(await loudness(0.002)).toBeCloseTo(before + 20, 0);
    // And what no ear can hear is nothing at all.
    await expect(loudness(0.0005)).rejects.toThrow("Nothing is heard in this");
  });

  it("keeps its time and pitch at another sample rate", async () => {
    const plane = Float32Array.from({ length: 441_000 }, (_, at) =>
      wave(at / 44_100),
    );
    state.openSound.mockResolvedValue(opened([plane], 44_100));
    const { planes } = await load({ from: 2.2, seconds: 2 });
    expect(planes[0]).toHaveLength(2 * RATE);
    const heard = shape(planes[0], RATE, 960);
    const wanted = shape(sound(10), 3.2 * RATE, 960);
    for (const [at, value] of heard.entries())
      expect(value).toBeCloseTo(wanted[at], 2);
  });
});

describe("a video that cannot be heard", () => {
  it("says why", async () => {
    state.openSound.mockRejectedValueOnce(new NoAudioError());
    await expect(load()).rejects.toThrow("This video has no sound.");
    state.openSound.mockResolvedValueOnce(opened([new Float32Array(480_000)]));
    const silent = load();
    await expect(silent).rejects.toThrow("Nothing is heard in this part");
    await expect(silent).rejects.toBeInstanceOf(NoAudioError);
    state.findBrollFile.mockResolvedValueOnce(undefined);
    const missing = load();
    await expect(missing).rejects.toThrow("not on this device");
    await expect(missing).rejects.toBeInstanceOf(NoAudioError);
    // Whatever goes wrong inside a file, nobody has to read about that.
    const cause = new Error("The audio changes its format in the middle.");
    state.openSound.mockRejectedValueOnce(cause);
    await expect(load()).rejects.toMatchObject({
      message: "This browser cannot read the sound of this video.",
      cause,
    });
  });

  it("does not keep others from being heard", async () => {
    const broken = opened([sound(10)]);
    broken.reader.decode = () => Promise.reject(new Error("Broken"));
    state.openSound.mockResolvedValueOnce(broken);
    const results = await Promise.allSettled([load(), load({ seconds: 1 })]);
    expect(results.map(({ status }) => status)).toEqual([
      "rejected",
      "fulfilled",
    ]);
    expect(dispose).toHaveBeenCalledTimes(2);
  });

  it("is decoded as a whole where a browser cannot do less, if it is short", async () => {
    state.openSound.mockRejectedValue(new SoundUnsupportedError("No codec"));
    const buffer = (...planes: Float32Array[]) => ({
      numberOfChannels: planes.length,
      getChannelData: (side: number) => planes[side],
    });
    state.decodeAudio.mockResolvedValue(buffer(sound(4), sound(4)));
    // Its sound is over sooner than its picture.
    const { planes } = await load({ from: 2, seconds: 3 });
    expect(state.decodeAudio.mock.calls[0][0]).toBe(file);
    expect(planes.map(({ length }) => length)).toEqual([3 * RATE, 3 * RATE]);
    const heard = shape(planes[1], RATE, 960);
    const wanted = shape(sound(4), 3 * RATE, 960);
    for (const [at, value] of heard.entries())
      expect(value).toBeCloseTo(wanted[at], 4);
    expect(planes[0].subarray(2 * RATE).some(Boolean)).toBe(false);

    state.decodeAudio.mockClear();
    const message = "This browser cannot read the sound of this video.";
    await expect(load({ until: 601 })).rejects.toThrow(message);
    const huge = { size: 101 * 1024 * 1024 } as Blob;
    state.findBrollFile.mockResolvedValueOnce(huge);
    await expect(load()).rejects.toThrow(message);
    expect(state.decodeAudio).not.toHaveBeenCalled();
    state.decodeAudio.mockRejectedValue(new Error("Try an MP3 file."));
    await expect(load({ until: 600 })).rejects.toThrow(message);
    expect(state.decodeAudio).toHaveBeenCalledOnce();
  });
});

describe("videos that are read one after the other", () => {
  it("never have two files open", async () => {
    let open = 0;
    let most = 0;
    state.openSound.mockImplementation(async () => {
      most = Math.max(most, ++open);
      await new Promise((resolve) => setTimeout(resolve, 5));
      const one = opened([sound(10)]);
      return { ...one, dispose: () => void open-- };
    });
    await Promise.all(["a", "b", "c"].map((id) => load({}, undefined, id)));
    expect(state.openSound).toHaveBeenCalledTimes(3);
    expect([open, most]).toEqual([0, 1]);
  });

  it("stop when nobody needs them anymore", async () => {
    const controller = new AbortController();
    const one = opened([sound(10)]);
    const { decode } = one.reader;
    const chunks = vi.fn();
    one.reader.decode = (consume, options) =>
      decode(async (chunk) => {
        chunks();
        if (chunks.mock.calls.length === 3) controller.abort();
        await consume(chunk);
      }, options);
    state.openSound.mockResolvedValueOnce(one);
    const reading = load({}, controller.signal);
    const waiting = load({}, controller.signal, "two");
    const other = load({ seconds: 1 }, undefined, "three");
    await expect(reading).rejects.toMatchObject({ name: "AbortError" });
    await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
    expect(chunks).toHaveBeenCalledTimes(3);
    expect((await other).planes[0]).toHaveLength(RATE);
    // Nobody even looked for the file of the one that had to wait.
    expect(state.findBrollFile.mock.calls.map(([, id]) => id)).toEqual([
      "one",
      "three",
    ]);
  });
});
