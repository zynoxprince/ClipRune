import { itsPicture, sendTo } from "./video-moves";

const SEEK_TIMEOUT = 8000;

/** A video element that is only there to take pictures from. */
export function createSource(url: string) {
  const element = document.createElement("video");
  element.muted = true;
  element.playsInline = true;
  element.preload = "auto";
  element.src = url;
  return element;
}

/** A small picture of a moment, or null where there is none. */
export async function readStill(
  video: HTMLVideoElement,
  time: number,
  /** Of its longest side. */
  size: number,
  signal: AbortSignal,
): Promise<HTMLCanvasElement | null> {
  if (video.error) return null;
  if (video.readyState < HTMLMediaElement.HAVE_METADATA)
    await settled(video, "loadedmetadata", signal);
  const target = Math.min(time, Math.max(0, video.duration - 0.05));
  // Setting the same time again would never report another seek.
  if (
    Math.abs(video.currentTime - target) > 0.001 ||
    video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
  ) {
    const seeked = settled(video, "seeked", signal);
    sendTo(video, target);
    await seeked;
    // That was an earlier seek, which nobody waits for any more.
    while (video.seeking) await settled(video, "seeked", signal);
    await itsPicture(video);
  }
  const { videoWidth: width, videoHeight: height } = video;
  if (!width || !height) return null;
  const scale = Math.min(1, size / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function settled(video: HTMLVideoElement, event: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      video.removeEventListener(event, onEvent);
      video.removeEventListener("error", onError);
      signal.removeEventListener("abort", onError);
      if (error) reject(error);
      else resolve();
    };
    const onEvent = () => finish();
    const onError = () => finish(new Error("This moment could not be read."));
    const timer = setTimeout(onError, SEEK_TIMEOUT);
    video.addEventListener(event, onEvent);
    video.addEventListener("error", onError);
    signal.addEventListener("abort", onError);
  });
}

/** The same for a file that nothing else is looking at. */
export async function stillOf(
  media: Blob,
  time: number,
  size: number,
  signal: AbortSignal,
): Promise<HTMLCanvasElement | null> {
  const url = URL.createObjectURL(media);
  const video = createSource(url);
  try {
    return await readStill(video, time, size, signal);
  } catch {
    // A list without a picture is better than none.
    return null;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
