import {
  ALL_FORMATS,
  AudioSample,
  AudioSampleSink,
  BlobSource,
  CustomAudioEncoder,
  EncodedPacket,
  Input,
  Output,
  registerEncoder,
} from "mediabunny";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readerOf, type AudioReader } from "../src/lib/audio-reader";
import { ExportSizeLimitError } from "../src/lib/export-budget";
import { mp3Chapters } from "../src/lib/mp3-chapters";
import { mp4Chapters } from "../src/lib/mp4-chapters";
import type { fromWav as FromWav } from "../src/lib/transcode";

const converter = vi.hoisted(() => ({ fromWav: vi.fn() }));
vi.mock("../src/lib/transcode", () => converter);

import { writeSound } from "../src/lib/sound-file";

const RATE = 48_000;
/** The stand-in for a browser's own encoder cannot do anything with this. */
const UNUSUAL_RATE = 32_000;
/** What it was given, and for how many sides it was asked. */
const encoder = {
  asked: [] as number[],
  bitrates: [] as (number | undefined)[],
  frames: 0,
};
registerEncoder(
  class extends CustomAudioEncoder {
    static override supports = (
      codec: string,
      { sampleRate, numberOfChannels }: AudioEncoderConfig,
    ) => {
      encoder.asked.push(numberOfChannels);
      return codec === "aac" && sampleRate !== UNUSUAL_RATE;
    };
    init() {
      encoder.bitrates.push(this.config.bitrate);
    }
    encode({
      timestamp,
      duration,
      numberOfFrames,
      numberOfChannels,
    }: AudioSample) {
      encoder.frames += numberOfFrames;
      this.onPacket(
        new EncodedPacket(new Uint8Array(100), "key", timestamp, duration),
        {
          decoderConfig: {
            codec: "mp4a.40.2",
            sampleRate: RATE,
            numberOfChannels,
            description: new Uint8Array([0x11, 0x90]),
          },
        },
      );
    }
    flush() {}
    close() {}
  },
);

beforeEach(() => {
  converter.fromWav.mockReset();
  converter.fromWav.mockResolvedValue(new Blob(["mp3"]));
  Object.assign(encoder, { asked: [], bitrates: [], frames: 0 });
});
afterEach(() => vi.restoreAllMocks());

/** Something that counts its samples, louder than any file can be at the end. */
const rising = (seconds: number, sides = 2, rate = RATE) =>
  readerOf(
    Array.from({ length: sides }, (_, side) =>
      Float32Array.from(
        { length: Math.round(seconds * rate) },
        (_, at) => ((side ? -1 : 1) * 1.2 * at) / (seconds * rate),
      ),
    ),
    rate,
  );

type Options = Parameters<typeof writeSound>[1];
async function write(sound: AudioReader, options: Partial<Options> = {}) {
  const shares: number[] = [];
  const stages: string[] = [];
  const file = await writeSound(sound, {
    seconds: 0.5,
    format: "wav",
    tags: { title: "Night people" },
    signal: new AbortController().signal,
    maxBytes: 10_000_000,
    onProgress: (share) => shares.push(share),
    onStage: (stage) => stages.push(stage),
    ...options,
  });
  return { file, shares, stages };
}
const open = (file: Blob) =>
  new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
async function samplesOf(file: Blob) {
  const track = (await open(file).getPrimaryAudioTrack())!;
  const sides = Array.from(
    { length: await track.getNumberOfChannels() },
    () => [] as number[],
  );
  for await (const sample of new AudioSampleSink(track).samples()) {
    for (const [side, all] of sides.entries()) {
      const plane = new Float32Array(sample.numberOfFrames);
      sample.copyTo(plane, { planeIndex: side, format: "f32-planar" });
      all.push(...plane);
    }
    sample.close();
  }
  return { rate: await track.getSampleRate(), sides };
}

describe("a file with only sound", () => {
  it("has every sample as WAV, and none that turns over", async () => {
    const { file, shares, stages } = await write(rising(0.5));
    expect(file.type).toBe("audio/wav");
    const { rate, sides } = await samplesOf(file);
    expect(rate).toBe(RATE);
    expect(sides.map((side) => side.length)).toEqual([24_000, 24_000]);
    for (const [side, samples] of sides.entries())
      for (const at of [0, 1, 4095, 4096, 12_345, 23_999]) {
        const exact = ((side ? -1 : 1) * 1.2 * at) / 24_000;
        expect(samples[at]).toBeCloseTo(Math.max(-1, Math.min(1, exact)), 4);
      }
    expect(stages).toEqual(["Writing your sound"]);
    expect(shares.at(-1)).toBe(1);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(converter.fromWav).not.toHaveBeenCalled();
  });

  it("is made by the browser as M4A, with everything about it in front", async () => {
    const cover = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1])], {
      type: "image/jpeg",
    });
    const { file, shares, stages } = await write(rising(0.5), {
      format: "m4a",
      tags: { title: "Night people", artist: "@owls", cover },
    });
    expect(file.type).toBe("audio/mp4");
    expect(encoder.bitrates).toEqual([192_000]);
    expect(encoder.frames).toBe(24_000);
    const text = new TextDecoder("latin1").decode(await file.arrayBuffer());
    // Players begin before they have all of it.
    expect(text.indexOf("moov")).toBeLessThan(text.indexOf("mdat"));
    const { title, artist, images } = await open(file).getMetadataTags();
    expect({ title, artist }).toEqual({
      title: "Night people",
      artist: "@owls",
    });
    expect(images).toHaveLength(1);
    expect(images![0]).toMatchObject({
      kind: "coverFront",
      mimeType: "image/jpeg",
    });
    expect([...images![0].data]).toEqual([0xff, 0xd8, 0xff, 1]);
    expect(stages).toEqual(["Writing your sound"]);
    expect(shares.at(-1)).toBe(1);
    expect(converter.fromWav).not.toHaveBeenCalled();
  });

  it("has chapters that players can go to, if there are some", async () => {
    const chapters = [
      { time: 0, title: "Hello" },
      { time: 0.25, title: "Rent" },
    ];
    const m4a = await write(rising(0.5), { format: "m4a", chapters });
    expect(await mp4Chapters(m4a.file)).toEqual(chapters);
    const input = open(m4a.file);
    expect((await input.getMetadataTags()).title).toBe("Night people");
    expect(await input.computeDuration()).toBeCloseTo(0.5, 1);

    const mp3 = await write(rising(0.5), { format: "mp3", chapters });
    expect(await mp3Chapters(mp3.file)).toEqual(chapters);
    const only = { format: "mp3", chapters: chapters.slice(1) } as const;
    expect(await (await write(rising(0.5), only)).file.text()).toBe("mp3");

    // They take some room, too.
    const { size } = (await write(rising(0.5), { format: "m4a" })).file;
    await expect(
      write(rising(0.5), { format: "m4a", chapters, maxBytes: size }),
    ).rejects.toThrow(ExportSizeLimitError);
  });

  it("gives one side alone half of the bits", async () => {
    await write(rising(0.5, 1), { format: "m4a" });
    expect(encoder.bitrates).toEqual([96_000]);
    expect(new Set(encoder.asked)).toEqual(new Set([1]));
    await write(rising(0.5, 1), { format: "mp3" });
    expect(converter.fromWav.mock.lastCall![1]).toMatchObject({ sides: 1 });
  });

  it.each(["mp3", "m4a"] as const)(
    "is converted to %s where the browser cannot make one",
    async (format) => {
      converter.fromWav.mockImplementation(async (...[, , report]) => {
        report(0.5);
        report(1);
        return new Blob(["done"]);
      });
      const tags = { title: "Night people", artist: "@owls" };
      const { signal } = new AbortController();
      const { file, shares, stages } = await write(
        rising(0.5, 2, UNUSUAL_RATE),
        { format, tags, signal },
      );
      expect(await file.text()).toBe("done");
      const [wav, options, , given] = converter.fromWav.mock
        .lastCall as Parameters<typeof FromWav>;
      expect((await samplesOf(wav)).sides[0]).toHaveLength(16_000);
      expect(options).toEqual({
        ...{ format, sides: 2, tags },
        maxOutputBytes: 10_000_000,
      });
      expect(given).toBe(signal);
      expect(stages).toEqual([
        "Getting your sound ready",
        `Converting your sound to ${format.toUpperCase()}`,
      ]);
      // One bar for both steps, which never goes back.
      expect(shares.slice(-3)).toEqual([0.4, 0.7, 1]);
      expect(shares).toEqual([...shares].sort((a, b) => a - b));
    },
  );

  it("can be longer than usual WAV files on its way to an MP3", async () => {
    const beginning = async (seconds: number, sides = 2) => {
      await write(rising(seconds, sides, 100), {
        ...{ format: "mp3", seconds, maxBytes: 2 ** 31 },
      });
      const [wav] = converter.fromWav.mock.lastCall as [Blob];
      return wav.slice(0, 4).text();
    };
    expect(await beginning(6 * 3600)).toBe("RIFF");
    expect(await beginning(6.3 * 3600)).toBe("RF64");
    // One side alone needs only half of the room.
    expect(await beginning(6.3 * 3600, 1)).toBe("RIFF");
  });

  it("does not begin with what gets too large", async () => {
    const sound = rising(0.5);
    const decode = vi.spyOn(sound, "decode");
    const tooLong = { seconds: 3 * 3600, maxBytes: 1024 ** 3 };
    const wav = write(sound, tooLong);
    await expect(wav).rejects.toThrow(ExportSizeLimitError);
    await expect(wav).rejects.toThrow(
      "This sound would get larger than the 1.0 GB that are possible here. Choose MP3 or M4A, or shorten the clip.",
    );
    await expect(
      write(sound, { ...tooLong, format: "mp3", maxBytes: 1024 ** 2 }),
    ).rejects.toThrow("possible here. Shorten the clip.");
    expect(decode).not.toHaveBeenCalled();
  });

  it("is never larger than somebody has room for", async () => {
    const { file } = await write(rising(0.5));
    const exactly = { maxBytes: file.size };
    expect((await write(rising(0.5), exactly)).file.size).toBe(file.size);
    // Nobody knows before how much is needed besides the sound.
    await expect(
      write(rising(0.5), { maxBytes: file.size - 1 }),
    ).rejects.toThrow(ExportSizeLimitError);
    const cover = new Blob([new Uint8Array(30_000)], { type: "image/png" });
    await expect(
      write(rising(0.5), {
        ...{ format: "m4a", maxBytes: 30_000 },
        tags: { title: "Night people", cover },
      }),
    ).rejects.toThrow(ExportSizeLimitError);
  });

  it("says what helps where the browser has no room", async () => {
    vi.spyOn(Blob.prototype, "arrayBuffer").mockRejectedValue(
      new DOMException("The file could not be read.", "NotReadableError"),
    );
    await expect(write(rising(0.5))).rejects.toThrow(
      "use a window that is not private, or shorten the clip.",
    );
  });

  it("stops when somebody cancels it", async () => {
    const controller = new AbortController();
    const reason = new Error("Never mind");
    const cancelled = vi.spyOn(Output.prototype, "cancel");
    const released = Promise.withResolvers<void>();
    const endless: AudioReader = {
      metadata: { sampleRate: RATE, numberOfChannels: 1 },
      async decode(consume) {
        try {
          for (let startFrame = 0; ; startFrame += 4096)
            await consume({
              startFrame,
              sampleRate: RATE,
              numberOfChannels: 1,
              numberOfFrames: 4096,
              planes: [new Float32Array(4096)],
            });
        } finally {
          released.resolve();
        }
      },
    };
    const writing = write(endless, {
      seconds: 60,
      signal: controller.signal,
      onProgress: (share) => share > 0.5 && controller.abort(reason),
    });
    await expect(writing).rejects.toBe(reason);
    // Nobody goes on reading the recording.
    await released.promise;
    expect(cancelled).toHaveBeenCalledOnce();
    expect(converter.fromWav).not.toHaveBeenCalled();
  });

  it("does not wait forever for a decoder that got stuck", async () => {
    vi.useFakeTimers();
    try {
      const wakes = Promise.withResolvers<void>();
      const goesOn = vi.fn();
      const stuck: AudioReader = {
        metadata: { sampleRate: RATE, numberOfChannels: 1 },
        async decode(consume) {
          await wakes.promise;
          await consume({
            ...{ startFrame: 0, sampleRate: RATE, numberOfChannels: 1 },
            ...{ numberOfFrames: 4096, planes: [new Float32Array(4096)] },
          });
          goesOn();
        },
      };
      const writing = write(stuck);
      const failed = expect(writing).rejects.toThrow(
        "The browser stopped in the middle of this sound.",
      );
      await vi.advanceTimersByTimeAsync(31_000);
      await failed;
      // It is of no use anymore, should it ever wake up again.
      wakes.resolve();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(goesOn).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
