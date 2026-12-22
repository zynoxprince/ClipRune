import type { InputVideoTrack } from "mediabunny";
import { untaggedColorSpace } from "./source-color";

export const MAX_SOURCE_PIXELS = 4096 * 2160;
/** Rounding must not show the frame before the one that starts right now. */
const LOOK_AHEAD = 0.0005;

/** A picture of the source, and when it begins there. */
export type SourcePicture = { canvas: HTMLCanvasElement; began: number };
export type SourceFilm = {
  /** Goes through the pictures of these moments, which have to be in order. */
  at: (times: readonly number[]) => {
    /** The next one; it is only there until this is called again. */
    next: () => Promise<SourcePicture | undefined>;
    close: () => Promise<void>;
  };
};

/** Gets ready to read a video, or returns null where that is not possible. */
export async function openFilm(
  { VideoSampleSink }: typeof import("mediabunny"),
  track: InputVideoTrack,
  /** Throws once nobody waits for the result anymore. */
  check: () => void,
): Promise<SourceFilm | null> {
  const decodable = await track.canDecode();
  check();
  if (!decodable) return null;
  const [width, height, first] = await Promise.all([
    track.getDisplayWidth(),
    track.getDisplayHeight(),
    track.getFirstTimestamp(),
  ]);
  check();
  if (width * height > MAX_SOURCE_PIXELS || !Number.isFinite(first))
    return null;
  const [config, codedHeight] = await Promise.all([
    track.getDecoderConfig(),
    track.getCodedHeight(),
  ]);
  check();
  const colorSpace = config && untaggedColorSpace(config, codedHeight);
  // Sinks read their decoder settings from the track itself.
  if (colorSpace)
    track.getDecoderConfig = async () => ({ ...config, colorSpace });
  return {
    at(times) {
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas is unavailable.");
      // Like a player, this holds the first and the last picture where a clip
      // starts before the one or goes on after the other.
      const samples = new VideoSampleSink(track).samplesAtTimestamps(
        times.map((time) => Math.max(first, time + LOOK_AHEAD)),
      );
      return {
        async next() {
          const { value: sample } = await samples.next();
          if (!sample) return;
          try {
            check();
            const { displayWidth, displayHeight } = sample;
            if (displayWidth * displayHeight > MAX_SOURCE_PIXELS)
              throw new Error(
                "This source changes to a frame size too large for browser encoding.",
              );
            if (canvas.width !== displayWidth) canvas.width = displayWidth;
            if (canvas.height !== displayHeight) canvas.height = displayHeight;
            context.clearRect(0, 0, displayWidth, displayHeight);
            sample.draw(context, 0, 0, displayWidth, displayHeight);
            return { canvas, began: sample.timestamp };
          } finally {
            sample.close();
          }
        },
        async close() {
          await samples.return();
          // Safari frees big canvases late, unless they are small.
          canvas.width = canvas.height = 1;
        },
      };
    },
  };
}
