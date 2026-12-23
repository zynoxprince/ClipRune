import { waitForMediaEvent } from "./media-wait";

/** Where videos go once they have got to where they are going. */
const further = new WeakMap<
  HTMLVideoElement,
  { time: number; source: string }
>();

/** Whether a video is not even on its way to where it was sent last. */
export function goesFurther(video: HTMLVideoElement) {
  const wish = further.get(video);
  return !!wish && wish.source === video.currentSrc;
}

/**
 * Sends a video to a moment. If it is on its way to another one, it gets there
 * first and shows that. While somebody drags the playhead, it would never have
 * any picture if it started over each time.
 */
export function moveTo(video: HTMLVideoElement, time: number) {
  if (!video.seeking) {
    further.delete(video);
    video.currentTime = time;
    return;
  }
  const isKnown = goesFurther(video);
  further.set(video, { time, source: video.currentSrc });
  if (isKnown) return;
  const goOn = () => {
    if (goesFurther(video)) moveTo(video, further.get(video)!.time);
  };
  // Only after everybody has heard of it, and has seen the picture.
  video.addEventListener("seeked", () => requestAnimationFrame(goOn), {
    once: true,
  });
}

/** Leaves out what would be seen on the way, for a video that is about to play. */
export function goStraight(video: HTMLVideoElement) {
  if (!goesFurther(video)) return;
  const { time } = further.get(video)!;
  further.delete(video);
  video.currentTime = time;
}

/** Waits until a video is where it was sent last. */
export async function arrival(video: HTMLVideoElement, signal: AbortSignal) {
  while (video.seeking || goesFurther(video))
    await waitForMediaEvent(video, "seeked", signal, 10_000, () => undefined);
}
