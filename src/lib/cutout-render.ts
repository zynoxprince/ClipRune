import { backgroundOf, type Background } from "./behind-people";
import type { Cutout } from "./cutout-protocol";
import { presence, type Area } from "./cutout-people";
import { frameRect, type FrameRect } from "./framing";
import { roundedRect, type OverlayBox } from "./overlay-render";
import { getPicture } from "./picture-registry";
import type { Project } from "./types";

type Size = { width: number; height: number };
type Picture = HTMLVideoElement | HTMLCanvasElement | ImageBitmap;
export type Crop = Pick<FrameRect, "sx" | "sy" | "sw" | "sh">;
/** A picture of a video, as big as that, and the people in it. */
type Shown = { video: Picture; source: Size; cutout: Cutout };

/** Canvases that are used again for every picture. */
const canvases = new Map<string, HTMLCanvasElement>();
/** An empty one, for as long as nobody else needs one for the same. */
function layerFor(use: "people" | "view" | "frame", { width, height }: Size) {
  const canvas = canvases.get(use) ?? document.createElement("canvas");
  canvases.set(use, canvas);
  // This wipes it, too, and forgets how something was drawn on it.
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas.getContext("2d");
}

/** What a crop shows of the part with people, in shares of that part. */
function partIn(crop: Crop, { width, height }: Size, area: Area): Area {
  const [wide, high] = [width * area.width, height * area.height];
  return {
    x: (crop.sx - width * area.x) / wide,
    y: (crop.sy - height * area.y) / high,
    width: crop.sw / wide,
    height: crop.sh / high,
  };
}
/** Draws what is as big as that part, so that it fits what a crop shows. */
const drawPart = (
  ctx: CanvasRenderingContext2D,
  picture: CanvasImageSource & Size,
  { x, y, width, height }: Area,
  to: OverlayBox,
) =>
  ctx.drawImage(
    picture,
    ...([x * picture.width, y * picture.height] as const),
    ...([width * picture.width, height * picture.height] as const),
    ...([to.x, to.y, to.width, to.height] as const),
  );

/** Shows a part of a video like it is meant to be seen, in this size. */
export type Staging = (crop: Crop, size: Size) => HTMLCanvasElement | undefined;
/**
 * Puts something else behind the people in a video. Whatever shows nobody stays
 * as it is, and so does a screen that was recorded next to a camera.
 */
export function stagingOf(
  project: Project,
  { video, source, cutout }: Partial<Shown> & Pick<Shown, "video" | "source">,
): Staging | undefined {
  const background = cutout && backgroundOf(project);
  if (!background) return;
  const { area, people, mask, rim } = cutout;
  return ({ sx, sy, sw, sh }, size) => {
    const part = partIn({ sx, sy, sw, sh }, source, area);
    const share = background.always ? 1 : presence(people, part);
    if (!share || !isInside(part)) return;
    const view = layerFor("view", size);
    const front = layerFor("people", size);
    if (!view || !front) return;
    const { width, height } = view.canvas;
    const all = { x: 0, y: 0, width, height };
    // With the mask in it, a layer only takes what people cover.
    drawPart(front, mask, part, all);
    front.globalCompositeOperation = "source-in";
    front.drawImage(video, sx, sy, sw, sh, 0, 0, width, height);
    if (rim) {
      // Their outline has something of what was behind them.
      front.globalCompositeOperation = "source-atop";
      drawPart(front, rim, part, all);
    }
    view.drawImage(video, sx, sy, sw, sh, 0, 0, width, height);
    view.save();
    const place = {
      x: (-part.x / part.width) * width,
      y: (-part.y / part.height) * height,
      width: width / part.width,
      height: height / part.height,
    };
    view.beginPath();
    view.rect(place.x, place.y, place.width, place.height);
    view.clip();
    view.globalAlpha = share;
    paint(view, background, cutout, { part, all, place });
    view.restore();
    view.drawImage(front.canvas, 0, 0);
    return view.canvas;
  };
}
const isInside = ({ x, y, width, height }: Area) =>
  x < 1 && y < 1 && x + width > 0 && y + height > 0;

/** Paints over everything that was recorded, people included. */
function paint(
  ctx: CanvasRenderingContext2D,
  background: Background,
  { behind }: Cutout,
  {
    part,
    all,
    place,
  }: {
    /** What is seen of the part with people. */
    part: Area;
    /** The view that shows it, and where that whole part would be in it. */
    all: OverlayBox;
    place: OverlayBox;
  },
) {
  const fill = (color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(all.x, all.y, all.width, all.height);
  };
  switch (background.kind) {
    case "blur":
      if (behind) drawPart(ctx, behind, part, all);
      return;
    case "dark":
      ctx.globalAlpha *= background.darkness;
      return fill("#000000");
    case "mono":
      // Black has no color either, and only that is taken from it.
      ctx.globalCompositeOperation = "saturation";
      return fill("#000000");
    case "color":
      return fill(background.color);
    case "picture": {
      const picture = getPicture(background.url);
      if (!picture) return;
      const to = overlapOf(all, place);
      const { sx, sy, sw, sh } = frameRect(
        ...([picture.width, picture.height] as const),
        ...([to.width, to.height, "fill"] as const),
      );
      ctx.drawImage(picture, sx, sy, sw, sh, to.x, to.y, to.width, to.height);
    }
  }
}
function overlapOf(a: OverlayBox, b: OverlayBox): OverlayBox {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)];
  return {
    x,
    y,
    width: Math.min(a.x + a.width, b.x + b.width) - x,
    height: Math.min(a.y + a.height, b.y + b.height) - y,
  };
}

/** Something that lies on a frame, and on whatever was put there before it. */
export type Layer = {
  place: OverlayBox & { radius?: number };
  opacity: number;
  /** What it shows of the video. Other pictures have no people to stay visible. */
  crop?: Crop;
};
/**
 * Draws something behind the people who are seen in a finished picture: once it
 * is there, they are drawn again.
 */
export function drawBehindPeople<Drawn>(
  ctx: CanvasRenderingContext2D,
  draw: () => Drawn,
  { source, cutout }: Partial<Omit<Shown, "video">>,
  /** From the lowest to the topmost. */
  layers: readonly Layer[],
  frame: Size,
): Drawn {
  const { width, height } = frame;
  const seen = layers.map((layer) => {
    if (!layer.crop || !source || !cutout)
      return { ...layer, part: undefined, share: 0 };
    const part = partIn(layer.crop, source, cutout.area);
    return { ...layer, part, share: presence(cutout.people, part) };
  });
  const isSomebody = seen.some(({ share }) => share > 0);
  const before = isSomebody && layerFor("frame", frame);
  const people = isSomebody && layerFor("people", frame);
  if (!cutout || !before || !people) return draw();
  before.drawImage(ctx.canvas, 0, 0, width, height, 0, 0, width, height);
  const drawn = draw();
  for (const { place, opacity, part, share } of seen) {
    const { x, y, width, height, radius = 0 } = place;
    if (width < 1 || height < 1) continue;
    people.save();
    roundedRect(people, x, y, width, height, radius);
    people.clip();
    // It hides everybody who is seen in what lies below it.
    people.globalCompositeOperation = "destination-out";
    people.globalAlpha = opacity;
    people.fillRect(x, y, width, height);
    if (part && share) {
      people.globalCompositeOperation = "source-over";
      people.globalAlpha = opacity * share;
      drawPart(people, cutout.mask, part, place);
    }
    people.restore();
  }
  people.globalCompositeOperation = "source-in";
  people.drawImage(before.canvas, 0, 0);
  ctx.drawImage(people.canvas, 0, 0);
  return drawn;
}
