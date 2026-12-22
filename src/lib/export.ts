import { projectForClip } from "./appearance";
import { followBrollImages } from "./broll-store";
import { captionFontText, loadCaptionFont } from "./caption-fonts";
import { cutawaysIn } from "./cutaways";
import type { Clip, Project } from "./types";
import { drawFrame } from "./render";
import { cutAt, keptRanges, outputDuration, outputTimeAt } from "./cuts";
import { loadLogo } from "./logo";
import { soundMix } from "./sound-mix";
import type { SoundStage, StagedMix } from "./sound-stage";
import { loadArtwork } from "./artwork";
import { lacksLevels } from "./wave-settings";
import {
  AUDIO_BITRATE,
  exportSize,
  maxExportSeconds,
  recordingBitrate,
  videoBitrate,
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
/** The project with everything known about its sound that this clip needs. */
async function hearSound(
  project: Project,
  source: Blob | undefined,
  signal: AbortSignal,
  onStage?: (stage: string) => void,
): Promise<Project> {
  const { evenLoudness, music, waveform, duration } = project;
  const wave = lacksLevels(project);
  // Music needs to know the voice's level as well, but can do without.
  const level = (evenLoudness || music) && !waveform?.loudness;
  if (!source || !(wave || level)) return project;
  onStage?.(
    project.audioOnly
      ? "Listening to this recording"
      : "Listening to how loud this video is",
  );
  const [{ listen }, { NoAudioError }] = await Promise.all([
    import("./listen"),
    import("./no-audio-error"),
  ]);
  const heard = await listen(source, { duration, signal }).catch(
    (error: unknown) => {
      // There is nothing to measure or to see in a video without sound.
      if (error instanceof NoAudioError) return null;
    },
  );
  signal.throwIfAborted();
  if (heard === null) return project;
  if (evenLoudness && !heard?.loudness)
    throw new Error(
      "The loudness of this video could not be measured. Turn off “Even out loudness” under Sound to export it as recorded.",
    );
  if (wave && !heard?.levels)
    throw new Error(
      "This sound could not be measured, so its wave cannot move. Turn off “Sound wave” under Effects to export without it.",
    );
  return heard ? { ...project, waveform: heard } : project;
}
/** How the finished clip has to sound, with all that takes loaded. */
async function prepareSound(
  project: Project,
  clip: Clip,
  signal: AbortSignal,
  onStage?: (stage: string) => void,
): Promise<StagedMix | undefined> {
  const mix = soundMix(project, clip);
  if (!mix?.music) return mix && { mix };
  onStage?.("Loading your music");
  const { loadMusic } = await import("./music-store");
  const music = await loadMusic(mix.music.choice);
  signal.throwIfAborted();
  return { mix, music };
}
type ExportedClip = {
  blob: Blob;
  extension: string;
  width: number;
  height: number;
};
type ExportTask = [
  project: Project,
  clip: Clip,
  sourceUrl: string | undefined,
  onProgress: (n: number) => void,
  signal: AbortSignal,
  format?: "mp4" | "webm",
  onStage?: (stage: string) => void,
  resolution?: ExportResolution,
  sourceBlob?: Blob,
  engine?: ExportEngine,
  options?: { maxOutputBytes?: number },
];
/** One clip as a finished video file. */
export async function exportClip(...task: ExportTask): Promise<ExportedClip> {
  const [project, clip] = task;
  const pictures = followBrollImages(project.id);
  const cutaways = cutawaysIn(project.broll, clip);
  try {
    return await renderClip((time) => pictures.at(cutaways, time), ...task);
  } finally {
    pictures.release();
  }
}
async function renderClip(
  /** What to wait for before this moment of the source can be drawn. */
  prepareFrame: (time: number) => Promise<void> | undefined,
  ...[
    baseProject,
    clip,
    sourceUrl,
    onProgress,
    signal,
    format = "mp4",
    onStage,
    resolution = 720,
    sourceBlob,
    engine = "auto",
    options = {},
  ]: ExportTask
): Promise<ExportedClip> {
  const styled = projectForClip(baseProject, clip);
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
    clip.end > styled.duration + 0.1
  )
    throw new Error("Choose a valid clip range before exporting.");
  const kept = keptRanges(clip);
  const outDuration = outputDuration(clip);
  if (!kept.length || outDuration < 0.2)
    throw new Error("These cuts remove the whole clip. Restore some footage.");
  if (outDuration > maxExportSeconds(resolution))
    throw new Error(
      `A video can be up to ${maxExportSeconds(resolution) / 60} minutes long at ${resolution}p. Shorten this clip.`,
    );
  if (!sourceUrl && !styled.demo)
    throw new Error(
      styled.audioOnly
        ? "Reattach the recording before exporting."
        : "Reattach the source video before exporting.",
    );
  const { width, height } = exportSize(styled.aspect, resolution);
  // A canvas never waits, so have the caption face and pictures ready first.
  await loadCaptionFont(styled.captionFont, captionFontText(styled, clip));
  await Promise.all([loadLogo(styled.logo), loadArtwork(styled)]);
  signal.throwIfAborted();
  const project = await hearSound(styled, sourceBlob, signal, onStage);
  const sound = await prepareSound(project, clip, signal, onStage);
  if (engine === "auto" && sourceBlob && !project.demo) {
    const { exportWithWebCodecs } = await import("./export-webcodecs");
    signal.throwIfAborted();
    const result = await exportWithWebCodecs({
      sourceBlob,
      sourceDuration: project.duration,
      start: kept[0][0],
      end: kept[kept.length - 1][1],
      parts: kept,
      sound,
      audioOnly: project.audioOnly,
      width,
      height,
      format,
      videoBitrate: videoBitrate(resolution),
      signal,
      maxOutputBytes: options.maxOutputBytes,
      onProgress,
      onStage,
      prepareFrame,
      renderFrame: (
        context,
        source,
        sourceTime,
        frameWidth,
        frameHeight,
        pictureTime,
      ) =>
        drawFrame(
          context,
          source,
          project,
          sourceTime,
          frameWidth,
          frameHeight,
          clip,
          pictureTime,
        ),
    });
    signal.throwIfAborted();
    if (result) return result;
    onStage?.("Using compatibility recording");
  }
  if (outDuration > maxExportSeconds(resolution, "capture"))
    throw new Error(
      `This clip has to be recorded while it plays, which works up to ${maxExportSeconds(resolution, "capture") / 60} minutes at ${resolution}p. Shorten it, or export it with the automatic method in a current Chrome or Edge.`,
    );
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
  let stage: SoundStage | undefined;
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
    await prepareFrame(clip.start);
    drawFrame(ctx, video, project, clip.start, width, height, clip);
    stream = canvas.captureStream(30);
    if (video || sound?.music) {
      audio = new AudioContext();
      const source = video ? audio.createMediaElementSource(video) : undefined;
      const destination = audio.createMediaStreamDestination();
      if (sound) {
        const { createSoundStage } = await import("./sound-stage");
        stage = createSoundStage(audio, destination, source);
        stage.set(sound);
        stage.cue(0);
      } else source?.connect(destination);
      for (const track of destination.stream.getAudioTracks())
        stream.addTrack(track);
      await abortableMediaTask(audio.resume(), signal);
    }
    const bitrate = recordingBitrate(resolution, outDuration, captureLimit);
    recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: bitrate,
      audioBitsPerSecond: AUDIO_BITRATE,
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
            if (recorder && recorder.state !== "inactive") recorder.stop();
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
    // Playback takes a moment to begin, in which the picture would stand still.
    if (video) recorder.pause();
    const started = performance.now();
    /** Seconds of the animated sample that its cuts leave out. */
    let left = 0;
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
      let time = video
        ? video.currentTime
        : clip.start + (performance.now() - started) / 1000 + left;
      const skipped = cutAt(clip, time);
      if (skipped && !video) {
        left += skipped.end - time;
        time = skipped.end;
      }
      if (skipped && video) {
        // The jump over a cut takes a moment that nobody should see or hear.
        if (recorder?.state === "recording") recorder.pause();
        // Music goes on afterwards where it was interrupted.
        const held = sound?.music && audio;
        if (held) void held.suspend();
        const resume = async () => {
          await held?.resume();
          if (signal.aborted) return;
          if (recorder?.state === "paused") recorder.resume();
          frame = requestAnimationFrame(paint);
        };
        video.addEventListener("seeked", resume, { once: true });
        video.currentTime = skipped.end;
        return;
      }
      // It runs now, so this is where the clip begins.
      if (recorder?.state === "paused" && time > clip.start) recorder.resume();
      if (time > lastMediaTime) {
        lastMediaTime = time;
        lastMovement = performance.now();
      }
      const place = outputTimeAt(clip, time);
      stage?.follow(place);
      // Playback does not wait, but pictures are ready long before their turn.
      void prepareFrame(time);
      drawFrame(ctx, video, project, time, width, height, clip);
      onProgress(
        Math.min(1, place / outDuration) * (needsConversion ? 0.75 : 1),
      );
      if (time >= clip.end || video?.ended) {
        if (recorder?.state !== "inactive") recorder?.stop();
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
        seconds: outDuration,
        maxBitrate: bitrate,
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
    if (recorder && recorder.state !== "inactive") recorder.stop();
    video?.pause();
    video?.removeAttribute("src");
    video?.load();
    stream?.getTracks().forEach((track) => track.stop());
    stage?.close();
    await audio?.close();
  }
}
