import { waitForMediaEvent } from "./media-wait";
import { tabIsHidden } from "./visible-tab";

/** Closer than this is the same moment, in seconds. */
const SAME = 0.001;
/** How late a picture can be, in milliseconds. Usually, it is less than 20. */
const PATIENCE = 250;
/** The same, if one has come that can be the right one. */
const UNSURE = 50;

/** What a video was sent for, until that is there to be seen. */
type Owed = {
  source: string;
  /** Another picture has come. */
  picture: Promise<void>;
  /** One has come, but it can be from before as well. */
  isUnsure?: boolean;
  /** Since when a video has been there without it. */
  since?: number;
};
const owed = new WeakMap<HTMLVideoElement, Owed>();
/** This browser never says that a picture has come, for all we know. */
let isSilent = false;

/**
 * Sends a video to a moment, whatever it is doing. Every move goes through
 * here, because a video can say that it has arrived when its picture is not
 * there yet. For a moment, whoever draws it gets the one from before.
 */
export function sendTo(video: HTMLVideoElement, time: number) {
  const from = video.currentTime;
  video.currentTime = time;
  if (!video.requestVideoFrameCallback) return;
  if (Math.abs(time - from) < SAME) {
    // What is there is right already, or it is still to come.
    const debt = owed.get(video);
    if (debt) debt.since = undefined;
    return;
  }
  const nextPicture = () =>
    new Promise<void>((resolve) => {
      video.requestVideoFrameCallback((_, { mediaTime }) => {
        isSilent = false;
        if (owed.get(video) === debt) {
          // A video that plays can show one more on its way.
          if (Math.abs(mediaTime - time) < Math.abs(mediaTime - from))
            owed.delete(video);
          else Object.assign(debt, { isUnsure: true, picture: nextPicture() });
        }
        resolve();
      });
    });
  const debt: Owed = { source: video.currentSrc, picture: Promise.resolve() };
  owed.set(video, debt);
  debt.picture = nextPicture();
}

/** What a video still has to show, although it has arrived. */
function debtOf(video: HTMLVideoElement) {
  const debt = owed.get(video);
  if (!debt || debt.source !== video.currentSrc || video.seeking) return;
  // There are no pictures in sound, and nobody hears of any in hidden tabs.
  if (isSilent || !video.videoWidth || tabIsHidden()) return;
  const now = performance.now();
  debt.since ??= now;
  const left = debt.since + (debt.isUnsure ? UNSURE : PATIENCE) - now;
  if (left > 0) return { picture: debt.picture, left };
  if (!debt.isUnsure) isSilent = true;
}

/** Whether a video has arrived, but shows where it came from. */
export const isLate = (video: HTMLVideoElement) => !!debtOf(video);

/** Waits until a video that has arrived shows where it is. */
export async function itsPicture(video: HTMLVideoElement): Promise<void> {
  for (let debt = debtOf(video); debt; debt = debtOf(video)) {
    const { picture, left } = debt;
    await Promise.race([
      picture,
      new Promise((resolve) => setTimeout(resolve, left)),
    ]);
  }
}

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
  if (!video.seeking && !isLate(video)) {
    further.delete(video);
    sendTo(video, time);
    return;
  }
  const isKnown = goesFurther(video);
  further.set(video, { time, source: video.currentSrc });
  if (isKnown) return;
  // Only after everybody has heard of it, and has seen the picture.
  const arrived = async () => {
    if (isLate(video)) await itsPicture(video);
    requestAnimationFrame(() => {
      if (!goesFurther(video)) return;
      const { time } = further.get(video)!;
      further.delete(video);
      moveTo(video, time);
    });
  };
  if (video.seeking) video.addEventListener("seeked", arrived, { once: true });
  else void arrived();
}

/** Leaves out what would be seen on the way, for a video that is about to play. */
export function goStraight(video: HTMLVideoElement) {
  if (!goesFurther(video)) return;
  const { time } = further.get(video)!;
  further.delete(video);
  sendTo(video, time);
}

/** Waits until a video is where it was sent last, and shows that. */
export async function arrival(video: HTMLVideoElement, signal: AbortSignal) {
  while (video.seeking || goesFurther(video))
    await waitForMediaEvent(video, "seeked", signal, 10_000, () => undefined);
  await itsPicture(video);
}
