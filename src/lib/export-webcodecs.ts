import type { Input, Output, VideoCodec, VideoSample } from "mediabunny";
import type { AacSound, SoundTrack } from "./aac-sound";
import { openAudioReader, type AudioReader } from "./audio-reader";
import { createBlobFile } from "./blob-file";
import type { NativeAudioSource } from "./native-audio-source";
import { createWindowedAudioPump } from "./export-audio-pump";
import { boundedExportBytes, ExportSizeLimitError } from "./export-budget";
import { AUDIO_BITRATE } from "./export-settings";
import { fastStart } from "./fast-start";
import { fileSize } from "./file-size";
import { finishedSound, type LoadedMix } from "./mix-audio";
import { untaggedColorSpace } from "./source-color";
import { splicedDuration, splicedFrameTimes, type KeptParts } from "./splice";

/** Many programs count positions in a file with 31 bits. */
export const WEBCODECS_MAX_OUTPUT_BYTES = 2 * 1024 ** 3 - 1;
const MAX_SOURCE_PIXELS = 4096 * 2160;
const STALL_TIMEOUT_MS = 20_000;
const FRAME_RATE = 30;
/** Rounding must not show the frame before the one that starts right now. */
const LOOK_AHEAD = 0.0005;
/** Share of the work when the sound has to be converted before the rest. */
const SOUND_FIRST = 0.1;

export type WebCodecsExportOptions = {
  sourceBlob: Blob;
  sourceDuration: number;
  start: number;
  end: number;
  /** What to keep between start and end, when something is cut out of it. */
  parts?: KeptParts;
  /** How to change the sound; without this it stays as recorded. */
  sound?: LoadedMix;
  width: number;
  height: number;
  format: "mp4" | "webm";
  videoBitrate: number;
  signal: AbortSignal;
  maxOutputBytes?: number;
  onProgress: (progress: number) => void;
  onStage?: (stage: string) => void;
  /** Returns what to wait for before this moment can be drawn, if anything. */
  prepareFrame?: (sourceTime: number) => Promise<void> | undefined;
  renderFrame: (
    context: CanvasRenderingContext2D,
    source: HTMLCanvasElement,
    sourceTime: number,
    width: number,
    height: number,
    /** When this picture begins in the source, which can be a bit earlier. */
    pictureTime: number,
  ) => void;
};

export type WebCodecsExportResult = {
  blob: Blob;
  extension: "mp4" | "webm";
  width: number;
  height: number;
};

function cancelled() {
  return new DOMException("Export cancelled", "AbortError");
}

/**
 * Returns null only when native export is unsupported during preflight. Once
 * encoding starts, failures are surfaced instead of silently retrying an export.
 * No playback clock or MediaRecorder is used by this path.
 */
export async function exportWithWebCodecs(
  options: WebCodecsExportOptions,
): Promise<WebCodecsExportResult | null> {
  const {
    sourceBlob,
    sourceDuration,
    start,
    end,
    width,
    height,
    format,
    videoBitrate,
    signal,
    onProgress,
    onStage,
    prepareFrame,
    renderFrame,
  } = options;
  const parts: KeptParts = options.parts ?? [[start, end]];
  const duration = splicedDuration(parts);
  if (signal.aborted) throw cancelled();
  const maxOutputBytes = boundedExportBytes(
    options.maxOutputBytes,
    WEBCODECS_MAX_OUTPUT_BYTES,
  );
  const outputTooLarge = () =>
    new ExportSizeLimitError(
      maxOutputBytes,
      `This video would get larger than the ${fileSize(maxOutputBytes)} that are possible here. Shorten the clip or choose 720p resolution.`,
    );
  if (
    !Number.isFinite(start) ||
    start < 0 ||
    !Number.isFinite(end) ||
    end <= start ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width % 2 !== 0 ||
    height % 2 !== 0 ||
    width * height > MAX_SOURCE_PIXELS ||
    !Number.isFinite(videoBitrate) ||
    videoBitrate <= 0
  )
    throw new Error(
      "Choose a valid clip range and export size before exporting.",
    );
  if (
    typeof document === "undefined" ||
    typeof VideoEncoder === "undefined" ||
    typeof VideoDecoder === "undefined"
  )
    return null;

  let input: Input | undefined;
  let output: Output | undefined;
  let nativeAudio: NativeAudioSource | undefined;
  let soundFile: Output | undefined;
  let aac: AacSound | undefined;
  let audioPump: ReturnType<typeof createWindowedAudioPump> | undefined;
  const nativeAudioController = new AbortController();
  let sourceCanvas: HTMLCanvasElement | undefined;
  let canvas: HTMLCanvasElement | undefined;
  let stopReason: Error | undefined;
  let stallTimer: ReturnType<typeof setTimeout> | undefined;
  let rejectInterruption: (error: Error) => void = () => {};
  const interruption = new Promise<never>((_, reject) => {
    rejectInterruption = reject;
  });
  // Cancellation may happen while an async library operation is still pending.
  // Keep a handler attached even before the race is installed.
  void interruption.catch(() => {});

  function release() {
    nativeAudioController.abort(stopReason ?? cancelled());
    audioPump?.cancel(stopReason ?? cancelled());
    nativeAudio?.dispose();
    aac?.dispose();
    if (input && !input.disposed) input.dispose();
    for (const file of [soundFile, output])
      if (file && file.state !== "finalized" && file.state !== "finalizing")
        void file.cancel().catch(() => {});
  }
  function stop(error: Error) {
    if (stopReason) return;
    stopReason = error;
    rejectInterruption(error);
    release();
  }
  function checkRunning() {
    if (stopReason) throw stopReason;
    if (signal.aborted) throw cancelled();
  }
  function touch() {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(
      () =>
        stop(
          new Error(
            "The browser encoder stopped responding. Try a shorter clip or a different source encoding.",
          ),
        ),
      STALL_TIMEOUT_MS,
    );
  }
  const onAbort = () => stop(cancelled());
  signal.addEventListener("abort", onAbort, { once: true });
  if (signal.aborted) onAbort();
  touch();

  async function run(): Promise<WebCodecsExportResult | null> {
    const bunny = await import("mediabunny");
    checkRunning();
    onStage?.("Checking browser encoders");
    const videoQuality = new bunny.Quality({ bitrate: videoBitrate });
    const audioQuality = new bunny.Quality({ bitrate: AUDIO_BITRATE });
    const candidates: VideoCodec[] =
      format === "mp4" ? ["avc"] : ["vp9", "vp8"];
    let videoCodec: VideoCodec | undefined;
    for (const codec of candidates) {
      const supported = await bunny.canEncodeVideo(codec, {
        width,
        height,
        frameRate: FRAME_RATE,
        quality: videoQuality,
      });
      checkRunning();
      if (supported) {
        videoCodec = codec;
        break;
      }
    }
    if (!videoCodec) return null;

    input = new bunny.Input({
      source: new bunny.BlobSource(sourceBlob, {
        maxCacheSize: 8 * 1024 * 1024,
      }),
      // An uploaded file must never cause playlist URLs to be fetched.
      formats: bunny.ALL_FORMATS.filter((candidate) => candidate !== bunny.HLS),
    });
    const readable = await input.canRead();
    checkRunning();
    if (!readable) return null;
    const [videoTrack, audioTrack] = await Promise.all([
      input.getPrimaryVideoTrack(),
      input.getPrimaryAudioTrack(),
    ]);
    checkRunning();
    if (!videoTrack) return null;
    const videoDecodable = await videoTrack.canDecode();
    checkRunning();
    if (!videoDecodable) return null;
    const [sourceWidth, sourceHeight, firstVideoTimestamp] = await Promise.all([
      videoTrack.getDisplayWidth(),
      videoTrack.getDisplayHeight(),
      videoTrack.getFirstTimestamp(),
    ]);
    checkRunning();
    if (
      sourceWidth * sourceHeight > MAX_SOURCE_PIXELS ||
      !Number.isFinite(firstVideoTimestamp)
    )
      return null;
    const [decoderConfig, codedHeight] = await Promise.all([
      videoTrack.getDecoderConfig(),
      videoTrack.getCodedHeight(),
    ]);
    checkRunning();
    const colorSpace =
      decoderConfig && untaggedColorSpace(decoderConfig, codedHeight);
    // Sinks read their decoder settings from the track itself.
    if (colorSpace)
      videoTrack.getDecoderConfig = async () => ({
        ...decoderConfig,
        colorSpace,
      });
    if (
      (audioTrack || options.sound?.music) &&
      (typeof AudioEncoder === "undefined" ||
        typeof AudioDecoder === "undefined")
    )
      return null;
    const audioDecodable = !audioTrack || (await audioTrack.canDecode());
    checkRunning();
    if (!audioDecodable) return null;

    // This reader also knows what an MP4 edit list leaves out of the sound. It
    // has a 500 MiB safety cap; bigger sources use the general one.
    if (
      audioTrack &&
      sourceBlob.size <= 500 * 1024 * 1024 &&
      (await audioTrack.getCodec()) === "aac"
    ) {
      checkRunning();
      const { openNativeAudioSource, NativeAudioUnsupportedError } =
        await import("./native-audio-source");
      checkRunning();
      try {
        nativeAudio = await openNativeAudioSource(sourceBlob, {
          duration: sourceDuration,
          signal: nativeAudioController.signal,
          maxSourceBytes: 500 * 1024 * 1024,
          maxDurationSeconds: 86_400,
        });
      } catch (error) {
        // Unknown codec/container configurations use the general reader. Invalid
        // presentation timing is terminal: recording is not a reliable repair
        // for unsupported MP4 edit lists.
        if (!(error instanceof NativeAudioUnsupportedError)) throw error;
      }
      if (stopReason || signal.aborted) release();
      checkRunning();
    }
    const recorded =
      nativeAudio ??
      (audioTrack ? await openAudioReader(audioTrack) : undefined);
    checkRunning();
    const sound = finishedSound(recorded, parts, options.sound);
    const audioCodec = format === "mp4" ? "aac" : "opus";
    let requiresAudioConversion = false;
    if (sound) {
      // Readers also tell what a source was encoded with. That is not a wish.
      const { sampleRate, numberOfChannels } = sound.metadata;
      const audioConfig = {
        sampleRate,
        numberOfChannels,
        quality: audioQuality,
      };
      const audioEncodable = await bunny.canEncodeAudio(
        audioCodec,
        audioConfig,
      );
      checkRunning();
      if (!audioEncodable) {
        if (format !== "mp4") return null;
        const opusEncodable = await bunny.canEncodeAudio("opus", audioConfig);
        checkRunning();
        if (!opusEncodable) return null;
        requiresAudioConversion = true;
      }
    }

    canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    sourceCanvas = document.createElement("canvas");
    const sourceContext = sourceCanvas.getContext("2d");
    if (!context || !sourceContext) throw new Error("Canvas is unavailable.");
    const file = createBlobFile();
    const target = new bunny.StreamTarget(file.stream(), { chunked: true });
    target.on("write", ({ end: byteEnd }) => {
      if (byteEnd > maxOutputBytes) stop(outputTooLarge());
    });
    output = new bunny.Output({
      format:
        format === "mp4"
          ? // The index moves to the front afterwards, without copying the rest.
            new bunny.Mp4OutputFormat({ fastStart: false })
          : new bunny.WebMOutputFormat(),
      target,
    });

    let progress = 0;
    /** Follows a part of the work, from one share of all of it to another. */
    const follow = (from: number, to: number) => (share: number) => {
      checkRunning();
      progress = Math.max(
        progress,
        Math.min(0.98, (from + (to - from) * share) * 0.98),
      );
      onProgress(progress);
    };
    /** Encodes sound into a file, as far as that is needed at a time. */
    const encodeSound = (
      source: AudioReader,
      into: Output,
      codec: "aac" | "opus",
      onShare: (share: number) => void,
    ): SoundTrack => {
      const track = new bunny.AudioSampleSource({
        codec,
        quality: audioQuality,
      });
      into.addAudioTrack(track);
      const pump = createWindowedAudioPump({
        source,
        startTime: 0,
        endTime: duration,
        signal,
        makeSample(chunk, timestamp) {
          const data = new Float32Array(
            chunk.numberOfFrames * chunk.numberOfChannels,
          );
          for (let channel = 0; channel < chunk.numberOfChannels; channel++)
            data.set(chunk.planes[channel], channel * chunk.numberOfFrames);
          return new bunny.AudioSample({
            data,
            format: "f32-planar",
            sampleRate: chunk.sampleRate,
            numberOfChannels: chunk.numberOfChannels,
            timestamp,
          });
        },
        addSample: (sample) => track.add(sample),
        onProgress: onShare,
        onActivity: touch,
      });
      audioPump = pump;
      return {
        advanceUntil: (until) => pump.advanceUntil(until),
        async finish() {
          await pump.finish();
          checkRunning();
          track.close();
        },
      };
    };
    /**
     * Gives the video a sound in AAC although this browser cannot encode it.
     * That comes first, so that the video only has to be written once.
     */
    const convertSound = async (
      source: AudioReader,
      onShare: (share: number) => void,
    ): Promise<SoundTrack> => {
      onStage?.("Converting the sound to AAC on your device");
      const buffer = new bunny.BufferTarget();
      soundFile = new bunny.Output({
        format: new bunny.WebMOutputFormat(),
        target: buffer,
      });
      const opus = encodeSound(source, soundFile, "opus", (share) =>
        onShare(share * 0.5),
      );
      await soundFile.start();
      await opus.finish();
      await soundFile.finalize();
      checkRunning();
      const { openAacSound } = await import("./aac-sound");
      checkRunning();
      // The converter has a watchdog of its own, and may have to load first.
      clearTimeout(stallTimer);
      aac = await openAacSound(
        bunny,
        new Blob([buffer.buffer!]),
        (share) => onShare(0.5 + share * 0.5),
        signal,
      );
      if (stopReason || signal.aborted) release();
      checkRunning();
      touch();
      return aac.addTo(output!);
    };

    const encoder = new bunny.CanvasSource(canvas, {
      codec: videoCodec,
      quality: videoQuality,
    });
    output.addVideoTrack(encoder, { frameRate: FRAME_RATE });
    let videoProgress = 0;
    let audioProgress = 1;
    const soundFirst = requiresAudioConversion ? SOUND_FIRST : 0;
    const followBoth = follow(soundFirst, 1);
    const reportProgress = () =>
      followBoth(Math.min(videoProgress, audioProgress));
    let track: SoundTrack | undefined;
    if (sound && requiresAudioConversion)
      track = await convertSound(sound, follow(0, soundFirst));
    else if (sound) {
      audioProgress = 0;
      track = encodeSound(sound, output, audioCodec, (share) => {
        audioProgress = share;
        reportProgress();
      });
    }

    onStage?.("Encoding your clip on your device");
    const times = splicedFrameTimes(parts, FRAME_RATE);
    // Like a player, this holds the first and the last picture where a clip
    // starts before the one or goes on after the other.
    const pictures = new bunny.VideoSampleSink(videoTrack).samplesAtTimestamps(
      times.map((time) => Math.max(firstVideoTimestamp, time + LOOK_AHEAD)),
    );
    const paint = (sample: VideoSample, sourceTime: number) => {
      checkRunning();
      if (sample.displayWidth * sample.displayHeight > MAX_SOURCE_PIXELS)
        throw new Error(
          "This source changes to a frame size too large for browser encoding.",
        );
      if (sourceCanvas!.width !== sample.displayWidth)
        sourceCanvas!.width = sample.displayWidth;
      if (sourceCanvas!.height !== sample.displayHeight)
        sourceCanvas!.height = sample.displayHeight;
      sourceContext.clearRect(0, 0, sourceCanvas!.width, sourceCanvas!.height);
      sample.draw(
        sourceContext,
        0,
        0,
        sample.displayWidth,
        sample.displayHeight,
      );
      renderFrame(
        context,
        sourceCanvas!,
        sourceTime,
        width,
        height,
        sample.timestamp,
      );
      touch();
    };
    let next = 0;
    const encodePictures = async (until: number) => {
      for (; next < times.length && next / FRAME_RATE < until; next++) {
        const { value: sample } = await pictures.next();
        if (!sample) {
          checkRunning();
          throw new Error(
            "A part of this video could not be read. Choose compatibility recording and try again.",
          );
        }
        try {
          await prepareFrame?.(times[next]);
          paint(sample, times[next]);
        } finally {
          sample.close();
        }
        const timestamp = next / FRAME_RATE;
        await encoder.add(
          timestamp,
          Math.min(1 / FRAME_RATE, duration - timestamp),
        );
        videoProgress = (next + 1) / times.length;
        reportProgress();
      }
    };
    touch();
    try {
      await output.start();
      checkRunning();
      // Side by side, half a second at a time, as players like to read them.
      for (let until = 0; until < duration;) {
        until = Math.min(duration, until + 0.5);
        await Promise.all([encodePictures(until), track?.advanceUntil(until)]);
        checkRunning();
      }
      await track?.finish();
      checkRunning();
      encoder.close();
      await output.finalize();
    } finally {
      await pictures.return();
    }
    checkRunning();
    let blob = file.finish(`video/${format}`);
    if (!blob.size)
      throw new Error("The browser encoder produced an empty video.");
    if (blob.size > maxOutputBytes) throw outputTooLarge();
    if (format === "mp4") blob = await fastStart(blob);
    checkRunning();
    onProgress(1);
    return { blob, extension: format, width, height };
  }

  const work = run();
  // A stopped operation may reject again later while its resources unwind.
  void work.catch(() => {});
  try {
    return await Promise.race([work, interruption]);
  } catch (error) {
    if (stopReason) throw stopReason;
    if (signal.aborted) throw cancelled();
    throw error;
  } finally {
    clearTimeout(stallTimer);
    signal.removeEventListener("abort", onAbort);
    release();
    if (sourceCanvas) sourceCanvas.width = sourceCanvas.height = 1;
    if (canvas) canvas.width = canvas.height = 1;
  }
}
