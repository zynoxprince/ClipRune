import type { Page } from "@playwright/test";

/**
 * A screen of 1440 × 900 that is red on its left and blue on its right, a
 * camera of 1280 × 720 that is green and white, and a microphone with a tone.
 * Call it before the page opens.
 */
export async function drawnDevices(page: Page) {
  await page.addInitScript((write) => {
    let written = 0;
    addEventListener(write, () => (written = 1));
    const picture = (
      width: number,
      height: number,
      left: string,
      right: string,
    ) => {
      const canvas = document.createElement("canvas");
      Object.assign(canvas, { width, height });
      const context = canvas.getContext("2d")!;
      let drawn = 0;
      // Timers go on where animation frames would wait for a visible tab.
      setInterval(() => {
        context.fillStyle = left;
        context.fillRect(0, 0, width / 2, height);
        context.fillStyle = right;
        context.fillRect(width / 2, 0, width / 2, height);
        // Only a picture that changes makes new frames.
        context.fillStyle = drawn++ % 2 ? "#777" : "#888";
        context.fillRect(width / 2 - 4, 0, 8, 8);
        if (!written) return;
        // Six letters a second.
        context.fillStyle = "#fff";
        context.fillRect(width * 0.6, height * 0.7, (written / 5) * 24, 40);
        written = Math.min(90, written + 1);
      }, 33);
      return canvas.captureStream(30).getVideoTracks();
    };
    const tone = () => {
      const context = new AudioContext();
      const microphone = context.createMediaStreamDestination();
      const tone = context.createOscillator();
      const volume = context.createGain();
      volume.gain.value = 0.2;
      tone.connect(volume).connect(microphone);
      tone.start();
      void context.resume();
      return microphone.stream.getAudioTracks();
    };
    navigator.mediaDevices.getUserMedia = async (wanted) =>
      new MediaStream([
        ...(wanted?.video ? picture(1280, 720, "#00c000", "#fff") : []),
        ...(wanted?.audio ? tone() : []),
      ]);
    navigator.mediaDevices.getDisplayMedia = async () =>
      new MediaStream(picture(1440, 900, "#f00", "#00f"));
  }, WRITE);
}
const WRITE = "drawn-devices-write";
/** Lets somebody write a white line in the lower right part of the screen. */
export const writeOnScreen = (page: Page) =>
  page.evaluate((write) => dispatchEvent(new Event(write)), WRITE);
