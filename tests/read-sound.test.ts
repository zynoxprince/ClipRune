import {
  ALL_FORMATS,
  BlobSource,
  CustomAudioDecoder,
  Input,
  MovOutputFormat,
  registerDecoder,
} from "mediabunny";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NoAudioError } from "../src/lib/no-audio-error";
import { readSound } from "../src/lib/read-sound";
import { withEdits } from "./helpers/edits";
import { film } from "./helpers/films";
import { makeMedia } from "./helpers/media-files";
import { wavOf } from "./helpers/wav";

const toWav = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/transcode", () => ({ toWav }));
afterEach(() => void vi.resetAllMocks());

const RATE = 8000;
const half = new Float32Array(RATE / 2).fill(0.1);
const read = (file: Blob, controller = new AbortController()) => {
  const onProgress = vi.fn();
  const { signal } = controller;
  return { onProgress, sound: readSound(file, { signal, onProgress }) };
};
const FRAMES = 20;
const mp3 = () =>
  new Blob(
    Array.from({ length: FRAMES }, () => {
      const frame = new Uint8Array(417);
      frame.set([0xff, 0xfb, 0x90, 0]);
      return frame;
    }),
    { type: "audio/mpeg" },
  );
const nameOf = async (media: Blob) => {
  const input = new Input({
    source: new BlobSource(media),
    formats: ALL_FORMATS,
  });
  return (await input.getFormat()).name;
};

describe("what can be heard in a file", () => {
  it("is that file, if this browser can decode it from any moment on", async () => {
    for (const planes of [[half], [half, half, half, half]]) {
      const file = wavOf(planes, RATE);
      expect(await read(file).sound).toEqual({ media: file, duration: 0.5 });
    }
    expect(toWav).not.toHaveBeenCalled();
  });

  it("is a WAV of it, if nothing here knows what it is", async () => {
    const strange = new Blob(["FORM....AIFC"]);
    const wav = wavOf([half, half], RATE);
    toWav.mockResolvedValue(wav);
    const { sound, onProgress } = read(strange);
    expect(await sound).toEqual({ media: wav, duration: 0.5 });
    const [file, follow, signal] = toWav.mock.lastCall!;
    expect([file, follow]).toEqual([strange, onProgress]);
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it("is only what is left of it, if somebody has cut it", async () => {
    const wav = wavOf([half], RATE);
    toWav.mockResolvedValue(wav);
    const format = new MovOutputFormat({ fastStart: false });
    const talk = await makeMedia(format, { sound: "pcm-s32" });
    expect(await read(talk).sound).toEqual({ media: talk, duration: 1 });
    const later = await withEdits(talk, { soun: [[0.6, 0.4]] });
    expect((await read(later).sound).media).toBe(later);
    expect(toWav).not.toHaveBeenCalled();
    // Nothing that reads it here would know about that.
    const shorter = await withEdits(talk, { soun: [[0.5, 0]] });
    expect((await read(shorter).sound).media).toBe(wav);
    const parts = [
      [0.3, 0],
      [0.2, 0.7],
    ] as const;
    const cut = await withEdits(talk, { soun: parts });
    expect((await read(cut).sound).media).toBe(wav);
    expect(toWav.mock.calls.map(([file]) => file as Blob)).toEqual([
      ...[shorter, cut],
    ]);
  });

  it("is a WAV of it, if there is no decoder for it", async () => {
    // Nothing in Node.js can decode an MP3.
    expect(await nameOf(mp3())).toBe("MP3");
    const wav = wavOf([half], RATE);
    toWav.mockResolvedValue(wav);
    expect((await read(mp3()).sound).media).toBe(wav);
    // The sound of old telephone systems is even too much for whoever opens it.
    const header = new Uint8Array(await wav.arrayBuffer());
    header[20] = 0x31;
    const strange = new Blob([header]);
    await expect(
      nameOf(strange).then(() =>
        new Input({
          source: new BlobSource(strange),
          formats: ALL_FORMATS,
        }).getPrimaryAudioTrack(),
      ),
    ).rejects.toThrow();
    expect((await read(strange).sound).media).toBe(wav);
  });

  it("does not keep any of these files open", async () => {
    const opened = vi.spyOn(Input.prototype, "canRead");
    const closed = vi.spyOn(Input.prototype, "dispose");
    toWav.mockResolvedValue(wavOf([half], RATE));
    await read(mp3()).sound;
    expect(opened).toHaveBeenCalledTimes(2);
    expect(closed.mock.contexts).toEqual(opened.mock.contexts);
  });

  it("says why there is none", async () => {
    const reason = new Error("No sound could be read from this file.");
    toWav.mockRejectedValue(reason);
    await expect(read(new Blob(["?"])).sound).rejects.toBe(reason);
    // There is only something to see in this one.
    await expect(read(await film()).sound).rejects.toThrow(NoAudioError);
    toWav.mockResolvedValue(new Blob(["?"]));
    await expect(read(new Blob(["?"])).sound).rejects.toThrow("cannot read");
  });

  it("is in a file that lists all its moments", async () => {
    registerDecoder(
      class extends CustomAudioDecoder {
        static supports = (codec: string) => codec === "mp3";
        init() {}
        decode() {}
        flush() {}
        close() {}
      },
    );
    const { media, duration } = await read(mp3()).sound;
    expect(await nameOf(media)).toBe("MP4");
    expect(duration).toBeCloseTo((FRAMES * 1152) / 44_100, 4);
    expect(toWav).not.toHaveBeenCalled();
  });

  it("is not waited for by somebody who has gone", async () => {
    const controller = new AbortController();
    const { sound } = read(wavOf([half], RATE), controller);
    controller.abort();
    await expect(sound).rejects.toMatchObject({ name: "AbortError" });
    const other = new AbortController();
    toWav.mockImplementation(async () => {
      other.abort();
      return wavOf([half], RATE);
    });
    await expect(read(new Blob(["?"]), other).sound).rejects.toMatchObject({
      name: "AbortError",
    });
    const last = new AbortController();
    toWav.mockImplementation(async () => {
      last.abort();
      throw new Error("Stopped");
    });
    await expect(read(await film(), last).sound).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});
