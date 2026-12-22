import type { SideBySide, SideBySideRequest } from "./side-by-side";

// The worker must not import anything from here. Bundlers name files after
// what is in them, and would never finish with two that name each other.

/** Chromium can combine two pictures in a worker, which goes on in any tab. */
export const canCombine = () =>
  typeof MediaStreamTrackProcessor !== "undefined" &&
  typeof MediaStreamTrackGenerator !== "undefined" &&
  typeof OffscreenCanvas !== "undefined";

export type Combined = {
  track: MediaStreamTrack;
  layout: SideBySide;
  close: () => void;
};
/** Both as one picture that moves, until it is closed. */
export async function combine(
  screen: MediaStreamTrack,
  camera: MediaStreamTrack,
): Promise<Combined> {
  const output = new MediaStreamTrackGenerator({ kind: "video" });
  const framesOf = (track: MediaStreamTrack) =>
    new MediaStreamTrackProcessor({ track: track as MediaStreamVideoTrack })
      .readable;
  const request: SideBySideRequest = {
    screen: framesOf(screen),
    camera: framesOf(camera),
    output: output.writable,
  };
  const worker = new Worker(
    new URL("../workers/side-by-side.ts", import.meta.url),
    { type: "module" },
  );
  const close = () => {
    output.stop();
    worker.terminate();
  };
  try {
    const layout = await new Promise<SideBySide>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<SideBySide>) => resolve(data);
      worker.onerror = () =>
        reject(new Error("The screen and the camera cannot be combined."));
      worker.postMessage(request, [
        request.screen,
        request.camera,
        request.output,
      ]);
    });
    return { track: output as MediaStreamTrack, layout, close };
  } catch (error) {
    close();
    throw error;
  }
}
