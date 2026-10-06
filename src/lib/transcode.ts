import { FFmpeg } from "@ffmpeg/ffmpeg";
export async function toMp4(
  input: Blob,
  onProgress: (n: number) => void,
  signal: AbortSignal,
): Promise<Blob> {
  const ffmpeg = new FFmpeg();
  const abort = () => ffmpeg.terminate();
  signal.addEventListener("abort", abort, { once: true });
  try {
    if (signal.aborted)
      throw new DOMException("Export cancelled", "AbortError");
    ffmpeg.on("progress", ({ progress }) =>
      onProgress(Math.max(0, Math.min(1, progress))),
    );
    await ffmpeg.load({
      coreURL: "/ffmpeg/ffmpeg-core.js",
      wasmURL: "/ffmpeg/ffmpeg-core.wasm",
    });
    if (signal.aborted)
      throw new DOMException("Export cancelled", "AbortError");
    await ffmpeg.writeFile(
      "input.webm",
      new Uint8Array(await input.arrayBuffer()),
    );
    const status = await ffmpeg.exec([
      "-i",
      "input.webm",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      "20",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-movflags",
      "+faststart",
      "output.mp4",
    ]);
    if (status !== 0)
      throw new Error(
        "MP4 conversion could not finish. Try a shorter clip or export WebM.",
      );
    const data = await ffmpeg.readFile("output.mp4");
    if (typeof data === "string") throw new Error("MP4 output was not binary.");
    return new Blob([new Uint8Array(data)], { type: "video/mp4" });
  } catch (error) {
    if (signal.aborted)
      throw new DOMException("Export cancelled", "AbortError");
    throw error;
  } finally {
    signal.removeEventListener("abort", abort);
    ffmpeg.terminate();
  }
}
