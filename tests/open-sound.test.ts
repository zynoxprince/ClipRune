import {
  BufferTarget,
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
} from "mediabunny";
import { describe, expect, it } from "vitest";
import { NoAudioError } from "../src/lib/no-audio-error";
import { openSound } from "../src/lib/open-sound";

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
