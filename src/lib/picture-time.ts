/** A picture that began longer ago than this says nothing about its clock. */
const PLAUSIBLE_SECONDS = 1;

/**
 * When the picture began that a video element shows right now, if the browser
 * tells. The clock of the element is often a picture ahead or behind, and a
 * crop that goes by it would jump before or after a camera cut.
 */
export function shownSince(video: HTMLVideoElement): number | undefined {
  if (typeof VideoFrame === "undefined") return;
  try {
    // A hidden video only moves on to its latest picture when it is asked.
    timeOfPicture(video);
    const began = timeOfPicture(video);
    if (Math.abs(began - video.currentTime) < PLAUSIBLE_SECONDS) return began;
  } catch {
    // Nothing is decoded yet, or the picture may not be read.
  }
}

function timeOfPicture(video: HTMLVideoElement) {
  const picture = new VideoFrame(video);
  const { timestamp } = picture;
  picture.close();
  return timestamp / 1_000_000;
}
