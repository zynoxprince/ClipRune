import type { Page } from "@playwright/test";

/**
 * Makes the picture of a video come later than the news that it has arrived.
 * Until then, whoever draws the video gets the picture from before. Browsers do
 * that, too, but only for some milliseconds and once in a thousand times.
 */
export async function showLate(page: Page, milliseconds = 60) {
  await page.addInitScript((late) => {
    type Before = { picture: HTMLCanvasElement; until: number };
    const shown = new WeakMap<HTMLVideoElement, Before>();
    const { drawImage } = CanvasRenderingContext2D.prototype;
    const draw = drawImage as (...details: unknown[]) => void;
    const left = (video: HTMLVideoElement) =>
      (shown.get(video)?.until ?? 0) - performance.now();

    const time = Object.getOwnPropertyDescriptor(
      HTMLMediaElement.prototype,
      "currentTime",
    )!;
    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
      ...time,
      set(this: HTMLVideoElement, to: number) {
        const before = shown.get(this);
        if (before && left(this) > 0) before.until = Infinity;
        else if (this.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          const picture = document.createElement("canvas");
          picture.width = this.videoWidth;
          picture.height = this.videoHeight;
          if (picture.width) draw.call(picture.getContext("2d"), this, 0, 0);
          shown.set(this, { picture, until: Infinity });
        }
        this.addEventListener(
          "seeked",
          () => {
            const before = shown.get(this);
            if (before && !this.seeking)
              before.until = performance.now() + late;
          },
          { once: true },
        );
        time.set!.call(this, to);
      },
    });
    CanvasRenderingContext2D.prototype.drawImage = function (
      this: CanvasRenderingContext2D,
      source: CanvasImageSource,
      ...places: number[]
    ) {
      const isLate = source instanceof HTMLVideoElement && left(source) > 0;
      draw.call(this, isLate ? shown.get(source)!.picture : source, ...places);
    };

    const { requestVideoFrameCallback } = HTMLVideoElement.prototype;
    HTMLVideoElement.prototype.requestVideoFrameCallback = function (happen) {
      return requestVideoFrameCallback.call(this, (now, picture) => {
        const tell = () => {
          if (left(this) > 0) setTimeout(tell, Math.min(10, left(this)));
          else happen(now, picture);
        };
        tell();
      });
    };
  }, milliseconds);
}
