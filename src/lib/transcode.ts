import { FFmpeg } from "@/vendor/ffmpeg/index.js";
import { ExportSizeLimitError } from "./export-budget";

type Mp4Options = {
  copyVideo?: boolean;
  maxOutputBytes?: number;
};

export async function toMp4(
  input: Blob,
  onProgress: (n: number) => void,
  signal: AbortSignal,
  options: Mp4Options = {},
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
  // The worker's own timeout limits FFmpeg execution. This outer deadline also
  // handles a worker that stops responding, and keeps cancellation responsive
  // while loading, copying input, or reading its output.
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
        if (timer !== undefined) clearTimeout(timer);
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
      if (timeout !== undefined)
        timer = setTimeout(() => {
          fail(new Error(timeoutMessage));
          terminate();
        }, timeout);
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
    const maxOutputBytes = options.maxOutputBytes ?? 300 * 1024 * 1024;
    if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes <= 0)
      throw new Error("MP4 output limit must be a positive whole byte count.");
    const inputName = options.copyVideo ? "input.mp4" : "input.webm";
    ffmpeg.on("progress", ({ progress }) =>
      onProgress(Math.max(0, Math.min(1, progress))),
    );
    await phase(
      () =>
        ffmpeg.load(
          {
            coreURL: "/ffmpeg/ffmpeg-core.js",
            wasmURL: "/ffmpeg/ffmpeg-core.wasm",
          },
          { signal },
        ),
      60_000,
      "The MP4 converter could not load within 60 seconds. Check your connection and try again.",
    );
    checkSignal();
    const inputData = await phase(() => input.arrayBuffer());
    checkSignal();
    await phase(() =>
      ffmpeg.writeFile(inputName, new Uint8Array(inputData), { signal }),
    );
    checkSignal();
    const args = [
      "-i",
      inputName,
      ...(options.copyVideo
        ? ["-map", "0:v:0", "-map", "0:a:0", "-c:v", "copy"]
        : [
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            // Recorder WebM uses millisecond timestamps. Without an explicit
            // output rate, FFmpeg can duplicate frames to its inferred 1000fps.
            "-r",
            "30",
          ]),
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-movflags",
      "+faststart",
      "output.mp4",
    ];
    const status = await phase(
      () => ffmpeg.exec(args, 120_000, { signal }),
      120_000,
      "MP4 conversion timed out after 2 minutes. Try a shorter clip or export WebM.",
    );
    checkSignal();
    if (status !== 0)
      throw new Error(
        "MP4 conversion failed or timed out. Try a shorter clip or export WebM.",
      );
    // Release the source in the worker before copying the completed output out.
    await phase(() => ffmpeg.deleteFile(inputName, { signal }));
    checkSignal();
    const data = await phase(() =>
      ffmpeg.readFile("output.mp4", "binary", { signal }),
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
    return new Blob([data as Uint8Array<ArrayBuffer>], { type: "video/mp4" });
  } catch (error) {
    if (signal.aborted) throw cancelled();
    throw error;
  } finally {
    terminate();
  }
}
