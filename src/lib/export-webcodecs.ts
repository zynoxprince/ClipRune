import type { Conversion, Input, Output, VideoCodec } from "mediabunny";
import type { NativeAudioSource } from "./native-audio-source";
import { createWindowedAudioPump } from "./export-audio-pump";
import { boundedExportBytes, ExportSizeLimitError } from "./export-budget";
import { untaggedColorSpace } from "./source-color";

export const WEBCODECS_MAX_OUTPUT_BYTES = 100 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 4096 * 2160;
const STALL_TIMEOUT_MS = 20_000;
const VIDEO_COVERAGE_EPSILON = 1 / 30 + 1e-6;

export type WebCodecsExportOptions = {
  sourceBlob: Blob;
  sourceDuration: number;
  start: number;
  end: number;
  width: number;
  height: number;
  format: "mp4" | "webm";
  videoBitrate: number;
  signal: AbortSignal;
  maxOutputBytes?: number;
  onProgress: (progress: number) => void;
  onStage?: (stage: string) => void;
  renderFrame: (
    context: CanvasRenderingContext2D,
    source: HTMLCanvasElement,
    sourceTime: number,
    width: number,
    height: number,
  ) => void;
};

export type WebCodecsExportResult = {
  blob: Blob;
  extension: "mp4" | "webm";
  width: number;
  height: number;
  /** AVC/Opus intermediate: convert audio to AAC before offering the MP4 download. */
  requiresAudioConversion: boolean;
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
    renderFrame,
  } = options;
  if (signal.aborted) throw cancelled();
  const maxOutputBytes = boundedExportBytes(
    options.maxOutputBytes,
    WEBCODECS_MAX_OUTPUT_BYTES,
  );
  const outputTooLarge = () =>
    new ExportSizeLimitError(
      maxOutputBytes,
      `This export exceeded the ${Math.ceil(maxOutputBytes / (1024 * 1024))} MiB browser encoder limit. Shorten the clip or choose 720p resolution.`,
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
  let conversion: Conversion | undefined;
  let nativeAudio: NativeAudioSource | undefined;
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
    if (input && !input.disposed) input.dispose();
    if (
      conversion &&
      conversion.state !== "done" &&
      conversion.state !== "canceled"
    )
      void conversion.cancel().catch(() => {});
    if (output && output.state !== "finalized" && output.state !== "finalizing")
      void output.cancel().catch(() => {});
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
    const audioQuality = new bunny.Quality({ bitrate: 192_000 });
    const candidates: VideoCodec[] =
      format === "mp4" ? ["avc"] : ["vp9", "vp8"];
    let videoCodec: VideoCodec | undefined;
    for (const codec of candidates) {
      const supported = await bunny.canEncodeVideo(codec, {
        width,
        height,
        frameRate: 30,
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
    const [sourceWidth, sourceHeight, firstVideoTimestamp, videoEndTimestamp] =
      await Promise.all([
        videoTrack.getDisplayWidth(),
        videoTrack.getDisplayHeight(),
        videoTrack.getFirstTimestamp(),
        // This uses packet metadata, not decoded frames. The result is the last
        // packet's end timestamp, including edit-list offsets, not a length.
        videoTrack.computeDuration({ skipLiveWait: true }),
      ]);
    checkRunning();
    if (sourceWidth * sourceHeight > MAX_SOURCE_PIXELS) return null;
    const [decoderConfig, codedHeight] = await Promise.all([
      videoTrack.getDecoderConfig(),
      videoTrack.getCodedHeight(),
    ]);
    checkRunning();
    const colorSpace =
      decoderConfig && untaggedColorSpace(decoderConfig, codedHeight);
    // The conversion reads its decoder settings from the track itself.
    if (colorSpace)
      videoTrack.getDecoderConfig = async () => ({
        ...decoderConfig,
        colorSpace,
      });
    // Conversion pads between video samples but stops at the video's own end,
    // even when audio and HTMLMediaElement.duration continue much longer.
    // Recording can keep drawing changing captions over the held source frame.
    if (
      !Number.isFinite(firstVideoTimestamp) ||
      !Number.isFinite(videoEndTimestamp) ||
      videoEndTimestamp <= firstVideoTimestamp ||
      firstVideoTimestamp > start + VIDEO_COVERAGE_EPSILON ||
      videoEndTimestamp < end - VIDEO_COVERAGE_EPSILON
    )
      return null;

    let audioCodec: "aac" | "opus" = format === "mp4" ? "aac" : "opus";
    let requiresAudioConversion = false;
    let numberOfChannels = 2;
    if (audioTrack) {
      if (
        typeof AudioEncoder === "undefined" ||
        typeof AudioDecoder === "undefined"
      )
        return null;
      const [audioDecodable, sourceChannels] = await Promise.all([
        audioTrack.canDecode(),
        audioTrack.getNumberOfChannels(),
      ]);
      checkRunning();
      if (!audioDecodable) return null;
      numberOfChannels = Math.min(2, Math.max(1, sourceChannels));
      const audioConfig = {
        sampleRate: 48_000,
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
        // Keep the rendered AVC video intact when this browser cannot encode
        // AAC. The caller must convert the intermediate's Opus audio to AAC.
        const opusEncodable = await bunny.canEncodeAudio("opus", audioConfig);
        checkRunning();
        if (!opusEncodable) return null;
        audioCodec = "opus";
        requiresAudioConversion = true;
      }
    }

    // The corrected-timing audio path has a 500 MiB safety cap. Bigger sources
    // use the standard decode and re-encode path instead of failing.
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
        // Unknown codec/container configurations keep their existing conversion
        // path. Invalid presentation timing is terminal: recording is not a
        // reliable repair for packet gaps or unsupported MP4 edit lists.
        if (!(error instanceof NativeAudioUnsupportedError)) throw error;
      }
      if (stopReason || signal.aborted) release();
      checkRunning();
      if (
        nativeAudio &&
        nativeAudio.metadata.numberOfChannels !== numberOfChannels
      )
        throw new Error(
          "Corrected audio channels differ from export preflight",
        );
    }

    canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    sourceCanvas = document.createElement("canvas");
    const sourceContext = sourceCanvas.getContext("2d");
    if (!context || !sourceContext) throw new Error("Canvas is unavailable.");
    const target = new bunny.BufferTarget();
    target.on("write", ({ end: byteEnd }) => {
      if (byteEnd > maxOutputBytes) stop(outputTooLarge());
    });
    output = new bunny.Output({
      format:
        format === "mp4"
          ? // Avoid keeping a second full set of packets for fast-start relocation.
            new bunny.Mp4OutputFormat({ fastStart: false })
          : new bunny.WebMOutputFormat(),
      target,
    });
    let renderedFrames = 0;
    touch();
    conversion = await bunny.Conversion.init({
      input,
      output,
      tracks: "primary",
      copy: false,
      trim: { start, end },
      ...(nativeAudio ? { composable: true } : { tags: {} }),
      showWarnings: false,
      video: {
        codec: videoCodec,
        quality: videoQuality,
        frameRate: 30,
        processedWidth: width,
        processedHeight: height,
        allowTransformationMetadata: false,
        process(sample) {
          checkRunning();
          if (sample.displayWidth * sample.displayHeight > MAX_SOURCE_PIXELS)
            throw new Error(
              "This source changes to a frame size too large for browser encoding.",
            );
          if (sourceCanvas!.width !== sample.displayWidth)
            sourceCanvas!.width = sample.displayWidth;
          if (sourceCanvas!.height !== sample.displayHeight)
            sourceCanvas!.height = sample.displayHeight;
          sourceContext.clearRect(
            0,
            0,
            sourceCanvas!.width,
            sourceCanvas!.height,
          );
          sample.draw(
            sourceContext,
            0,
            0,
            sample.displayWidth,
            sample.displayHeight,
          );
          // Conversion rebases sample timestamps to zero after trimming.
          renderFrame(
            context,
            sourceCanvas!,
            start + sample.timestamp,
            width,
            height,
          );
          renderedFrames++;
          touch();
          return canvas!;
        },
      },
      audio: nativeAudio
        ? { discard: true }
        : {
            codec: audioCodec,
            sampleRate: 48_000,
            numberOfChannels,
            quality: audioQuality,
          },
    });
    // init() can finish after cancellation; release its newly created resources.
    if (stopReason || signal.aborted) {
      release();
      checkRunning();
    }
    if (
      !conversion.isValid ||
      !conversion.utilizedTracks.includes(videoTrack) ||
      (audioTrack &&
        !nativeAudio &&
        !conversion.utilizedTracks.includes(audioTrack))
    )
      return null;

    let progress = 0,
      videoProgress = 0,
      audioProgress = nativeAudio ? 0 : 1;
    const reportProgress = () => {
      checkRunning();
      progress = Math.max(
        progress,
        Math.min(0.98, Math.min(videoProgress, audioProgress) * 0.98),
      );
      onProgress(progress);
    };
    conversion.onProgress = (value) => {
      checkRunning();
      touch();
      videoProgress = Math.min(1, Math.max(videoProgress, value));
      reportProgress();
    };
    let manualAudio: InstanceType<typeof bunny.AudioSampleSource> | undefined;
    if (nativeAudio) {
      manualAudio = new bunny.AudioSampleSource({
        codec: audioCodec,
        quality: audioQuality,
        transform: { sampleRate: 48_000, numberOfChannels },
      });
      output.addAudioTrack(manualAudio);
      audioPump = createWindowedAudioPump({
        source: nativeAudio,
        startTime: start,
        endTime: end,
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
        addSample: (sample) => manualAudio!.add(sample),
        onProgress(value) {
          audioProgress = value;
          reportProgress();
        },
        onActivity: touch,
      });
    }
    checkRunning();
    onStage?.("Encoding your clip on your device");
    if (audioPump) {
      await output.start();
      checkRunning();
      const duration = end - start;
      for (
        let until = Math.min(0.5, duration);
        ;
        until = Math.min(duration, until + 0.5)
      ) {
        await Promise.all([
          conversion.execute({ until }),
          audioPump.advanceUntil(until),
        ]);
        checkRunning();
        if (until >= duration) break;
      }
      // A final resume drains Conversion's source after its last bounded pause.
      await Promise.all([conversion.execute(), audioPump.finish()]);
      checkRunning();
      manualAudio!.close();
      await output.finalize();
    } else {
      await conversion.execute();
    }
    checkRunning();
    if (!renderedFrames)
      throw new Error(
        "This clip contains no readable video frames. Choose a different range.",
      );
    if (!target.buffer?.byteLength)
      throw new Error("The browser encoder produced an empty video.");
    if (target.buffer.byteLength > maxOutputBytes) throw outputTooLarge();
    const blob = new Blob([target.buffer], { type: `video/${format}` });
    checkRunning();
    onProgress(1);
    return { blob, extension: format, width, height, requiresAudioConversion };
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
