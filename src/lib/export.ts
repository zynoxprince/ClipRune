import { projectForClip } from "./appearance";
import { captionFontText, loadCaptionFont } from "./caption-fonts";
import type { Clip, Project } from "./types";
import { drawFrame } from "./render";
import { cutAt, keptRanges, outputDuration, outputTimeAt } from "./cuts";
import {
  exportSize,
  maxExportSeconds,
  type ExportResolution,
  type ExportEngine,
} from "./export-settings";
import { waitForMediaEvent, abortableMediaTask } from "./media-wait";
import fixWebmDuration from "fix-webm-duration";
import {
  boundedExportBytes,
  CAPTURE_MAX_OUTPUT_BYTES,
  ExportSizeLimitError,
} from "./export-budget";
export function chooseRecordingMime(
  format: "mp4" | "webm",
  supported: (mime: string) => boolean,
): string | undefined {
  const webm = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  const candidates =
    format === "mp4"
      ? [
          "video/mp4;codecs=avc1.42E028,mp4a.40.2",
          "video/mp4;codecs=avc1,mp4a.40.2",
          ...webm,
        ]
      : webm;
  return candidates.find(supported);
}
export async function exportClip(
  baseProject: Project,
  clip: Clip,
  sourceUrl: string | undefined,
  onProgress: (n: number) => void,
  signal: AbortSignal,
  format: "mp4" | "webm" = "mp4",
  onStage?: (stage: string) => void,
  resolution: ExportResolution = 720,
  sourceBlob?: Blob,
  engine: ExportEngine = "auto",
  options: { maxOutputBytes?: number } = {},
): Promise<{ blob: Blob; extension: string; width: number; height: number }> {
  const project = projectForClip(baseProject, clip);
  signal.throwIfAborted();
  const captureLimit = boundedExportBytes(
    options.maxOutputBytes,
    CAPTURE_MAX_OUTPUT_BYTES,
  );
  if (
    !Number.isFinite(clip.start) ||
    !Number.isFinite(clip.end) ||
    clip.start < 0 ||
    clip.end <= clip.start ||
    clip.end > project.duration + 0.1
  )
    throw new Error("Choose a valid clip range before exporting.");
  const kept = keptRanges(clip);
  const outDuration = outputDuration(clip);
  if (!kept.length || outDuration < 0.2)
    throw new Error("These cuts remove the whole clip. Restore some footage.");
  if (outDuration > maxExportSeconds(resolution))
    throw new Error(
      `Export up to ${maxExportSeconds(resolution) / 60} minutes at ${resolution}p. Shorten this clip to keep memory use manageable.`,
    );
  if (!sourceUrl && !project.demo)
    throw new Error("Reattach the source video before exporting.");
  const { width, height } = exportSize(project.aspect, resolution);
  // A canvas never waits for fonts, so have the caption face ready first.
  await loadCaptionFont(project.captionFont, captionFontText(project, clip));
  signal.throwIfAborted();
  if (engine === "auto" && sourceBlob && !project.demo) {
    const { exportWithWebCodecs, WEBCODECS_MAX_OUTPUT_BYTES } =
      await import("./export-webcodecs");
    signal.throwIfAborted();
    // Each kept range is encoded on its own, then joined without re-encoding.
    const pieces: Blob[] = [];
    let result: Awaited<ReturnType<typeof exportWithWebCodecs>> = null;
    for (let index = 0; index < kept.length; index++) {
      const [pieceStart, pieceEnd] = kept[index];
      if (kept.length > 1)
        onStage?.(`Encoding part ${index + 1} of ${kept.length}`);
      result = await exportWithWebCodecs({
        sourceBlob,
        sourceDuration: project.duration,
        start: pieceStart,
        end: pieceEnd,
        width,
        height,
        format,
        videoBitrate: resolution === 1080 ? 10_000_000 : 6_000_000,
        signal,
        maxOutputBytes: options.maxOutputBytes,
        // Keep room for audio conversion until the actual encoder choice is known.
        onProgress: (value) =>
          onProgress(
            ((index + value) / kept.length) * (format === "mp4" ? 0.8 : 1),
          ),
        onStage: kept.length > 1 ? undefined : onStage,
        renderFrame: (context, source, sourceTime, frameWidth, frameHeight) =>
          drawFrame(
            context,
            source,
            project,
            sourceTime,
            frameWidth,
            frameHeight,
            clip,
          ),
      });
      if (!result) break;
      pieces.push(result.blob);
    }
    if (result && kept.length > 1) {
      onStage?.("Joining the parts");
      const { concatSegments } = await import("./concat-media");
      result = {
        ...result,
        blob: await concatSegments(
          pieces,
          kept.map(([a, b]) => b - a),
          format,
          signal,
          boundedExportBytes(
            options.maxOutputBytes,
            WEBCODECS_MAX_OUTPUT_BYTES,
          ),
        ),
      };
    }
    if (result) {
      let blob = result.blob;
      signal.throwIfAborted();
      if (result.requiresAudioConversion) {
        onStage?.("Converting audio to AAC on your device");
        const { toMp4 } = await import("./transcode");
        signal.throwIfAborted();
        blob = await toMp4(
          blob,
          (value) => onProgress(0.8 + value * 0.2),
          signal,
          {
            copyVideo: true,
            maxOutputBytes: boundedExportBytes(
              options.maxOutputBytes,
              WEBCODECS_MAX_OUTPUT_BYTES,
            ),
          },
        );
      }
      signal.throwIfAborted();
      onProgress(1);
      return {
        blob,
        extension: result.extension,
        width: result.width,
        height: result.height,
      };
    }
    signal.throwIfAborted();
    onStage?.("Using compatibility recording");
  }
  if (typeof MediaRecorder === "undefined")
    throw new Error(
      "Video export needs a browser with MediaRecorder support. Try the latest Chrome or Edge.",
    );
  const mime = chooseRecordingMime(format, (m) =>
    MediaRecorder.isTypeSupported(m),
  );
  if (!mime)
    throw new Error(
      format === "webm"
        ? "This browser cannot export WebM. Try MP4 or use Chrome or Edge."
        : "This browser does not support video recording. Try Chrome or Edge.",
    );
  const needsConversion = format === "mp4" && !mime.startsWith("video/mp4");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable.");
  let video: HTMLVideoElement | null = null;
  let audio: AudioContext | undefined;
  let stream: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  let frame = 0;
  let abort: (() => void) | undefined;
  let monitor: ReturnType<typeof setInterval> | undefined;
  let onVisibility: (() => void) | undefined;
  let recordingError: Error | undefined;
  try {
    if (sourceUrl) {
      video = document.createElement("video");
      video.playsInline = true;
      video.preload = "auto";
      const media = video;
      await waitForMediaEvent(media, "loadeddata", signal, 20000, () => {
        media.src = sourceUrl;
      });
      if (clip.start > 0)
        await waitForMediaEvent(media, "seeked", signal, 10000, () => {
          media.currentTime = clip.start;
        });
    }
    if (signal.aborted)
      throw new DOMException("Export cancelled", "AbortError");
    drawFrame(ctx, video, project, clip.start, width, height, clip);
    stream = canvas.captureStream(30);
    if (video) {
      audio = new AudioContext();
      const source = audio.createMediaElementSource(video);
      const destination = audio.createMediaStreamDestination();
      source.connect(destination);
      for (const track of destination.stream.getAudioTracks())
        stream.addTrack(track);
      await abortableMediaTask(audio.resume(), signal);
    }
    recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: resolution === 1080 ? 10000000 : 6000000,
      audioBitsPerSecond: 192000,
    });
    const chunks: Blob[] = [];
    let recordedBytes = 0;
    const result = new Promise<Blob>((resolve, reject) => {
      recorder!.ondataavailable = (e) => {
        if (e.data.size) {
          recordedBytes += e.data.size;
          if (recordedBytes > captureLimit) {
            recordingError = new ExportSizeLimitError(
              captureLimit,
              `This export exceeded the ${Math.ceil(captureLimit / (1024 * 1024))} MiB capture limit. Try a shorter clip or 720p resolution.`,
            );
            if (recorder?.state === "recording") recorder.stop();
          } else chunks.push(e.data);
        }
      };
      recorder!.onstop = () =>
        recordingError
          ? reject(recordingError)
          : signal.aborted
            ? reject(new DOMException("Export cancelled", "AbortError"))
            : resolve(new Blob(chunks, { type: mime }));
      recorder!.onerror = () =>
        reject(new Error("The browser could not finish recording."));
    });
    // A playback failure can happen before we await the recorder result.
    void result.catch(() => {});
    abort = () => {
      if (recorder?.state !== "inactive") recorder?.stop();
    };
    signal.addEventListener("abort", abort, { once: true });
    onStage?.("Rendering your clip");
    recorder.start(1000);
    const started = performance.now();
    let lastMediaTime = clip.start;
    let lastMovement = started;
    const failRecording = (message: string) => {
      recordingError = new Error(message);
      video?.pause();
      if (recorder?.state !== "inactive") recorder?.stop();
    };
    onVisibility = () => {
      if (document.visibilityState === "hidden")
        failRecording(
          "Export stopped because this tab was hidden. Start again and keep the tab visible to avoid missing frames.",
        );
    };
    document.addEventListener("visibilitychange", onVisibility);
    monitor = setInterval(() => {
      if (performance.now() - lastMovement > 20000)
        failRecording(
          "The source video stopped advancing. Try exporting a shorter clip or use a different source encoding.",
        );
    }, 1000);
    if (video) await abortableMediaTask(video.play(), signal);
    const paint = () => {
      const time = video
        ? video.currentTime
        : clip.start + (performance.now() - started) / 1000;
      // Skip removed ranges: seek over them and keep the last drawn frame.
      const skipped = cutAt(clip, time);
      if (skipped && video) {
        video.currentTime = skipped.end;
        if (!signal.aborted) frame = requestAnimationFrame(paint);
        return;
      }
      if (time > lastMediaTime) {
        lastMediaTime = time;
        lastMovement = performance.now();
      }
      drawFrame(ctx, video, project, time, width, height, clip);
      onProgress(
        Math.min(1, outputTimeAt(clip, time) / outDuration) *
          (needsConversion ? 0.75 : 1),
      );
      if (time >= clip.end || video?.ended) {
        if (recorder?.state === "recording") recorder.stop();
        return;
      }
      if (!signal.aborted) frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);
    let blob = await result;
    clearInterval(monitor);
    document.removeEventListener("visibilitychange", onVisibility);
    cancelAnimationFrame(frame);
    signal.removeEventListener("abort", abort);
    // Stop capture resources before conversion to reduce memory and CPU use.
    video?.pause();
    stream.getTracks().forEach((track) => track.stop());
    if (mime.startsWith("video/webm"))
      blob = await fixWebmDuration(blob, outDuration * 1000, {
        logger: false,
      });
    // Fixing container duration can add header bytes beyond the recorder's
    // accepted chunks. Keep the same budget before any conversion copy.
    if (blob.size > captureLimit)
      throw new ExportSizeLimitError(
        captureLimit,
        "This recorded video exceeds the output size limit. Try a shorter clip or 720p resolution.",
      );
    if (needsConversion) {
      onStage?.("Converting to MP4 on your device");
      const { toMp4 } = await import("./transcode");
      blob = await toMp4(blob, (n) => onProgress(0.75 + n * 0.25), signal, {
        maxOutputBytes: captureLimit,
      });
    }
    if (signal.aborted)
      throw new DOMException("Export cancelled", "AbortError");
    onProgress(1);
    return { blob, extension: format, width, height };
  } finally {
    if (monitor) clearInterval(monitor);
    if (onVisibility)
      document.removeEventListener("visibilitychange", onVisibility);
    if (abort) signal.removeEventListener("abort", abort);
    cancelAnimationFrame(frame);
    if (recorder?.state === "recording") recorder.stop();
    video?.pause();
    video?.removeAttribute("src");
    video?.load();
    stream?.getTracks().forEach((track) => track.stop());
    await audio?.close();
  }
}
