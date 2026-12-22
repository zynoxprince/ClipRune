import { dataUrlToBlob } from "./broll";
import { cornerPlace, type OverlayBox } from "./overlay-render";
import { getPicture, setPicture } from "./picture-registry";
import type { Corner, Project } from "./types";

const loading = new Map<string, Promise<void>>();
/** Decodes a logo for the renderer, which draws it from then on. */
export function loadLogo(url: string | undefined): Promise<void> {
  if (!url || getPicture(url)) return Promise.resolve();
  const started = loading.get(url);
  if (started) return started;
  const job = Promise.resolve()
    .then(() => createImageBitmap(dataUrlToBlob(url)))
    .then(
      (picture) => setPicture(url, picture),
      () => {
        throw new Error(
          "Your logo could not be read. Choose its file again under Effects.",
        );
      },
    )
    .finally(() => loading.delete(url));
  loading.set(url, job);
  return job;
}

export const LOGO_DEFAULTS = {
  corner: "top-right",
  size: 16,
  opacity: 100,
} as const satisfies { corner: Corner; size: number; opacity: number };

type LogoSettings = Pick<
  Project,
  "logo" | "logoPosition" | "logoSize" | "logoOpacity"
>;
/** Wide logos get the area of square ones, so that both weigh the same. */
export function logoSize(
  percent: number,
  image: { width: number; height: number },
  width: number,
  height: number,
) {
  const side = (Math.min(width, height) * percent) / 100;
  const ratio = Math.sqrt(image.width / image.height);
  const limit = Math.min(
    1,
    (width * 0.7) / (side * ratio),
    (height * 0.4) / (side / ratio),
  );
  return { width: side * ratio * limit, height: (side / ratio) * limit };
}

/** Draws the logo and returns its corner and the place it takes there. */
export function drawLogo(
  ctx: CanvasRenderingContext2D,
  project: LogoSettings,
  width: number,
  height: number,
): (OverlayBox & { corner: Corner }) | undefined {
  const image = project.logo ? getPicture(project.logo) : undefined;
  if (!image) return;
  const corner = project.logoPosition ?? LOGO_DEFAULTS.corner;
  const percent = project.logoSize ?? LOGO_DEFAULTS.size;
  const size = logoSize(percent, image, width, height);
  const place = cornerPlace(corner, size, width, height);
  ctx.save();
  ctx.globalAlpha = (project.logoOpacity ?? LOGO_DEFAULTS.opacity) / 100;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, place.x, place.y, place.width, place.height);
  ctx.restore();
  return { ...place, corner };
}
