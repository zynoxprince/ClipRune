import { vi } from "vitest";

/** Red, green, blue and how opaque it is, all from 0 to 255. */
export type Point = readonly [number, number, number, number];
type Box = { x: number; y: number; width: number; height: number };
/** Something that can be drawn, with a color at every place in it. */
export type Drawable = {
  width: number;
  height: number;
  pointAt: (x: number, y: number) => Point;
};
const NOTHING: Point = [0, 0, 0, 0];

/** A picture of its own, until it is closed. */
export class SmallBitmap implements Drawable {
  close = vi.fn(() => {
    this.width = this.height = 0;
  });
  constructor(
    public width: number,
    public height: number,
    readonly pointAt: Drawable["pointAt"],
  ) {}
}
export const bitmap = (
  width: number,
  height: number,
  pointAt: Drawable["pointAt"],
) => new SmallBitmap(width, height, pointAt) as SmallBitmap & ImageBitmap;

export class SmallImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  constructor(data: Uint8ClampedArray | number, width: number, height = width) {
    const isEmpty = typeof data === "number";
    this.width = isEmpty ? data : width;
    this.height = isEmpty ? width : height;
    this.data = isEmpty
      ? new Uint8ClampedArray(this.width * this.height * 4)
      : data;
  }
}

/**
 * A canvas that really draws, as far as tests need it: nothing is smoothed, and
 * a point belongs to a shape or it does not.
 */
export class SmallCanvas implements Drawable {
  #width: number;
  #height: number;
  data!: Uint8ClampedArray;
  context!: SmallContext;
  constructor(width = 300, height = 150) {
    this.#width = width;
    this.#height = height;
    this.#wipe();
  }
  #wipe() {
    this.data = new Uint8ClampedArray(this.#width * this.#height * 4);
    this.context = Object.assign(this.context ?? new SmallContext(this), {
      ...USUAL,
    });
  }
  get width() {
    return this.#width;
  }
  set width(width) {
    this.#width = width;
    this.#wipe();
  }
  get height() {
    return this.#height;
  }
  set height(height) {
    this.#height = height;
    this.#wipe();
  }
  getContext = () => this.context;
  pointAt = (x: number, y: number): Point => {
    const at = (Math.floor(y) * this.#width + Math.floor(x)) * 4;
    const [r, g, b, a] = this.data.subarray(at, at + 4);
    return [r, g, b, a];
  };
  transferToImageBitmap() {
    const { data } = this;
    const width = this.#width;
    this.#wipe();
    return bitmap(width, this.#height, (x, y) => {
      const at = (Math.floor(y) * width + Math.floor(x)) * 4;
      const [r, g, b, a] = data.subarray(at, at + 4);
      return [r, g, b, a];
    });
  }
}
const USUAL = {
  fillStyle: "#000000",
  globalAlpha: 1,
  globalCompositeOperation: "source-over",
  filter: "none",
  imageSmoothingQuality: "low",
};
type Look = typeof USUAL;
type Origin = { x: number; y: number; scale: number };

class SmallContext {
  declare fillStyle: string;
  declare globalAlpha: number;
  declare globalCompositeOperation: string;
  declare filter: string;
  declare imageSmoothingQuality: string;
  #path: Box | undefined;
  #clips: Box[] = [];
  #saved: { look: Look; clips: Box[]; origin: Origin }[] = [];
  /** Where everything begins, and how much bigger it is than it says. */
  #origin: Origin = { x: 0, y: 0, scale: 1 };
  constructor(readonly canvas: SmallCanvas) {
    Object.assign(this, USUAL);
  }
  save() {
    const look = Object.fromEntries(
      Object.keys(USUAL).map((key) => [key, this[key as keyof Look]]),
    ) as Look;
    this.#saved.push({ look, clips: [...this.#clips], origin: this.#origin });
  }
  restore() {
    const before = this.#saved.pop();
    if (!before) return;
    Object.assign(this, before.look);
    this.#clips = before.clips;
    this.#origin = before.origin;
  }
  translate(x: number, y: number) {
    const { x: left, y: top, scale } = this.#origin;
    this.#origin = { x: left + x * scale, y: top + y * scale, scale };
  }
  scale(times: number) {
    this.#origin = { ...this.#origin, scale: this.#origin.scale * times };
  }
  #placed({ x, y, width, height }: Box): Box {
    const { x: left, y: top, scale } = this.#origin;
    return {
      ...{ x: left + x * scale, y: top + y * scale },
      ...{ width: width * scale, height: height * scale },
    };
  }
  beginPath() {
    this.#path = undefined;
  }
  rect(x: number, y: number, width: number, height: number) {
    this.#path = this.#placed({ x, y, width, height });
  }
  /** Corners do not matter to any test. */
  roundRect(x: number, y: number, width: number, height: number) {
    this.rect(x, y, width, height);
  }
  clip() {
    if (this.#path) this.#clips.push(this.#path);
  }
  fillRect(x: number, y: number, width: number, height: number) {
    const color = colorOf(this.fillStyle);
    this.#put({ x, y, width, height }, () => color);
  }
  drawImage(picture: Drawable, ...numbers: number[]) {
    const { width, height } = sizeOf(picture);
    const [x = 0, y = 0, wide = width, high = height] = numbers.slice(-4);
    const [sx, sy, sw, sh] =
      numbers.length === 8 ? numbers : [0, 0, width, height];
    const to =
      numbers.length === 2
        ? { x: numbers[0], y: numbers[1], width, height }
        : { x, y, width: wide, height: high };
    this.#put(to, (across, down) => {
      const [px, py] = [sx + across * sw, sy + down * sh];
      const isInside = px >= 0 && py >= 0 && px < width && py < height;
      return isInside ? picture.pointAt(px, py) : NOTHING;
    });
  }
  getImageData(x: number, y: number, width: number, height: number) {
    const { canvas } = this;
    if (x || y || width !== canvas.width || height !== canvas.height)
      throw new Error("Only a whole canvas can be read here.");
    return new SmallImageData(canvas.data.slice(), width, height);
  }
  putImageData({ data }: SmallImageData) {
    this.canvas.data.set(data);
  }

  /** Everything is as if nothing was drawn around a shape, not only in it. */
  #put(box: Box, pointAt: (across: number, down: number) => Point) {
    const shape = this.#placed(box);
    const { canvas, globalAlpha } = this;
    const { data, width, height } = canvas;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const [cx, cy] = [x + 0.5, y + 0.5];
        if (!this.#clips.every((clip) => isIn(clip, cx, cy))) continue;
        const [across, down] = [
          (cx - shape.x) / shape.width,
          (cy - shape.y) / shape.height,
        ];
        const point = isIn(shape, cx, cy) ? pointAt(across, down) : NOTHING;
        const at = (y * width + x) * 4;
        const before = data.subarray(at, at + 4);
        const opacity = (point[3] / 255) * globalAlpha;
        const mixed = MIXES[this.globalCompositeOperation](
          { color: point.slice(0, 3), opacity },
          { color: [...before.subarray(0, 3)], opacity: before[3] / 255 },
        );
        const { opacity: all } = mixed;
        for (let i = 0; i < 3; i++)
          before[i] = all ? Math.round(mixed.color[i] / all) : 0;
        before[3] = Math.round(all * 255);
      }
  }
}
/** Reads #rrggbb, #rrggbbaa and what CSS writes as rgb. */
function colorOf(style: string): Point {
  const numbers = style.startsWith("#")
    ? style.match(/[0-9a-f]{2}/gi)!.map((part) => parseInt(part, 16))
    : style.match(/[\d.]+/g)!.map((part, i) => +part * (i < 3 ? 1 : 255));
  const [r, g, b, a = 255] = numbers;
  return [r, g, b, a];
}
type Mixed = { color: number[]; opacity: number };
const isIn = ({ x, y, width, height }: Box, px: number, py: number) =>
  px >= x && py >= y && px < x + width && py < y + height;
/** How new points and those below come together. Colors count by opacity. */
const over = (one: Mixed, two: Mixed, mine: number, its: number): Mixed => ({
  color: one.color.map(
    (color, i) => color * one.opacity * mine + two.color[i] * two.opacity * its,
  ),
  opacity: one.opacity * mine + two.opacity * its,
});
const MIXES: Record<string, (one: Mixed, two: Mixed) => Mixed> = {
  "source-over": (one, two) => over(one, two, 1, 1 - one.opacity),
  "source-in": (one, two) => over(one, two, two.opacity, 0),
  "source-atop": (one, two) => over(one, two, two.opacity, 1 - one.opacity),
  "destination-out": (one, two) => over(one, two, 0, 1 - one.opacity),
  /** Only for a color without any, as nothing else is needed. */
  saturation(one, two) {
    const [r, g, b] = two.color;
    const gray = 0.3 * r + 0.59 * g + 0.11 * b;
    const without = { ...one, color: [gray, gray, gray] };
    return over(without, two, 1, 1 - one.opacity);
  },
};
function sizeOf(picture: Drawable) {
  const { videoWidth: width, videoHeight: height } =
    picture as Partial<HTMLVideoElement>;
  return width && height ? { width, height } : picture;
}

/** A video that shows something else at every moment. */
export class SmallVideo implements Drawable {
  currentSrc = "film";
  currentTime = 0;
  playbackRate = 1;
  constructor(
    public videoWidth: number,
    public videoHeight: number,
    readonly colorAt: (x: number, y: number, time: number) => Point,
  ) {}
  /** Like that of a video element, which says how big that is on the page. */
  width = 0;
  height = 0;
  pointAt = (x: number, y: number) => this.colorAt(x, y, this.currentTime);
}

/** Lets modules make canvases of this kind, and returns all of them. */
export function stubCanvases(): SmallCanvas[] {
  const made: SmallCanvas[] = [];
  vi.stubGlobal("document", {
    createElement() {
      const canvas = new SmallCanvas();
      made.push(canvas);
      return canvas;
    },
  });
  vi.stubGlobal(
    "OffscreenCanvas",
    class extends SmallCanvas {
      constructor(width: number, height: number) {
        super(width, height);
        made.push(this);
      }
    },
  );
  vi.stubGlobal("ImageData", SmallImageData);
  return made;
}
