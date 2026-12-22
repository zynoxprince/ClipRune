import type { FrameRect } from "./framing";
import {
  applyLookToPixels,
  lookFilter,
  supportsCanvasFilter,
  type LookStep,
} from "./looks";
import type { OverlayBox } from "./overlay-render";

/** Color a finished region without per-draw filters. */
export function gradeRegion(
  ctx: CanvasRenderingContext2D,
  steps: readonly LookStep[],
  region: OverlayBox,
) {
  const x = Math.max(0, Math.floor(region.x)),
    y = Math.max(0, Math.floor(region.y));
  // A picture that slides in is partly outside.
  const width =
      Math.min(ctx.canvas.width, Math.ceil(region.x + region.width)) - x,
    height =
      Math.min(ctx.canvas.height, Math.ceil(region.y + region.height)) - y;
  if (width <= 0 || height <= 0) return;
  const pixels = ctx.getImageData(x, y, width, height);
  applyLookToPixels(pixels.data, steps);
  ctx.putImageData(pixels, x, y);
}

/** Soft copies of pictures that never change, ready to be put in place. */
const stills = new WeakMap<object, Map<string, HTMLCanvasElement>>();
/** Nothing in them is sharp, so they can be blurred while they are small. */
const STILL_HEIGHT = 480;
/** Cover art often has big letters, which nobody should read twice. */
const STILL_BLUR = 2.5;
/** The preview, its thumbnails and an export need different ones. */
const KEPT_STILLS = 6;
/** The same for a picture that stays, which only has to be blurred once. */
export function drawStillBackdrop(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  back: FrameRect,
  width: number,
  height: number,
  steps: readonly LookStep[],
) {
  const made = stills.get(source) ?? new Map<string, HTMLCanvasElement>();
  stills.set(source, made);
  const key = [width, height, lookFilter(steps)].join();
  let canvas = made.get(key);
  if (!canvas) {
    const scale = Math.min(1, STILL_HEIGHT / height);
    const small = document.createElement("canvas");
    small.width = Math.max(1, Math.round(width * scale));
    small.height = Math.max(1, Math.round(height * scale));
    canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const [soft, whole] = [small, canvas].map((layer) =>
      layer.getContext("2d"),
    );
    if (!soft || !whole) return;
    drawBlurredBackdrop(
      soft,
      source,
      back,
      small.width,
      small.height,
      steps,
      STILL_BLUR,
    );
    whole.imageSmoothingQuality = "high";
    whole.drawImage(small, 0, 0, width, height);
    if (made.size >= KEPT_STILLS) made.delete([...made.keys()][0]);
    made.set(key, canvas);
  }
  ctx.drawImage(canvas, 0, 0);
}

let blurCanvas: HTMLCanvasElement | undefined;
/** Fill the frame with a soft, darkened copy of the source. */
export function drawBlurredBackdrop(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  back: FrameRect,
  width: number,
  height: number,
  steps: readonly LookStep[],
  /** How many times softer than usual. */
  softer = 1,
) {
  const bleed = Math.max(width, height) * 0.035 * softer;
  const target = [
    -bleed,
    -bleed,
    width + bleed * 2,
    height + bleed * 2,
  ] as const;
  if (supportsCanvasFilter(ctx)) {
    ctx.save();
    ctx.filter = steps.length
      ? `${lookFilter(steps)} blur(${bleed / 2}px)`
      : `blur(${bleed / 2}px)`;
    ctx.drawImage(source, back.sx, back.sy, back.sw, back.sh, ...target);
    ctx.restore();
  } else {
    // Without canvas filters, shrinking to a few pixels and scaling back up
    // smoothly gives the same soft backdrop.
    blurCanvas ??= document.createElement("canvas");
    const box = {
      x: 0,
      y: 0,
      width: Math.max(8, Math.round((width / height) * 40)),
      height: 40,
    };
    blurCanvas.width = box.width;
    blurCanvas.height = box.height;
    const small = blurCanvas.getContext("2d", { willReadFrequently: true });
    if (small) {
      small.imageSmoothingQuality = "high";
      small.drawImage(
        source,
        back.sx,
        back.sy,
        back.sw,
        back.sh,
        box.x,
        box.y,
        box.width,
        box.height,
      );
      if (steps.length) gradeRegion(small, steps, box);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(blurCanvas, ...target);
      ctx.restore();
    }
  }
  ctx.fillStyle = "#00000044";
  ctx.fillRect(0, 0, width, height);
}
