import { PROJECT_LIMITS } from "./project-limits";

/** On phones, this offers the photo library and the camera. */
export const PICTURE_TYPES = "image/*";
const MAX_BYTES = 50 * 1024 * 1024;
/** Sharp in full HD, even while it slowly zooms, and light enough to keep. */
const CUTAWAY_PIXELS = 4_000_000;
/** Browsers can draw no longer pictures reliably. */
const LONGEST_SIDE = 4096;
/** More than a logo in the corner of a full HD video can show. */
const LOGO_SIDE = 512;
/** From sharp in full HD down to what surely fits into a project. */
const ARTWORK_SIDES = [1400, 1120, 900, 720, 540];

type Size = { width: number; height: number };
const UNREADABLE =
  "This picture cannot be read. Save it as a JPEG or PNG file and try again.";

/** The same shape in a size that is small enough. */
export function fitWithin(
  { width, height }: Size,
  limits: { pixels?: number; side: number },
): Size {
  const scale = Math.min(
    1,
    limits.side / Math.max(width, height),
    Math.sqrt((limits.pixels ?? Infinity) / (width * height)),
  );
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

type PictureFile = Blob & Partial<Pick<File, "name">>;
const isSvg = (file: PictureFile) =>
  file.type === "image/svg+xml" || /\.svg$/i.test(file.name ?? "");

/** The width and height that a drawing asks for, or the shape of its content. */
export function svgSize(attributes: {
  width?: string | null;
  height?: string | null;
  viewBox?: string | null;
}): Size | undefined {
  const own = [attributes.width, attributes.height].map((value) =>
    value && !value.includes("%") ? parseFloat(value) : NaN,
  );
  const box = (attributes.viewBox ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const [width, height] = own.every((value) => value > 0)
    ? own
    : [box[2], box[3]];
  return width > 0 && height > 0 ? { width, height } : undefined;
}

/** Drawings have no pixels of their own, so they are drawn at a chosen size. */
async function drawSvg(file: Blob, side: number): Promise<HTMLCanvasElement> {
  const text = await file.text();
  const root = new DOMParser().parseFromString(
    text,
    "image/svg+xml",
  ).documentElement;
  const size =
    root.localName === "svg"
      ? svgSize({
          width: root.getAttribute("width"),
          height: root.getAttribute("height"),
          viewBox: root.getAttribute("viewBox"),
        })
      : undefined;
  if (!size) throw new Error(UNREADABLE);
  const scale = side / Math.max(size.width, size.height);
  const width = Math.max(1, Math.round(size.width * scale));
  const height = Math.max(1, Math.round(size.height * scale));
  if (!root.getAttribute("viewBox"))
    root.setAttribute("viewBox", `0 0 ${size.width} ${size.height}`);
  // Firefox draws nothing without a size on the drawing itself.
  root.setAttribute("width", String(width));
  root.setAttribute("height", String(height));
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(root))}`;
  await image.decode();
  return drawn(image, { width, height });
}

function drawn(
  image: CanvasImageSource,
  { width, height }: Size,
  /** What is behind transparent parts. */
  ground?: string,
) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable.");
  if (ground) {
    context.fillStyle = ground;
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);
  return canvas;
}
async function encode(
  canvas: HTMLCanvasElement,
  /** Photos have no transparent parts, so any browser can keep them small. */
  photo: boolean,
): Promise<Blob> {
  const save = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92));
  const image = await save(photo ? "image/jpeg" : "image/webp");
  // Safari answers with a PNG file instead of WebP, which works as well.
  if (!image) throw new Error("Your browser could not keep this picture.");
  // Safari frees big canvases late, unless they are small.
  canvas.width = canvas.height = 1;
  return image;
}
function checkFile(file: Blob) {
  if (file.size > MAX_BYTES)
    throw new Error("Choose a picture of up to 50 MB.");
}
const decode = (file: Blob) =>
  createImageBitmap(file).catch(() => {
    throw new Error(UNREADABLE);
  });

/** Somebody's own picture as a file to keep: small enough, and readable. */
export async function readCutaway(file: File): Promise<Blob> {
  checkFile(file);
  if (isSvg(file))
    return encode(await drawSvg(file, 2048).catch(unreadable), false);
  const image = await decode(file);
  try {
    const size = fitWithin(image, {
      pixels: CUTAWAY_PIXELS,
      side: LONGEST_SIDE,
    });
    if (size.width === image.width) return file;
    return await encode(
      drawn(image, size),
      !/png|webp|avif|gif/.test(file.type),
    );
  } finally {
    image.close();
  }
}
function unreadable(): never {
  throw new Error(UNREADABLE);
}

/** The part of a picture that is not transparent, or nothing if all of it is. */
export function visiblePart({ data, width, height }: ImageData) {
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 12) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  return right < 0
    ? undefined
    : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** A logo as a data URL, without the empty space that many have around them. */
export async function readLogo(file: File): Promise<string> {
  checkFile(file);
  const source = isSvg(file)
    ? await drawSvg(file, LOGO_SIDE * 2).catch(unreadable)
    : await decode(file);
  try {
    const size = fitWithin(source, { side: LOGO_SIDE * 2 });
    const canvas = drawn(source, size);
    const part = visiblePart(
      canvas.getContext("2d")!.getImageData(0, 0, size.width, size.height),
    );
    if (!part) throw new Error("This logo is empty. Choose another file.");
    for (let side = LOGO_SIDE; side >= 128; side /= 2) {
      const small = document.createElement("canvas");
      const { width, height } = fitWithin(part, { side });
      small.width = width;
      small.height = height;
      const context = small.getContext("2d")!;
      context.imageSmoothingQuality = "high";
      context.drawImage(
        canvas,
        ...[part.x, part.y, part.width, part.height],
        ...([0, 0, width, height] as const),
      );
      const url = await dataUrl(await encode(small, false));
      if (url.length <= PROJECT_LIMITS.logoCharacters) return url;
    }
    throw new Error("This logo is too detailed. Choose a simpler picture.");
  } finally {
    if ("close" in source) source.close();
  }
}

/** Cover art as a data URL that is small enough to be a part of a project. */
export async function readArtwork(
  file: PictureFile,
): Promise<{ artwork: string; width: number; height: number }> {
  checkFile(file);
  const source = isSvg(file)
    ? await drawSvg(file, ARTWORK_SIDES[0]).catch(unreadable)
    : await decode(file);
  try {
    for (const side of ARTWORK_SIDES) {
      const size = fitWithin(source, { side });
      const picture = drawn(source, size, "#ffffff");
      const artwork = await dataUrl(await encode(picture, true));
      if (artwork.length <= PROJECT_LIMITS.artworkCharacters)
        return { artwork, ...size };
    }
    throw new Error("This picture is too detailed. Choose a simpler one.");
  } finally {
    if ("close" in source) source.close();
  }
}
const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(UNREADABLE));
    reader.readAsDataURL(blob);
  });
