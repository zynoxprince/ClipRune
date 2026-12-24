import { FFFSType, FFmpeg } from "@/vendor/ffmpeg/index.js";
import { missingTool } from "./connection";
import { ExportSizeLimitError } from "./export-budget";
import { soundBitrate, SOUND_TYPES, type SoundFormat } from "./export-settings";
import { createWatchdog } from "./watchdog";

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
  /** Reads it piece by piece, instead of keeping a copy of it in memory. */
  isLarge?: boolean;
  /** Another file that the result needs. */
  beside?: { name: string; file: Blob };
  outputName: string;
  /** What to do between reading the input and writing the output. */
  args: string[];
  type: string;
  maxOutputBytes?: number;
};
const MP4: Words = { makes: "MP4", instead: "WebM" };
type Follow = (progress: number) => void;

/** `scripts/prepare-assets.mjs` puts it there, in a folder for each version. */
const CONVERTER = "/ffmpeg/0.12.10/ffmpeg-core";
/** Where it finds a file that it reads piece by piece. */
const FOLDER = "/source";
const LOAD_TIMEOUT_MS = 60_000;
/** Long videos take their time, but there is always something to report. */
const STALL_TIMEOUT_MS = 120_000;
const AAC = ["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"];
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
      isLarge: true,
      ...(cover && { beside: { name: "cover", file: cover } }),
      outputName: `output.${format}`,
      type: SOUND_TYPES[format],
      args: [
        ...["-map", "0:a:0"],
        ...(cover ? COVER : []),
        ...["-c:a", format === "mp3" ? "libmp3lame" : "aac"],
        ...["-b:a", `${soundBitrate(format, sides)}`],
        ...(format === "mp3"
          ? // Many programs cannot read titles in a newer version.
            ["-id3v2_version", "3"]
          : ["-movflags", "+faststart"]),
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
      isLarge: true,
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
  { words: { makes, instead, failed }, input, inputName, ...task }: Task,
  onProgress: Follow,
  signal: AbortSignal,
): Promise<Blob> {
  const { isLarge, beside, outputName, args, type } = task;
  const ffmpeg = new FFmpeg();
  let terminated = false;
  const terminate = () => {
    if (!terminated) {
      terminated = true;
      ffmpeg.terminate();
    }
  };
  const cancelled = () => new DOMException("Export cancelled", "AbortError");
  const checkSignal = () => {
    if (signal.aborted) throw cancelled();
  };
  const failure = (reason: string) => new Error(failed ?? reason);
  /** Starts the current deadline over. */
  let stillWorking = () => {};
  // Also handles a worker that stops responding, and keeps cancellation
  // responsive while loading, copying input, or reading its output.
  function phase<T>(
    operation: () => Promise<T>,
    timeout?: number,
    late?: Error,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      checkSignal();
      let settled = false;
      const watchdog = createWatchdog(() => {
        fail(late);
        terminate();
      });
      const cleanup = () => {
        watchdog.stop();
        stillWorking = () => {};
        signal.removeEventListener("abort", abort);
      };
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };
      const abort = () => {
        fail(cancelled());
        terminate();
      };
      signal.addEventListener("abort", abort, { once: true });
      if (timeout !== undefined) {
        stillWorking = () => watchdog.expect(timeout);
        stillWorking();
      }
      try {
        operation().then((result) => {
          if (settled) return;
          if (signal.aborted) {
            abort();
            return;
          }
          settled = true;
          cleanup();
          resolve(result);
        }, fail);
      } catch (error) {
        fail(error);
      }
    });
  }
  try {
    checkSignal();
    const { maxOutputBytes = 300 * 1024 * 1024 } = task;
    if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes <= 0)
      throw new Error(
        `${makes} output limit must be a positive whole byte count.`,
      );
    ffmpeg.on("progress", ({ progress }) => {
      stillWorking();
      onProgress(Math.max(0, Math.min(1, progress)));
    });
    await phase(
      () =>
        ffmpeg
          .load(
            {
              coreURL: `${CONVERTER}.js`,
              wasmURL: `${CONVERTER}.wasm`,
            },
            { signal },
          )
          .catch(() => {
            // It only says which file it was.
            throw new Error(
              `${missingTool(`The ${makes} converter`)} ${instead} needs no converter.`,
            );
          }),
      LOAD_TIMEOUT_MS,
      new Error(
        `The ${makes} converter could not load within 60 seconds. Check your connection and try again.`,
      ),
    );
    checkSignal();
    const copy = async (name: string, file: Blob) => {
      const data = await phase(() => file.arrayBuffer());
      checkSignal();
      await phase(() =>
        ffmpeg.writeFile(name, new Uint8Array(data), { signal }),
      );
      checkSignal();
    };
    if (isLarge) {
      const blobs = [{ name: inputName, data: input }];
      await phase(() => ffmpeg.createDir(FOLDER, { signal }));
      await phase(() => ffmpeg.mount(FFFSType.WORKERFS, { blobs }, FOLDER));
      checkSignal();
    } else await copy(inputName, input);
    if (beside) await copy(beside.name, beside.file);
    const inputs = [
      isLarge ? `${FOLDER}/${inputName}` : inputName,
      ...(beside ? [beside.name] : []),
    ].flatMap((name) => ["-i", name]);
    const status = await phase(
      () => ffmpeg.exec([...inputs, ...args, outputName], -1, { signal }),
      STALL_TIMEOUT_MS,
      failure(
        `The ${makes} conversion made no progress for 2 minutes. Try a shorter clip or export ${instead}.`,
      ),
    );
    checkSignal();
    if (status !== 0)
      throw failure(
        `${makes} conversion failed. Try a shorter clip or export ${instead}.`,
      );
    // Release the source in the worker before copying the completed output out.
    if (!isLarge) await phase(() => ffmpeg.deleteFile(inputName, { signal }));
    checkSignal();
    const data = await phase(() =>
      ffmpeg.readFile(outputName, "binary", { signal }),
    );
    checkSignal();
    if (!(data instanceof Uint8Array))
      throw failure(`${makes} output was not binary.`);
    if (!data.byteLength)
      throw failure(`${makes} conversion produced an empty file.`);
    if (data.byteLength > maxOutputBytes)
      throw new ExportSizeLimitError(
        maxOutputBytes,
        `The converted ${makes} exceeds the ${Math.ceil(maxOutputBytes / (1024 * 1024))} MB output limit. Try a shorter clip${makes === "MP4" ? " or lower resolution" : ""}.`,
      );
    return new Blob([data as Uint8Array<ArrayBuffer>], { type });
  } catch (error) {
    if (signal.aborted) throw cancelled();
    throw error;
  } finally {
    terminate();
  }
}
