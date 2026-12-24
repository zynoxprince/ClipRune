import {
  BufferTarget,
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
} from "mediabunny";
import { describe, expect, it, vi } from "vitest";
import { readerOf } from "../src/lib/audio-reader";
import { NoAudioError } from "../src/lib/no-audio-error";
import {
  openRepeatedly,
  openSound,
  type OpenedSound,
} from "../src/lib/open-sound";

/** A film that has a picture, but no track for sound. */
async function silentFilm(format: Mp4OutputFormat | WebMOutputFormat) {
  const target = new BufferTarget();
  const output = new Output({ format, target });
  const video = new EncodedVideoPacketSource("vp9");
  output.addVideoTrack(video);
  await output.start();
  await video.add(new EncodedPacket(new Uint8Array(20), "key", 0, 1), {
    decoderConfig: { codec: "vp09.00.10.08", codedWidth: 64, codedHeight: 64 },
  });
  await output.finalize();
  return new Blob([target.buffer!], { type: format.mimeType });
}

describe("the sound of a video that has none", () => {
  it.each([new Mp4OutputFormat(), new WebMOutputFormat()])(
    "is known to be missing, not broken",
    async (format) => {
      const film = await silentFilm(format);
      const { signal } = new AbortController();
      await expect(openSound(film, { duration: 1, signal })).rejects.toThrow(
        NoAudioError,
      );
    },
  );
});

describe("a sound that is read several times", () => {
  /** Files whose sound can be read once, and never after they are closed. */
  function files() {
    const opened: (OpenedSound & { isRead: boolean; isClosed: boolean })[] = [];
    const open = vi.fn(async () => {
      const { metadata, decode } = readerOf([new Float32Array(9000)], 8000);
      const sound = {
        kind: "native" as const,
        ...{ isRead: false, isClosed: false },
        reader: {
          metadata,
          decode: vi.fn(async (...given: Parameters<typeof decode>) => {
            expect(sound).toMatchObject({ isRead: false, isClosed: false });
            sound.isRead = true;
            await decode(...given);
          }),
        },
        dispose: () => void (sound.isClosed = true),
      };
      opened.push(sound);
      return sound;
    });
    return { opened, open };
  }

  it("is opened anew each time, but not once too often", async () => {
    const { opened, open } = files();
    const { kind, reader } = await openRepeatedly(open);
    expect(kind).toBe("native");
    expect(reader.metadata).toEqual({ sampleRate: 8000, numberOfChannels: 1 });
    expect(open).toHaveBeenCalledOnce();
    const consume = vi.fn();
    const options = { startTime: 0.5 };
    await reader.decode(consume, options);
    expect(open).toHaveBeenCalledOnce();
    expect(consume.mock.calls[0][0]).toMatchObject({ startFrame: 4000 });
    // Two can be read side by side, and each is closed when it is over.
    await Promise.all([reader.decode(consume), reader.decode(consume)]);
    expect(open).toHaveBeenCalledTimes(3);
    expect(opened.map(({ isClosed }) => isClosed)).toEqual([true, true, true]);
  });

  it("is closed as a whole, whatever is read then", async () => {
    const { opened, open } = files();
    const { reader, dispose } = await openRepeatedly(open);
    await reader.decode(() => {});
    const reading = Promise.withResolvers<void>();
    const going = reader.decode(() => reading.promise);
    await vi.waitFor(() => expect(opened[1]?.isRead).toBe(true));
    const late = reader.decode(() => {});
    dispose();
    expect(opened[1].isClosed).toBe(true);
    // One that opened too late is not left open.
    await expect(late).rejects.toThrow("closed");
    expect(opened[2].isClosed).toBe(true);
    reading.resolve();
    await going;
  });

  it("closes what fails, and says why", async () => {
    const { opened, open } = files();
    const { reader } = await openRepeatedly(open);
    const problem = new Error("Enough");
    const consume = () => {
      throw problem;
    };
    await expect(reader.decode(consume)).rejects.toBe(problem);
    expect(opened[0].isClosed).toBe(true);
    open.mockRejectedValueOnce(problem);
    await expect(reader.decode(() => {})).rejects.toBe(problem);
    await reader.decode(() => {});
    expect(opened).toHaveLength(2);
  });
});
