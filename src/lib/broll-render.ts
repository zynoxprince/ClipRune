import { drawBlurredBackdrop } from "./backdrop";
import { activeBroll, brollAlpha, brollScale } from "./broll";
import { frameRect, zoomFrameRect } from "./framing";
import { getPicture } from "./picture-registry";
import { smallOne, type Panel, type SplitRoom } from "./split-panels";
import { isShared, panelsAt, videoPanel } from "./split-view";
import type { Broll, Project } from "./types";

/** A cutaway that is on screen, with its picture. */
export type ShownCutaway = { item: Broll; image: ImageBitmap };

/** What covers the video at some moment, if its picture is on this device. */
export function shownCutaway(
  project: Pick<Project, "broll">,
  time: number,
): ShownCutaway | undefined {
  const item = activeBroll(project.broll, time);
  const image = item && getPicture(item.id);
  return image && { item, image };
}
/** Whether the video keeps the other half of the frame. */
export const sharesFrame = (cutaway: ShownCutaway | undefined): boolean =>
  cutaway?.item.fit === "half";

/**
 * Captions sit where two parts of a frame meet, so that they cover no face.
 * Returns that height in percent, or nothing where they stay put.
 */
export function captionSeam(
  project: Pick<Project, "frameMode" | "splitKeyframes" | "splitScenes"> &
    SplitRoom,
  cutaway: ShownCutaway | undefined,
  time: number,
  width: number,
  height: number,
): number | undefined {
  // Whoever aims a split screen by hand sees where its captions should be.
  if (project.frameMode === "split" && !project.splitKeyframes?.length) return;
  if (cutaway ? !sharesFrame(cutaway) : !isShared(project, time)) return;
  const panels = panelsAt(project, time, width, height);
  if (smallOne(panels) !== undefined) return;
  const below = panels[1].y;
  return below ? (below / height) * 100 : undefined;
}

/** The part of the frame that a picture fills. */
export function cutawayArea(
  project: Project,
  { item }: ShownCutaway,
  time: number,
  width: number,
  height: number,
): Panel {
  if (item.fit !== "half") return { x: 0, y: 0, width, height };
  const panels = panelsAt(project, time, width, height);
  return panels[1 - videoPanel(project, time)];
}
/** Which part of a picture is seen there, as a whole and while it moves. */
export function cutawayCrop(
  { item, image }: ShownCutaway,
  time: number,
  area: Panel,
) {
  const whole = frameRect(
    image.width,
    image.height,
    area.width,
    area.height,
    "fill",
    item.x,
    item.y,
  );
  return { whole, crop: zoomFrameRect(whole, brollScale(item, time)) };
}

/** Enough for something this soft, whatever size the frame has. */
const BACKDROP_SIDE = 480;
const backdrops = new WeakMap<
  ImageBitmap,
  { ratio: number; canvas: HTMLCanvasElement }
>();
/** Pictures do not move, so their soft copies are only made once. */
function backdropOf(image: ImageBitmap, ratio: number) {
  const made = backdrops.get(image);
  if (made?.ratio === ratio) return made.canvas;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(BACKDROP_SIDE * Math.min(1, ratio));
  canvas.height = Math.round(BACKDROP_SIDE / Math.max(1, ratio));
  const context = canvas.getContext("2d");
  if (!context) return;
  const { width, height } = canvas;
  const back = frameRect(image.width, image.height, width, height, "fill");
  drawBlurredBackdrop(context, image, back, width, height, []);
  backdrops.set(image, { ratio, canvas });
  return canvas;
}

/** Draw a cutaway with a slow zoom, and soft fades where it hides the video. */
export function drawCutaway(
  ctx: CanvasRenderingContext2D,
  cutaway: ShownCutaway,
  time: number,
  width: number,
  height: number,
  /** Where it goes, unless all of it has to be seen. */
  area: Panel,
  /** The project's look, unless the finished picture gets it later. */
  filter?: string,
) {
  const { item, image } = cutaway;
  ctx.save();
  if (filter) ctx.filter = filter;
  if (item.fit === "contain") {
    ctx.globalAlpha = brollAlpha(item, time);
    const backdrop = backdropOf(image, width / height);
    if (backdrop) ctx.drawImage(backdrop, 0, 0, width, height);
    const { dw, dh } = frameRect(
      image.width,
      image.height,
      width,
      height,
      "fit",
    );
    // All of the picture stays in view: it reaches the edges in the end.
    const scale = brollScale(item, time) / brollScale(item, item.end);
    const w = dw * scale;
    const h = dh * scale;
    ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
  } else {
    // Half of a frame has nothing behind it that could shine through.
    if (item.fit !== "half") ctx.globalAlpha = brollAlpha(item, time);
    const { crop } = cutawayCrop(cutaway, time, area);
    ctx.drawImage(
      image,
      crop.sx,
      crop.sy,
      crop.sw,
      crop.sh,
      area.x,
      area.y,
      area.width,
      area.height,
    );
  }
  ctx.restore();
}
