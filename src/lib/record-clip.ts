import fixWebmDuration from "fix-webm-duration";
import {
  cutoutAt,
  cutoutSoon,
  needsCutouts,
  peopleArea,
} from "./behind-people";
import { cutAt, outputDuration, outputTimeAt, speedOf } from "./cuts";
import type { CutoutPlayer } from "./cutout-player";
import { ExportSizeLimitError } from "./export-budget";
import { FINDING_PEOPLE, RECORDING, WAITING_FOR_TAB } from "./export-stages";
import { createFilmPlayer } from "./film-player";
import {
  AUDIO_BITRATE,
  maxExportSeconds,
  recordingBitrate,
  type ExportResolution,
} from "./export-settings";
import { abortableMediaTask, waitForMediaEvent } from "./media-wait";
import { addsSound } from "./mix-audio";
import { drawFrame } from "./render";
import type { SoundStage, StagedMix } from "./sound-stage";
import type { Clip, Project } from "./types";
import { itsPicture, sendTo } from "./video-moves";
import { tabIsHidden, untilVisible } from "./visible-tab";

const STALL_TIMEOUT_MS = 20_000;
/** Whoever looks closer at a part of a picture needs all of its points. */
const LONGEST_SIDE = 4096;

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

const cancelled = () => new DOMException("Export cancelled", "AbortError");

/**
 * Plays a clip and records what it looks and sounds like, which every browser
 * can do. Nothing is painted in a tab that nobody sees, so it waits meanwhile.
 */
export async function recordClip({
  project,
  clip,
  sourceUrl,
  sound,
  width,
  height,
  format,
  resolution,
  maxBytes,
  prepareFrame,
  onProgress,
  onStage,
  signal,
}: {
  /** With the clip's own appearance, and everything that it needs loaded. */
  project: Project;
  clip: Clip;
  /** Absent for the animated sample. */
  sourceUrl?: string;
  sound?: StagedMix;
  width: number;
  height: number;
  format: "mp4" | "webm";
  resolution: ExportResolution;
  maxBytes: number;
  prepareFrame: (time: number) => Promise<void> | undefined;
  onProgress: (share: number) => void;
  onStage?: (stage: string) => void;
  signal: AbortSignal;
}): Promise<Blob> {
  const duration = outputDuration(clip);
  const speed = speedOf(clip);
  const longest = maxExportSeconds(resolution, "capture");
  if (duration > longest)
    throw new Error(
      `This clip has to be recorded while it plays, which works up to ${longest / 60} minutes at ${resolution}p. Shorten it, or export it with the automatic method in a current Chrome or Edge.`,
    );
  if (typeof MediaRecorder === "undefined")
    throw new Error(
      "Video export needs a browser with MediaRecorder support. Try the latest Chrome or Edge.",
    );
  const mimeType = chooseRecordingMime(format, (mime) =>
    MediaRecorder.isTypeSupported(mime),
  );
  if (!mimeType)
    throw new Error(
      format === "webm"
        ? "This browser cannot export WebM. Try MP4 or use Chrome or Edge."
        : "This browser does not support video recording. Try Chrome or Edge.",
    );
  const needsConversion = format === "mp4" && !mimeType.startsWith("video/mp4");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable.");
  if (tabIsHidden()) {
    onStage?.(WAITING_FOR_TAB);
    await untilVisible(signal);
  }
  /** Videos among the cutaways, which play along. */
  const films = createFilmPlayer(project.id);
  const follow = (time: number, speed: number) =>
    films.follow({ items: project.broll ?? [], clip, time, speed });
  /** Finds people, if anything in the clip has to know about them. */
  let people: CutoutPlayer | undefined;
  /** What has to be known about them at a moment, or right after it. */
  const aboutPeople = (time: number) => ({
    wishes: cutoutSoon(project, clip, time),
    area: peopleArea(project),
  });
  const draw = (time: number, isResting = false) => {
    const cut =
      video &&
      people?.follow(video, {
        ...aboutPeople(time),
        ...{ isThere: true, isResting },
      });
    // What is behind them must not be seen, so rather nothing changes.
    if (people && !cut && cutoutAt(project, clip, time)) return;
    const picture = cut?.picture ?? video ?? null;
    drawFrame(ctx, picture, project, time, width, height, clip, {
      films: films.picture,
      ...cut,
    });
  };
  let failure: Error | undefined;
  const fail = (error: Error) => {
    failure ??= error;
    video?.pause();
    stopRecorder();
  };
  let video: HTMLVideoElement | undefined;
  let audio: AudioContext | undefined;
  let stage: SoundStage | undefined;
  let stream: MediaStream | undefined;
  let recorder: MediaRecorder | undefined;
  let frame = 0;
  let monitor: ReturnType<typeof setInterval> | undefined;
  const stopRecorder = () => {
    if (recorder && recorder.state !== "inactive") recorder.stop();
  };
  let release = () => {};
  try {
    if (sourceUrl) {
      const media = document.createElement("video");
      video = media;
      media.playsInline = true;
      media.preload = "auto";
      await waitForMediaEvent(media, "loadeddata", signal, 20000, () => {
        media.src = sourceUrl;
      });
      media.playbackRate = speed;
      if (clip.start > 0) {
        await waitForMediaEvent(media, "seeked", signal, 10000, () =>
          sendTo(media, clip.start),
        );
        await itsPicture(media);
      }
    }
    if (signal.aborted) throw cancelled();
    await prepareFrame(clip.start);
    follow(clip.start, 0);
    await abortableMediaTask(films.ready(), signal);
    if (video && needsCutouts(project, clip)) {
      onStage?.(FINDING_PEOPLE);
      const { createCutoutPlayer } = await import("./cutout-player");
      people = createCutoutPlayer({
        longest: LONGEST_SIDE,
        onState({ problem }) {
          if (problem) fail(new Error(problem));
        },
      });
      const found = people.ready(video, aboutPeople(clip.start));
      await abortableMediaTask(found, signal, Infinity);
    }
    draw(clip.start, true);
    stream = canvas.captureStream(30);
    if (video || addsSound(sound)) {
      audio = new AudioContext();
      const source = video ? audio.createMediaElementSource(video) : undefined;
      const destination = audio.createMediaStreamDestination();
      if (sound) {
        const [{ createSoundStage }, { loadNoiseRemover }] = await Promise.all([
          import("./sound-stage"),
          import("./noise-node"),
        ]);
        // A file must not start with the noise that it promises to remove.
        if (sound.mix.noise)
          await loadNoiseRemover(audio).catch(() => {
            throw new Error(
              "This browser cannot remove noise while it records. Choose “Keep” for background noise under Sound, or export in a current Chrome or Edge.",
            );
          });
        stage = createSoundStage(audio, destination, source);
        stage.set(sound);
        stage.cue(0);
      } else source?.connect(destination);
      for (const track of destination.stream.getAudioTracks())
        stream.addTrack(track);
      await abortableMediaTask(audio.resume(), signal);
    }
    const bitrate = recordingBitrate(resolution, duration, maxBytes);
    const running = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: bitrate,
      audioBitsPerSecond: AUDIO_BITRATE,
    });
    recorder = running;
    const chunks: Blob[] = [];
    let recordedBytes = 0;
    const result = new Promise<Blob>((resolve, reject) => {
      running.ondataavailable = ({ data }) => {
        if (!data.size) return;
        recordedBytes += data.size;
        if (recordedBytes <= maxBytes) chunks.push(data);
        else
          fail(
            new ExportSizeLimitError(
              maxBytes,
              `This export exceeded the ${Math.ceil(maxBytes / (1024 * 1024))} MiB capture limit. Try a shorter clip or 720p resolution.`,
            ),
          );
      };
      running.onstop = () =>
        failure
          ? reject(failure)
          : signal.aborted
            ? reject(cancelled())
            : resolve(new Blob(chunks, { type: mimeType }));
      running.onerror = () =>
        reject(new Error("The browser could not finish recording."));
    });
    // A playback failure can happen before we await the recorder result.
    void result.catch(() => {});
    // Something that is needed may have ended while the rest got ready.
    if (failure) throw failure;
    signal.addEventListener("abort", stopRecorder, { once: true });
    onStage?.(RECORDING);
    running.start(1000);
    // Playback takes a moment to begin, in which the picture would stand still.
    if (video) running.pause();
    /** The recorder goes on once playback has passed this. */
    let still = clip.start;
    let lastMediaTime = clip.start;
    let lastMovement = performance.now();
    /** For the sample, which has no video: when its clip would have begun. */
    let began = lastMovement;
    let jumping = false;
    let away = false;
    const paintNext = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(paint);
    };
    monitor = setInterval(() => {
      if (!away && performance.now() - lastMovement > STALL_TIMEOUT_MS)
        fail(
          new Error(
            "The source video stopped advancing. Try exporting a shorter clip or use a different source encoding.",
          ),
        );
    }, 1000);

    /** Stands still for as long as the tab is hidden. */
    const waitForTab = async () => {
      if (away || !tabIsHidden()) return;
      away = true;
      const since = performance.now();
      if (running.state === "recording") running.pause();
      onStage?.(WAITING_FOR_TAB);
      try {
        // Somebody may pass through on the way from one tab to another.
        while (tabIsHidden()) {
          films.pause();
          video?.pause();
          still = video?.currentTime ?? still;
          await audio?.suspend();
          await untilVisible(signal);
          await audio?.resume();
          await video?.play();
        }
      } catch {
        if (!signal.aborted)
          fail(new Error("The recording could not go on. Try it once more."));
        return;
      }
      lastMovement = performance.now();
      began += lastMovement - since;
      away = false;
      onStage?.(RECORDING);
      if (!jumping) paintNext();
    };
    if (video) await abortableMediaTask(video.play(), signal);
    document.addEventListener("visibilitychange", waitForTab);
    release = () =>
      document.removeEventListener("visibilitychange", waitForTab);
    void waitForTab();

    const paint = () => {
      if (away || jumping) return;
      let time = video
        ? video.currentTime
        : clip.start + ((performance.now() - began) / 1000) * speed;
      const skipped = cutAt(clip, time);
      if (skipped && !video) {
        began -= ((skipped.end - time) * 1000) / speed;
        time = skipped.end;
      }
      if (skipped && video) {
        const source = video;
        // The jump over a cut takes a moment that nobody should see or hear.
        jumping = true;
        films.pause();
        if (running.state === "recording") running.pause();
        // Music and sounds go on afterwards where they were interrupted.
        const held = addsSound(sound) ? audio : undefined;
        if (held) void held.suspend();
        const land = async () => {
          await itsPicture(source);
          // If nobody can be found anymore, the recording has ended by now.
          await people
            ?.ready(source, aboutPeople(skipped.end))
            .catch(() => undefined);
          if (!away) await held?.resume();
          stage?.landed();
          jumping = false;
          if (away || signal.aborted) return;
          if (running.state === "paused") running.resume();
          paintNext();
        };
        source.addEventListener("seeked", land, { once: true });
        sendTo(source, skipped.end);
        return;
      }
      // It runs now, so this is where the clip begins, or goes on.
      if (running.state === "paused" && time > still) running.resume();
      if (time > lastMediaTime) {
        lastMediaTime = time;
        lastMovement = performance.now();
      }
      const place = outputTimeAt(clip, time);
      stage?.follow(place);
      // Playback does not wait, but pictures are ready long before their turn.
      void prepareFrame(time);
      follow(time, 1);
      draw(time);
      onProgress(Math.min(1, place / duration) * (needsConversion ? 0.75 : 1));
      if (time >= clip.end || video?.ended) stopRecorder();
      else if (!signal.aborted) paintNext();
    };
    paintNext();
    let blob = await result;
    clearInterval(monitor);
    release();
    cancelAnimationFrame(frame);
    signal.removeEventListener("abort", stopRecorder);
    // Stop capture resources before conversion to reduce memory and CPU use.
    video?.pause();
    films.close();
    people?.close();
    stream.getTracks().forEach((track) => track.stop());
    if (mimeType.startsWith("video/webm"))
      blob = await fixWebmDuration(blob, duration * 1000, { logger: false });
    // Fixing container duration can add header bytes beyond the recorder's
    // accepted chunks. Keep the same budget before any conversion copy.
    if (blob.size > maxBytes)
      throw new ExportSizeLimitError(
        maxBytes,
        "This recorded video exceeds the output size limit. Try a shorter clip or 720p resolution.",
      );
    if (needsConversion) {
      onStage?.("Converting to MP4 on your device");
      const { toMp4 } = await import("./transcode");
      blob = await toMp4(
        blob,
        (share) => onProgress(0.75 + share * 0.25),
        signal,
        { seconds: duration, maxBitrate: bitrate, maxOutputBytes: maxBytes },
      );
    }
    if (signal.aborted) throw cancelled();
    onProgress(1);
    return blob;
  } finally {
    clearInterval(monitor);
    release();
    signal.removeEventListener("abort", stopRecorder);
    cancelAnimationFrame(frame);
    stopRecorder();
    video?.pause();
    video?.removeAttribute("src");
    video?.load();
    stream?.getTracks().forEach((track) => track.stop());
    stage?.close();
    films.close();
    people?.close();
    await audio?.close();
  }
}
