import type { AudioCodec, OutputFormat } from "mediabunny";
import type { AudioReader } from "./audio-reader";
import { createBlobFile } from "./blob-file";
import type { Mark } from "./chapters";
import { ExportSizeLimitError } from "./export-budget";
import {
  soundBitrate,
  soundBytes,
  SOUND_TYPES,
  type SoundFormat,
} from "./export-settings";
import { fastStart } from "./fast-start";
import { fileSize } from "./file-size";
import { encodeSound } from "./sound-encoder";
import { supervised } from "./supervised";
import type { SoundTags } from "./transcode";

type Bunny = typeof import("mediabunny");
type Options = {
  /** How long it is. */
  seconds: number;
  format: SoundFormat;
  tags: SoundTags;
  /** Where players can go in it, if there is more than one place. */
  chapters?: readonly Mark[];
  signal: AbortSignal;
  maxBytes: number;
  /** From 0 to 1. */
  onProgress: (share: number) => void;
  onStage: (stage: string) => void;
};

/** Nothing takes longer than this without any news. */
const SILENCE_MS = 30_000;
/** So much of the work is done once there is a WAV to convert. */
const WRITTEN = 0.4;
/** A WAV cannot be larger, unless it says so in another way. */
const LARGEST_WAV = 2 ** 32 - 2 ** 20;

/**
 * Puts sound into a file of its own, however long it is. What a browser cannot
 * encode itself goes through a WAV that only exists for that.
 */
export async function writeSound(
  sound: AudioReader,
  {
    seconds,
    format,
    tags,
    chapters = [],
    signal,
    maxBytes,
    onProgress,
    onStage,
  }: Options,
): Promise<Blob> {
  const { sampleRate, numberOfChannels: sides } = sound.metadata;
  const bitrate = soundBitrate(format, sides);
  const checkSize = (bytes: number) => {
    if (bytes > maxBytes) throw tooLarge(format, maxBytes);
  };
  // Hours of work should not end with this.
  checkSize(soundBytes(seconds, format, sides));
  const bunny = await import("mediabunny");
  signal.throwIfAborted();
  const write = (file: FileKind, share: number) =>
    written(bunny, sound, {
      ...file,
      seconds,
      signal,
      onProgress: (done) => onProgress(done * share),
    });
  const finished = async (file: Blob) => {
    const { withChapters } = await import("./file-chapters");
    const all = await withChapters(file, format, chapters, seconds);
    checkSize(all.size);
    return all;
  };

  if (format === "wav") {
    onStage("Writing your sound");
    return finished(await write(wavOf(bunny), 1));
  }
  if (format === "m4a") {
    const quality = new bunny.Quality({ bitrate });
    const config = { sampleRate, numberOfChannels: sides, quality };
    const canEncode = await bunny.canEncodeAudio("aac", config);
    signal.throwIfAborted();
    if (canEncode) {
      onStage("Writing your sound");
      const { title, artist, cover } = tags;
      const m4a = await write(
        {
          // The index moves to the front afterwards, without copying the rest.
          into: new bunny.Mp4OutputFormat({ fastStart: false }),
          type: SOUND_TYPES.m4a,
          codec: "aac",
          bitrate,
          tags: {
            ...{ title, artist },
            ...(cover && {
              images: [
                {
                  data: new Uint8Array(await cover.arrayBuffer()),
                  mimeType: cover.type,
                  kind: "coverFront",
                },
              ],
            }),
          },
        },
        1,
      );
      return finished(await fastStart(m4a));
    }
  }
  onStage("Getting your sound ready");
  const isLong = soundBytes(seconds, "wav", sides) > LARGEST_WAV;
  const wav = await write(wavOf(bunny, isLong), WRITTEN);
  const { fromWav } = await import("./transcode");
  signal.throwIfAborted();
  onStage(`Converting your sound to ${format.toUpperCase()}`);
  return finished(
    await fromWav(
      wav,
      { format, sides, tags, maxOutputBytes: maxBytes },
      (done) => onProgress(WRITTEN + done * (1 - WRITTEN)),
      signal,
    ),
  );
}

type FileKind = {
  into: OutputFormat;
  /** What browsers call it. */
  type: string;
  codec: AudioCodec;
  bitrate?: number;
  tags?: Parameters<InstanceType<Bunny["Output"]>["setMetadataTags"]>[0];
};
const wavOf = (bunny: Bunny, large = false): FileKind => ({
  into: new bunny.WavOutputFormat({ large }),
  type: SOUND_TYPES.wav,
  codec: "pcm-s16",
});

/** One file, written piece by piece outside of the memory of this page. */
async function written(
  bunny: Bunny,
  sound: AudioReader,
  {
    into,
    type,
    codec,
    bitrate,
    tags,
    seconds,
    signal,
    onProgress,
  }: FileKind & Pick<Options, "seconds" | "signal" | "onProgress">,
): Promise<Blob> {
  const file = createBlobFile("or shorten the clip");
  const output = new bunny.Output({
    format: into,
    target: new bunny.StreamTarget(file.stream(), { chunked: true }),
  });
  if (tags) output.setMetadataTags(tags);
  return supervised(
    async ({ check, touch }) => {
      const encoding = encodeSound(bunny, output, sound, {
        codec,
        bitrate,
        seconds,
        signal,
        onProgress,
        onActivity: touch,
      });
      await output.start();
      check();
      await encoding.finish();
      check();
      await output.finalize();
      check();
      return file.finish(type);
    },
    {
      signal,
      silence: SILENCE_MS,
      stuck: () =>
        new Error(
          "The browser stopped in the middle of this sound. Try again, or shorten the clip.",
        ),
      release() {
        // Nobody can add anything to it then, so whoever tries to stops, too.
        if (output.state !== "finalized" && output.state !== "finalizing")
          void output.cancel().catch(() => {});
      },
    },
  );
}

const tooLarge = (format: SoundFormat, limit: number) =>
  new ExportSizeLimitError(
    limit,
    `This sound would get larger than the ${fileSize(limit)} that are possible here. ${format === "wav" ? "Choose MP3 or M4A, or shorten" : "Shorten"} the clip.`,
  );
