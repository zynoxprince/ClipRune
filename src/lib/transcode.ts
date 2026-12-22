import { FFmpeg } from "@/vendor/ffmpeg/index.js";
import { missingTool } from "./connection";
import { ExportSizeLimitError } from "./export-budget";

type Task = {
  input: Blob;
  inputName: string;
  outputName: string;
  /** What to do between reading the input and writing the output. */
  args: string[];
  type: string;
  maxOutputBytes?: number;
};
type Follow = (progress: number) => void;

/** `scripts/prepare-assets.mjs` puts it there, in a folder for each version. */
const CONVERTER = "/ffmpeg/0.12.10/ffmpeg-core";
const LOAD_TIMEOUT_MS = 60_000;
/** Long videos take their time, but there is always something to report. */
const STALL_TIMEOUT_MS = 120_000;
const AAC = ["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"];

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

async function convert(
  { input, inputName, outputName, args, type, ...limits }: Task,
  onProgress: Follow,
  signal: AbortSignal,
): Promise<Blob> {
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
  /** Starts the current deadline over. */
  let stillWorking = () => {};
  // Also handles a worker that stops responding, and keeps cancellation
  // responsive while loading, copying input, or reading its output.
  function phase<T>(
    operation: () => Promise<T>,
    timeout?: number,
    timeoutMessage?: string,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      checkSignal();
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        clearTimeout(timer);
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
        stillWorking = () => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            fail(new Error(timeoutMessage));
            terminate();
          }, timeout);
        };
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
    const maxOutputBytes = limits.maxOutputBytes ?? 300 * 1024 * 1024;
    if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes <= 0)
      throw new Error("MP4 output limit must be a positive whole byte count.");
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
              `${missingTool("The MP4 converter")} WebM needs no converter.`,
            );
          }),
      LOAD_TIMEOUT_MS,
      "The MP4 converter could not load within 60 seconds. Check your connection and try again.",
    );
    checkSignal();
    const inputData = await phase(() => input.arrayBuffer());
    checkSignal();
    await phase(() =>
      ffmpeg.writeFile(inputName, new Uint8Array(inputData), { signal }),
    );
    checkSignal();
    const status = await phase(
      () => ffmpeg.exec(["-i", inputName, ...args, outputName], -1, { signal }),
      STALL_TIMEOUT_MS,
      "The MP4 conversion made no progress for 2 minutes. Try a shorter clip or export WebM.",
    );
    checkSignal();
    if (status !== 0)
      throw new Error(
        "MP4 conversion failed. Try a shorter clip or export WebM.",
      );
    // Release the source in the worker before copying the completed output out.
    await phase(() => ffmpeg.deleteFile(inputName, { signal }));
    checkSignal();
    const data = await phase(() =>
      ffmpeg.readFile(outputName, "binary", { signal }),
    );
    checkSignal();
    if (!(data instanceof Uint8Array))
      throw new Error("MP4 output was not binary.");
    if (!data.byteLength)
      throw new Error("MP4 conversion produced an empty file.");
    if (data.byteLength > maxOutputBytes)
      throw new ExportSizeLimitError(
        maxOutputBytes,
        `The converted MP4 exceeds the ${Math.ceil(maxOutputBytes / (1024 * 1024))} MB output limit. Try a shorter clip or lower resolution.`,
      );
    return new Blob([data as Uint8Array<ArrayBuffer>], { type });
  } catch (error) {
    if (signal.aborted) throw cancelled();
    throw error;
  } finally {
    terminate();
  }
}
