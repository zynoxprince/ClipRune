import { createBlobFile } from "./blob-file";
import { CommandError, pathOf, withConverter } from "./converter";
import { ExportSizeLimitError } from "./export-budget";
import { soundBitrate, SOUND_TYPES, type SoundFormat } from "./export-settings";
import { fastStart } from "./fast-start";

type Words = {
  /** What people call the result. */
  makes: string;
  /** What works without a converter. */
  instead: string;
  /** What people should read whenever nothing comes of it. */
  failed?: string;
};
type Task = {
  words: Words;
  input: Blob;
  inputName: string;
  /** Another file that the result needs. */
  beside?: { name: string; data: Blob };
  outputName: string;
  /** What to do between reading the input and writing the output. */
  args: string[];
  type: string;
  maxOutputBytes?: number;
};
const MP4: Words = { makes: "MP4", instead: "WebM" };
type Follow = (progress: number) => void;

const AAC = ["-c:a", "aac", "-b:a", "192k"];
/** Takes the picture along, as the front cover and not just any picture. */
const COVER = [
  ...["-map", "1:v:0", "-c:v", "copy", "-disposition:v:0", "attached_pic"],
  ...["-metadata:s:v:0", "comment=Cover (front)"],
];

/** Turns a recorded WebM into a video that every app can open. */
export const toMp4 = (
  input: Blob,
  onProgress: Follow,
  signal: AbortSignal,
  {
    seconds,
    maxBitrate = 10_000_000,
    maxOutputBytes,
  }: {
    /** A recorder stops a little late. What is after this is left out. */
    seconds?: number;
    maxBitrate?: number;
    maxOutputBytes?: number;
  } = {},
) =>
  convert(
    {
      words: MP4,
      input,
      inputName: "input.webm",
      outputName: "output.mp4",
      type: "video/mp4",
      args: [
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "20",
        "-maxrate",
        `${maxBitrate}`,
        "-bufsize",
        `${2 * maxBitrate}`,
        "-pix_fmt",
        "yuv420p",
        // Recorder WebM uses millisecond timestamps. Without an explicit
        // output rate, FFmpeg can duplicate frames to its inferred 1000fps.
        "-r",
        "30",
        ...(seconds ? ["-t", seconds.toFixed(3)] : []),
        ...AAC,
      ],
      maxOutputBytes,
    },
    onProgress,
    signal,
  );

/** Turns a WebM with nothing but sound into AAC. */
export const toAac = (input: Blob, onProgress: Follow, signal: AbortSignal) =>
  convert(
    {
      words: MP4,
      input,
      inputName: "input.webm",
      outputName: "output.m4a",
      type: "audio/mp4",
      // Encoders put a few milliseconds in front of the sound. They are left
      // out, and the rest has to start at zero instead of where they ended.
      args: ["-map", "0:a:0", "-af", "asetpts=PTS-STARTPTS", ...AAC],
    },
    onProgress,
    signal,
  );

/** What players show while a sound is heard. */
export type SoundTags = {
  title: string;
  artist?: string;
  /** A JPEG or PNG file. */
  cover?: Blob;
};
/** Turns a WAV of any length into a small file. */
export const fromWav = (
  input: Blob,
  {
    format,
    sides,
    tags: { title, artist, cover },
    maxOutputBytes,
  }: {
    format: Exclude<SoundFormat, "wav">;
    /** How many of them are heard. */
    sides: number;
    tags: SoundTags;
    maxOutputBytes: number;
  },
  onProgress: Follow,
  signal: AbortSignal,
) =>
  convert(
    {
      words: { makes: format.toUpperCase(), instead: "WAV" },
      input,
      inputName: "input.wav",
      ...(cover && { beside: { name: "cover", data: cover } }),
      outputName: `output.${format}`,
      type: SOUND_TYPES[format],
      args: [
        ...["-map", "0:a:0"],
        ...(cover ? COVER : []),
        ...["-c:a", format === "mp3" ? "libmp3lame" : "aac"],
        ...["-b:a", `${soundBitrate(format, sides)}`],
        // Many programs cannot read titles in a newer version.
        ...(format === "mp3" ? ["-id3v2_version", "3"] : []),
        ...["-metadata", `title=${title}`],
        ...(artist ? ["-metadata", `artist=${artist}`] : []),
      ],
      maxOutputBytes,
    },
    onProgress,
    signal,
  );

/** What is heard in a file of any kind, for browsers that cannot read it. */
export const toWav = (input: Blob, onProgress: Follow, signal: AbortSignal) =>
  convert(
    {
      words: {
        makes: "sound",
        instead: "A WAV or MP3 file",
        failed:
          "No sound could be read from this file. Save it as WAV, MP3 or M4A, and try again.",
      },
      input,
      inputName: "input",
      outputName: "output.wav",
      type: "audio/wav",
      args: [
        ...["-map", "0:a:0", "-c:a", "pcm_s16le", "-ar", "48000"],
        // Longer ones need another header.
        ...["-rf64", "auto"],
      ],
      maxOutputBytes: 2 ** 31 - 1,
    },
    onProgress,
    signal,
  );

async function convert(
  { words, input, inputName, beside, outputName, args, type, ...task }: Task,
  onProgress: Follow,
  signal: AbortSignal,
): Promise<Blob> {
  const { makes, instead, failed } = words;
  const { maxOutputBytes = 300 * 1024 * 1024 } = task;
  if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes <= 0)
    throw new Error(
      `${makes} output limit must be a positive whole byte count.`,
    );
  const files = [{ name: inputName, data: input }, ...(beside ? [beside] : [])];
  const written = createBlobFile();
  await withConverter(
    files,
    {
      tool: `The ${makes} converter`,
      instead: `${instead} needs no converter.`,
      stuck:
        failed ??
        `The ${makes} conversion made no progress for 2 minutes. Try a shorter clip or export ${instead}.`,
      signal,
    },
    ({ run }) =>
      run(
        [
          ...files.flatMap(({ name }) => ["-i", pathOf(name)]),
          ...args,
          outputName,
        ],
        {
          async [outputName](write) {
            if (write.position + write.data.byteLength > maxOutputBytes)
              throw new ExportSizeLimitError(
                maxOutputBytes,
                `The converted ${makes} exceeds the ${Math.ceil(maxOutputBytes / (1024 * 1024))} MB output limit. Try a shorter clip${makes === "MP4" ? " or lower resolution" : ""}.`,
              );
            await written.write(write);
          },
        },
        onProgress,
      ),
  ).catch((error: unknown) => {
    if (!(error instanceof CommandError)) throw error;
    throw new Error(
      failed ??
        `${makes} conversion failed. Try a shorter clip or export ${instead}.`,
      { cause: error },
    );
  });
  const output = written.finish(type);
  if (!output.size)
    throw new Error(failed ?? `${makes} conversion produced an empty file.`);
  return type.endsWith("/mp4") ? fastStart(output) : output;
}
