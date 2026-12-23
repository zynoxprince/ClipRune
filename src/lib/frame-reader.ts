import {
  ALL_FORMATS,
  BlobSource,
  HLS,
  Input,
  VideoSampleSink,
  type VideoSample,
} from "mediabunny";

/** The longest side of a picture that is searched for faces. */
const SMALL_SIZE = 640;
/** Enough to see that the camera has changed. */
const GLIMPSE_SIZE = 160;

/** One moment of a video, until the next one is read. */
export type Frame = {
  time: number;
  /** All of it, but small. */
  small: ImageData;
  /** A square of it, in pixels of the video, scaled to the given size. */
  part: (x: number, y: number, side: number, size: number) => ImageData;
};
export type FrameReader = Awaited<ReturnType<typeof openFrames>>;

/** Reads single pictures of a video, whatever the browser can decode. */
export async function openFrames(
  source: Blob,
  { width, height }: { width: number; height: number },
) {
  const input = new Input({
    source: new BlobSource(source, { maxCacheSize: 8 * 1024 * 1024 }),
    // A file must never cause playlist URLs to be fetched.
    formats: ALL_FORMATS.filter((format) => format !== HLS),
  });
  try {
    const track = (await input.canRead())
      ? await input.getPrimaryVideoTrack()
      : null;
    if (!track || !(await track.canDecode()))
      throw new Error(
        "This browser cannot read the pictures of this video. Move the crop by hand instead.",
      );
    const sink = new VideoSampleSink(track);
    const small = canvasFor(width, height, SMALL_SIZE);
    const glimpse = canvasFor(width, height, GLIMPSE_SIZE);
    const whole = canvasFor(width, height, Infinity);
    const draw = (sample: VideoSample, { canvas }: Drawing, to: Drawing) =>
      sample.draw(to, 0, 0, canvas.width, canvas.height);

    return {
      /** Nothing stands for a moment that the video has no picture of. */
      async *at(times: readonly number[]): AsyncGenerator<Frame | null> {
        let index = 0;
        for await (const sample of sink.samplesAtTimestamps(times)) {
          const time = times[index++];
          if (!sample) {
            yield null;
            continue;
          }
          draw(sample, whole, whole);
          sample.close();
          small.drawImage(
            whole.canvas,
            0,
            0,
            small.canvas.width,
            small.canvas.height,
          );
          yield {
            time,
            small: pixels(small),
            part(x, y, side, size) {
              const part = canvasFor(size, size, size);
              part.drawImage(whole.canvas, x, y, side, side, 0, 0, size, size);
              return pixels(part);
            },
          };
        }
      },
      /** The same part of several pictures, no bigger than it has to be. */
      async *partAt(
        times: readonly number[],
        area: { x: number; y: number; width: number; height: number },
        longest: number,
      ): AsyncGenerator<{ time: number; image: ImageData } | null> {
        const { x, y, width, height } = area;
        const part = canvasFor(width, height, longest);
        const { width: wide, height: high } = part.canvas;
        let index = 0;
        for await (const sample of sink.samplesAtTimestamps(times)) {
          const time = times[index++];
          if (!sample) {
            yield null;
            continue;
          }
          sample.draw(part, x, y, width, height, 0, 0, wide, high);
          sample.close();
          yield { time, image: pixels(part) };
        }
      },
      /** Every picture between two moments, very small. */
      async *between(from: number, to: number) {
        for await (const sample of sink.samples(from, to)) {
          const time = sample.timestamp;
          draw(sample, glimpse, glimpse);
          sample.close();
          yield { time, small: pixels(glimpse) };
        }
      },
      close: () => input.dispose(),
    };
  } catch (error) {
    input.dispose();
    throw error;
  }
}

type Drawing = OffscreenCanvasRenderingContext2D;

function canvasFor(width: number, height: number, longest: number): Drawing {
  const scale = Math.min(1, longest / Math.max(width, height));
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(width * scale)),
    Math.max(1, Math.round(height * scale)),
  );
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This browser cannot look at pictures here.");
  return context;
}
const pixels = (context: Drawing) =>
  context.getImageData(0, 0, context.canvas.width, context.canvas.height);
