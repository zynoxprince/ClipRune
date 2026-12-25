import { softBackground, softPeople, type SmallPicture } from "./cutout-blur";
import { createTracer, type Size } from "./cutout-mask";
import { calmDown, whereabouts } from "./cutout-people";
import type { CutoutParts, CutoutWishes } from "./cutout-protocol";
import type { PeopleSearch } from "./people-search";

/**
 * Cuts people out of one picture after the other, with the help of a model that
 * only finds roughly where they are. For a worker, as this takes a while.
 */
export function createCutoutMaker(
  searchFor: (size: Size) => Promise<PeopleSearch>,
) {
  let tools: Awaited<ReturnType<typeof prepare>> | undefined;
  let before: Float32Array | undefined;

  async function prepare(size: Size) {
    const search = await searchFor(size);
    return {
      size,
      search,
      tracer: createTracer(search.size, size),
      rough: drawingOf(search.size),
      fine: drawingOf(size),
      mask: new ImageData(size.width, size.height),
    };
  }

  return async function cut(
    picture: ImageBitmap,
    { isNew, blur, rim }: CutoutWishes & { isNew: boolean },
  ): Promise<CutoutParts> {
    const { width, height } = picture;
    if (tools?.size.width !== width || tools.size.height !== height) {
      tools = await prepare({ width, height });
      before = undefined;
    }
    const { search, tracer, rough, fine, mask } = tools;
    const small = pixelsOf(rough, picture);
    const shares = search.find(small);
    if (before && !isNew) calmDown(shares, before);
    before = shares;
    const people = whereabouts(shares, search.size);
    const isSomebody = people.shares.some((share) => share > 0);
    const pixels = isSomebody || blur ? pixelsOf(fine, picture) : undefined;
    if (pixels && isSomebody) {
      tracer.learn(small.data, shares);
      tracer.trace(pixels.data, mask.data);
    } else mask.data.fill(0);
    const soft = (make: () => SmallPicture) => {
      const { data, width, height } = make();
      return bitmapOf(new ImageData(data, width, height));
    };
    return {
      people,
      mask: bitmapOf(mask),
      ...(blur &&
        pixels && {
          behind: soft(() =>
            softBackground(
              pixels.data,
              mask.data,
              tools!.size,
              blur * Math.max(width, height),
            ),
          ),
        }),
      ...(rim &&
        pixels &&
        isSomebody && {
          rim: soft(() => softPeople(pixels.data, mask.data, tools!.size)),
        }),
    };
  };
}

type Drawing = OffscreenCanvasRenderingContext2D;

function drawingOf({ width, height }: Size): Drawing {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This browser cannot look at pictures here.");
  context.imageSmoothingQuality = "medium";
  return context;
}
/** What a picture looks like in the size of a canvas. */
function pixelsOf(drawing: Drawing, picture: ImageBitmap): ImageData {
  const { width, height } = drawing.canvas;
  drawing.drawImage(picture, 0, 0, width, height);
  return drawing.getImageData(0, 0, width, height);
}
/** The same as a picture that can be drawn, and sent to somebody else. */
function bitmapOf(image: ImageData): ImageBitmap {
  const drawing = drawingOf(image);
  drawing.putImageData(image, 0, 0);
  return drawing.canvas.transferToImageBitmap();
}
