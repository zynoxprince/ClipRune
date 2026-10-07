import { BlobSource, Input, MP4, VideoSampleSink } from "mediabunny";
import {
  FACE_FRAMING_ANALYSIS_SIZE,
  FACE_FRAMING_MAX_PIXELS,
  faceFramingInputError,
  faceSampleTimes,
} from "./face-framing";
import { resizePresentedRgba } from "./face-framing-pixels";
import { preflightMp4Video } from "./mp4-video-preflight";
import type { FaceFramingInput } from "./face-framing-protocol";

/** Own native decoding without drawing video into a browser 2D canvas cache. */
export async function openFaceFrames(
  options: FaceFramingInput,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const error = faceFramingInputError(options);
  if (error) throw new Error(error);
  if (
    typeof VideoDecoder === "undefined" ||
    typeof VideoFrame === "undefined" ||
    typeof ImageData === "undefined"
  )
    throw new Error(
      "This browser cannot decode video for face framing. Adjust the framing manually.",
    );
  // Validate before Mediabunny can expand compressed metadata tables. It applies
  // the media offset, but not every edit-list boundary seen by HTML video.
  const preflight = await preflightMp4Video(options.sourceBlob, { signal });
  const presentation = preflight.presentation;
  // Coarsely quantized movie clocks are conservatively rejected rather than
  // letting a large metadata tolerance hide a visible shifted/shortened edit.
  const tolerance = Math.min(preflight.timingTolerance, 0.005);
  if (
    presentation.presentationEnd === null ||
    Math.abs(presentation.presentationStart) > tolerance ||
    Math.abs(presentation.compositionStart + presentation.mediaTimeOffset) >
      tolerance ||
    Math.abs(
      presentation.compositionEnd +
        presentation.mediaTimeOffset -
        presentation.presentationEnd,
    ) > tolerance ||
    options.start < presentation.presentationStart - tolerance ||
    options.end > presentation.presentationEnd + tolerance
  )
    throw new Error(
      "Face framing cannot safely analyze this clip's video timing. Adjust framing manually or choose another MP4.",
    );
  signal.throwIfAborted();
  const input = new Input({
    source: new BlobSource(options.sourceBlob, {
      maxCacheSize: 8 * 1024 * 1024,
    }),
    formats: [MP4],
  });
  let iterator: ReturnType<VideoSampleSink["samplesAtTimestamps"]> | undefined;
  let closePromise: Promise<void> | undefined;
  const abort = () => input.dispose();
  signal.addEventListener("abort", abort, { once: true });
  const close = () =>
    (closePromise ??= (async () => {
      signal.removeEventListener("abort", abort);
      try {
        await iterator?.return();
      } finally {
        input.dispose();
      }
    })());
  try {
    const track = (await input.getVideoTracks()).find(
      (track) => track.id === preflight.trackId,
    );
    if (!track || !(await track.canDecode()))
      throw new Error(
        "Face framing needs an MP4 video supported by this browser.",
      );
    const [width, height] = await Promise.all([
      track.getDisplayWidth(),
      track.getDisplayHeight(),
    ]);
    signal.throwIfAborted();
    if (width !== options.sourceWidth || height !== options.sourceHeight)
      throw new Error(
        "The video dimensions changed. Reattach the source before analyzing.",
      );
    if (width * height > FACE_FRAMING_MAX_PIXELS)
      throw new Error("This video resolution is too large for face framing.");
    const scale = Math.min(
      1,
      FACE_FRAMING_ANALYSIS_SIZE / Math.max(width, height),
    );
    const image = new ImageData(
      Math.max(1, Math.round(width * scale)),
      Math.max(1, Math.round(height * scale)),
    );
    const times = faceSampleTimes(options.start, options.end);
    iterator = new VideoSampleSink(track).samplesAtTimestamps(times);
    let index = 0;
    let pixels: Uint8ClampedArray<ArrayBuffer> | undefined;
    return {
      image,
      times,
      async next() {
        signal.throwIfAborted();
        let item;
        try {
          item = await iterator!.next();
        } catch (error) {
          signal.throwIfAborted();
          throw error;
        }
        if (signal.aborted) {
          item.value?.close();
          signal.throwIfAborted();
        }
        if (item.done) return null;
        const time = times[index++],
          sample = item.value;
        if (!sample) return { time, missing: true as const };
        try {
          if (sample.displayWidth !== width || sample.displayHeight !== height)
            throw new Error(
              "The video changes frame size. Choose another source for face framing.",
            );
          const rect = sample.visibleRect,
            w = rect.width,
            h = rect.height;
          if (
            ![w, h].every((n) => Number.isInteger(n) && n > 0 && n <= 8192) ||
            w * h > FACE_FRAMING_MAX_PIXELS
          )
            throw new Error(
              "This decoded frame is too large for face framing.",
            );
          if (
            !Number.isFinite(sample.timestamp) ||
            sample.timestamp > time + 1e-6
          )
            throw new Error(
              "The video decoder returned an unexpected source time.",
            );
          const copyOptions = {
            format: "RGBA" as const,
            rect,
            colorSpace: "srgb" as const,
            layout: [{ offset: 0, stride: w * 4 }],
          };
          const bytes = sample.allocationSize(copyOptions);
          if (bytes !== w * h * 4)
            throw new Error(
              "This browser cannot copy video pixels for face framing.",
            );
          if (!pixels || pixels.length !== bytes)
            pixels = new Uint8ClampedArray(bytes);
          await sample.copyTo(pixels, copyOptions);
          signal.throwIfAborted();
          resizePresentedRgba(
            pixels,
            w,
            h,
            image.data,
            image.width,
            image.height,
            { rotation: sample.rotation, flip: sample.flip },
          );
          return { time, missing: false as const };
        } finally {
          sample.close();
        }
      },
      close,
    };
  } catch (error) {
    await close();
    signal.throwIfAborted();
    throw error;
  }
}
