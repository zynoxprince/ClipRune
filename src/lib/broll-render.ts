import { getBrollImage } from "./broll-registry";
import { activeBroll, brollAlpha, brollScale } from "./broll";
import type { Project } from "./types";

/**
 * Draw the active cutaway picture, cover-fit with a slow zoom and soft fades.
 * Returns whether a picture was painted over the frame.
 */
export function drawBroll(
  ctx: CanvasRenderingContext2D,
  project: Pick<Project, "broll">,
  time: number,
  width: number,
  height: number,
  filter?: string,
): boolean {
  const item = activeBroll(project.broll, time);
  if (!item) return false;
  const image = getBrollImage(item.id);
  if (!image) return false;
  const alpha = brollAlpha(item, time);
  if (alpha <= 0) return false;
  const scale = Math.max(width / image.width, height / image.height);
  const zoom = brollScale(item, time);
  const w = image.width * scale * zoom;
  const h = image.height * scale * zoom;
  ctx.save();
  if (filter) ctx.filter = filter;
  ctx.globalAlpha = alpha;
  ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
  ctx.restore();
  return true;
}
