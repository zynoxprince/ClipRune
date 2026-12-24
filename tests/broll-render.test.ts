import { afterEach, describe, expect, it, vi } from "vitest";
import { demoProject } from "@/lib/demo";
import { clearPicture, setPicture } from "@/lib/picture-registry";
import type { Films } from "@/lib/broll-render";
import {
  captionsFixed,
  cutawayAxis,
  moveCutaway,
  movePicture,
} from "@/lib/reframe";
import { drawFrame } from "@/lib/render";
import type { Broll, Clip, Project } from "@/lib/types";

type Rect = { x: number; y: number; width: number; height: number };
type Painted = { what: unknown; from: number[]; to: Rect; alpha: number };

const video = { width: 1920, height: 1080 } as HTMLCanvasElement;
const image = (width: number, height: number) =>
  ({ width, height, close: () => undefined }) as unknown as ImageBitmap;
const wide = image(1600, 900);
const LOGO = "data:image/png;base64,bG9nbw==";
const item = (changes: Partial<Broll> = {}): Broll => ({
  id: "picture",
  start: 2,
  end: 5,
  prompt: "A picture",
  own: true,
  ...changes,
});
const project = (changes: Partial<Project> = {}): Project => ({
  ...demoProject(),
  demo: false,
  captionStyle: "clean",
  captionPosition: 72,
  cropZoom: 100,
  cues: [{ id: "a", start: 0, end: 20, text: "Always readable" }],
  ...changes,
});

/** Paints on a canvas that writes down what lands where. */
function paint(
  changes: Partial<Project>,
  time: number,
  {
    width = 720,
    height = 1280,
    filters = true,
    clip,
    films,
  }: {
    width?: number;
    height?: number;
    filters?: boolean;
    clip?: Clip;
    films?: Films;
  } = {},
) {
  const pictures: Painted[] = [];
  const texts: { text: string; y: number }[] = [];
  const graded: Rect[] = [];
  let at = { x: 0, y: 0 };
  const saved: { at: typeof at; alpha: number; filter?: string }[] = [];
  const context = {
    globalAlpha: 1,
    fillStyle: "",
    direction: "ltr",
    font: "",
    ...(filters ? { filter: "none" } : {}),
    canvas: { width, height },
    measureText: (text: string) => ({ width: text.length * 10 }),
    drawImage: (what: unknown, ...numbers: number[]) => {
      const to = numbers.slice(-4);
      pictures.push({
        what,
        from: numbers.slice(0, -4),
        to: {
          x: at.x + to[0],
          y: at.y + to[1],
          width: to[2],
          height: to[3],
        },
        alpha: context.globalAlpha,
      });
    },
    getImageData: (x: number, y: number, width: number, height: number) => {
      graded.push({ x, y, width, height });
      return { data: new Uint8ClampedArray(4) };
    },
    putImageData: vi.fn(),
    fillRect: vi.fn(),
    fillText: (text: string, _: number, y: number) =>
      texts.push({ text, y: at.y + y }),
    strokeText: vi.fn(),
    save: () =>
      saved.push({
        at,
        alpha: context.globalAlpha,
        filter: (context as { filter?: string }).filter,
      }),
    restore: () => {
      const before = saved.pop()!;
      at = before.at;
      context.globalAlpha = before.alpha;
      if (filters) Object.assign(context, { filter: before.filter });
    },
    translate: (x: number, y: number) => (at = { x: at.x + x, y: at.y + y }),
    beginPath: vi.fn(),
    roundRect: vi.fn(),
    fill: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
  };
  const boxes = drawFrame(
    context as unknown as CanvasRenderingContext2D,
    video,
    project(changes),
    time,
    width,
    height,
    clip,
    { films },
  );
  expect(saved).toEqual([]);
  return { pictures, texts, graded, boxes };
}
const of = (what: unknown, painted: Painted[]) =>
  painted.filter((entry) => entry.what === what);
const inside = (inner: Rect, outer: Rect) =>
  inner.x >= outer.x - 0.01 &&
  inner.y >= outer.y - 0.01 &&
  inner.x + inner.width <= outer.x + outer.width + 0.01 &&
  inner.y + inner.height <= outer.y + outer.height + 0.01;

afterEach(() => {
  clearPicture("picture");
  clearPicture(LOGO);
  vi.unstubAllGlobals();
});

describe("a picture over the video", () => {
  it("changes nothing before, after, and while it is not on this device", () => {
    const plain = (time: number) => paint({}, time);
    const broll = [item()];
    expect(paint({ broll }, 3)).toEqual(plain(3));
    setPicture("picture", null);
    expect(paint({ broll }, 3)).toEqual(plain(3));
    setPicture("picture", wide);
    for (const time of [0, 1.99, 5, 12])
      expect(paint({ broll }, time)).toEqual(plain(time));
  });

  it("fills the frame without changing its own shape", () => {
    setPicture("picture", wide);
    const { pictures } = paint({ broll: [item()] }, 3);
    const [picture] = of(wide, pictures);
    expect(picture.to).toEqual({ x: 0, y: 0, width: 720, height: 1280 });
    expect(picture.alpha).toBe(1);
    const [x, , width, height] = picture.from;
    expect(width / height).toBeCloseTo(720 / 1280);
    expect(x + width / 2).toBeCloseTo(800);
    expect(pictures.at(-1)).toBe(picture);
  });

  it("shows the part that somebody chose, and nothing beyond its edges", () => {
    setPicture("picture", wide);
    const crop = (x: number, time = 2.5) =>
      of(wide, paint({ broll: [item({ x })] }, time).pictures)[0].from;
    const [left, , width] = crop(0);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(left).toBeLessThan(12);
    const right = crop(100, 4.9);
    expect(right[0] + right[2]).toBeLessThanOrEqual(1600);
    expect(right[0] - left).toBeGreaterThan(1600 - width * 1.1);
  });

  it("fades where it hides the video", () => {
    setPicture("picture", wide);
    const alpha = (time: number, changes: Partial<Broll> = {}) =>
      of(wide, paint({ broll: [item(changes)] }, time).pictures)[0].alpha;
    expect(alpha(2.05)).toBeCloseTo(0.25);
    expect(alpha(4.9)).toBeCloseTo(0.5);
    expect(alpha(2.05, { fit: "half" })).toBe(1);
  });

  it("can be seen as a whole, up to its last moment", () => {
    const soft = { width: 0, height: 0, getContext: () => null };
    vi.stubGlobal("document", { createElement: () => soft });
    setPicture("picture", wide);
    const frame = { x: 0, y: 0, width: 720, height: 1280 };
    const place = (time: number) =>
      of(wide, paint({ broll: [item({ fit: "contain" })] }, time).pictures).at(
        -1,
      )!.to;
    for (const time of [2, 3, 4.99]) {
      expect(inside(place(time), frame)).toBe(true);
      expect(place(time).width / place(time).height).toBeCloseTo(16 / 9);
    }
    expect(place(4.999).width).toBeCloseTo(720, 0);
    expect(place(2).width).toBeLessThan(700);
  });
});

describe("a video over the video", () => {
  const broll = [item({ film: { seconds: 10 } })];
  /** Something that plays right now. */
  const playing = {
    ...{ videoWidth: 1600, videoHeight: 900, width: 0, height: 0 },
  } as HTMLVideoElement;
  const films: Films = () => playing;

  it("shows what it is at, or how it begins while that is not there", () => {
    setPicture("picture", wide);
    const [picture] = of(playing, paint({ broll }, 3, { films }).pictures);
    expect(picture.to).toEqual({ x: 0, y: 0, width: 720, height: 1280 });
    expect(picture.from[2] / picture.from[3]).toBeCloseTo(720 / 1280);
    expect(picture.from[0] + picture.from[2] / 2).toBeCloseTo(800);
    const beginning = paint({ broll }, 3);
    expect(of(wide, beginning.pictures)).toHaveLength(1);
    const absent: Films = () => undefined;
    expect(paint({ broll }, 3, { films: absent })).toEqual(beginning);
    // Without that, somebody sees what is behind it.
    clearPicture("picture");
    expect(paint({ broll }, 3, { films: absent })).toEqual(paint({}, 3));
    expect(of(playing, paint({ broll }, 3, { films }).pictures)).toHaveLength(
      1,
    );
  });

  it("is only looked for where there is one", () => {
    setPicture("picture", wide);
    const films = vi.fn(() => playing);
    const { pictures } = paint({ broll: [item()] }, 3, { films });
    expect(films).not.toHaveBeenCalled();
    expect(of(wide, pictures)).toHaveLength(1);
  });

  it("does not move closer by itself, because it moves already", () => {
    const crop = (time: number, changes: Partial<Broll> = {}) =>
      of(
        playing,
        paint({ broll: [{ ...broll[0], ...changes }] }, time, { films })
          .pictures,
      )[0];
    expect(crop(4.5).from).toEqual(crop(2.5).from);
    vi.stubGlobal("document", {
      createElement: () => ({ width: 0, height: 0, getContext: () => null }),
    });
    expect(crop(4.5, { fit: "contain" }).to).toEqual(
      crop(2.5, { fit: "contain" }).to,
    );
  });

  it("has a soft copy behind it that moves as well", () => {
    const copied: unknown[] = [];
    const context = new Proxy({} as Record<string, unknown>, {
      get: (known, key: string) =>
        key === "drawImage"
          ? (what: unknown) => copied.push(what)
          : (known[key] ?? (() => undefined)),
      set: (known, key: string, value) => {
        known[key] = value;
        return true;
      },
    });
    const made = vi.fn(() => ({
      ...{ width: 0, height: 0, getContext: () => context },
    }));
    vi.stubGlobal("document", { createElement: made });
    const show = (what: Partial<Broll>, films?: Films) =>
      paint({ broll: [item({ fit: "contain", ...what })] }, 3, { films });
    const other = { ...playing } as HTMLVideoElement;
    show({ film: { seconds: 10 } }, () => other);
    const first = copied.filter((what) => what === other).length;
    expect(first).toBeGreaterThan(0);
    const copies = made.mock.calls.length;
    show({ film: { seconds: 10 } }, () => other);
    expect(copied.filter((what) => what === other)).toHaveLength(first * 2);
    // It is painted on the same canvas, again and again.
    expect(made).toHaveBeenCalledTimes(copies);
    // A picture stays as it is.
    const still = image(1200, 900);
    setPicture("picture", still);
    show({});
    show({});
    expect(copied.filter((what) => what === still)).toHaveLength(first);
  });
});

describe("a picture above the video", () => {
  const top = { x: 0, y: 0, width: 720, height: 640 };
  const bottom = { ...top, y: 640 };
  const broll = [item({ fit: "half" })];

  it("gives each of them one half, and captions the place between them", () => {
    setPicture("picture", wide);
    const { pictures, texts } = paint({ broll }, 3);
    expect(of(wide, pictures)[0].to).toEqual(top);
    const [speaker] = of(video, pictures);
    expect(speaker.to).toEqual(bottom);
    expect(speaker.from[2] / speaker.from[3]).toBeCloseTo(720 / 640);
    expect(texts[0].y).toBeCloseTo(640, -1);
    expect(paint({ broll }, 1).texts[0].y).toBeCloseTo(1280 * 0.72, -1);
  });

  it("sits beside it in a wide video, where captions stay", () => {
    setPicture("picture", wide);
    const size = { width: 1280, height: 720 };
    const changes = { broll, aspect: "16:9" } as const;
    const { pictures, texts } = paint(changes, 3, size);
    expect(of(wide, pictures)[0].to).toMatchObject({ x: 0, width: 640 });
    expect(of(video, pictures)[0].to).toMatchObject({ x: 640, width: 640 });
    expect(texts[0].y).toBeCloseTo(paint(changes, 1, size).texts[0].y);
  });

  it("takes the first half of a split screen, and leaves the other", () => {
    setPicture("picture", wide);
    const split = { broll, frameMode: "split" } as const;
    const { pictures, texts } = paint(split, 3);
    const before = paint(split, 1);
    expect(of(wide, pictures)[0].to).toEqual(top);
    expect(of(video, pictures)).toEqual(of(video, before.pictures));
    expect(texts[0].y).toBeCloseTo(before.texts[0].y);
  });

  it("shows heads when nobody aimed the height of a tall video", () => {
    const tall = { width: 1080, height: 1920 } as HTMLCanvasElement;
    const crop = (changes: Partial<Project>) => {
      setPicture("picture", image(1600, 900));
      const pictures: number[][] = [];
      const context = new Proxy(
        { canvas: { width: 720, height: 1280 }, filter: "none" },
        {
          get: (target, key) =>
            key in target
              ? Reflect.get(target, key)
              : key === "drawImage"
                ? (what: unknown, ...numbers: number[]) =>
                    what === tall && pictures.push(numbers)
                : key === "measureText"
                  ? () => ({ width: 10 })
                  : () => undefined,
          set: () => true,
        },
      );
      drawFrame(
        context as unknown as CanvasRenderingContext2D,
        tall,
        project({ broll, ...changes }),
        3,
        720,
        1280,
      );
      return pictures[0][1] / (1920 - pictures[0][3]);
    };
    expect(crop({})).toBeCloseTo(0.3);
    expect(crop({ cropY: 80 })).toBeCloseTo(0.8);
  });
});

describe("the look of a project with pictures", () => {
  const look = { look: "mono", lookStrength: 100 } as Partial<Project>;
  it("is applied once to everything, in browsers without filters", () => {
    setPicture("picture", wide);
    const regions = (changes: Partial<Broll>) =>
      paint({ ...look, broll: [item(changes)] }, 3, { filters: false }).graded;
    expect(regions({})).toEqual([{ x: 0, y: 0, width: 720, height: 1280 }]);
    const halves = regions({ fit: "half" });
    expect(halves).toHaveLength(2);
    const area = halves.reduce(
      (sum, { width, height }) => sum + width * height,
      0,
    );
    expect(area).toBe(720 * 1280);
  });
});

describe("a logo", () => {
  const badge = image(200, 200);
  it("is on top of the picture, in its corner", () => {
    setPicture("picture", wide);
    setPicture(LOGO, badge);
    const { pictures } = paint({ broll: [item()], logo: LOGO }, 3);
    const logo = pictures.at(-1)!;
    expect(logo.what).toBe(badge);
    expect(logo.alpha).toBe(1);
    expect(logo.to.width).toBeCloseTo(720 * 0.16);
    expect(logo.to.x + logo.to.width).toBeLessThan(720);
    expect(logo.to.x).toBeGreaterThan(500);
    expect(logo.to.y).toBeLessThan(60);
  });

  it("follows its settings, and can be off for one clip", () => {
    setPicture(LOGO, badge);
    const settings = {
      logoPosition: "bottom-left",
      logoSize: 30,
      logoOpacity: 40,
    } as const;
    const logo = paint({ logo: LOGO, ...settings }, 3).pictures.at(-1)!;
    expect(logo.alpha).toBeCloseTo(0.4);
    expect(logo.to.width).toBeCloseTo(216);
    expect(logo.to.x).toBeLessThan(60);
    expect(logo.to.y).toBeGreaterThan(1000);
    expect(paint({ logo: "", ...settings }, 3)).toEqual(paint({}, 3));
  });

  it("keeps wide and tall logos in the frame", () => {
    const frame = { x: 0, y: 0, width: 720, height: 1280 };
    for (const shape of [image(2000, 40), image(30, 900)]) {
      setPicture(LOGO, shape);
      const { to } = paint({ logo: LOGO, logoSize: 50 }, 3).pictures.at(-1)!;
      expect(inside(to, frame)).toBe(true);
      expect(to.width / to.height).toBeCloseTo(shape.width / shape.height);
    }
  });

  it("makes room for a handle in the same corner", () => {
    setPicture(LOGO, badge);
    const handle = (changes: Partial<Project>) =>
      paint({ handle: "@me", logo: LOGO, ...changes }, 3).texts.find(
        ({ text }) => text === "@me",
      )!.y;
    const alone = handle({ logo: "", handlePosition: "top-right" });
    expect(handle({ handlePosition: "top-left" })).toBeCloseTo(
      handle({ logo: "", handlePosition: "top-left" }),
    );
    expect(handle({ handlePosition: "top-right" })).toBeGreaterThan(
      alone + 720 * 0.16,
    );
  });
});

describe("a split screen that follows people", () => {
  const top = { x: 0, y: 0, width: 720, height: 640 };
  const bottom = { ...top, y: 640 };
  /** Two people until the seventh second, and one of them from then on. */
  const followed = {
    frameMode: "split",
    splitKeyframes: [
      {
        time: 0,
        parts: [
          { x: 0, y: 50, zoom: 200 },
          { x: 100, y: 50, zoom: 150 },
        ],
      },
      { time: 7, parts: [{ x: 100, y: 50 }] },
    ],
  } satisfies Partial<Project>;

  it("shows each of them in one half, and somebody alone in all of it", () => {
    const [first, second, ...others] = paint(followed, 1).pictures;
    expect(others).toEqual([]);
    expect([first.to, second.to]).toEqual([top, bottom]);
    // Twice as close as a strip of 1215 pixels, which is as wide as it gets.
    expect(first.from).toEqual([0, 270, 607.5, 540]);
    expect(second.from[2]).toBeCloseTo(810);
    expect(second.from[0]).toBeCloseTo(1920 - 810);
    const alone = paint(followed, 8).pictures;
    expect(alone).toHaveLength(1);
    expect(alone[0].to).toEqual({ x: 0, y: 0, width: 720, height: 1280 });
    expect(alone[0].from).toEqual([1312.5, 0, 607.5, 1080]);
  });

  it("puts captions between them, and back while there is only one", () => {
    const height = (time: number, changes: Partial<Project> = {}) =>
      paint({ ...followed, ...changes }, time).texts[0].y / 1280;
    expect(height(1)).toBeCloseTo(0.5, 1);
    expect(height(8)).toBeCloseTo(0.72, 1);
    // Whoever aims both halves by hand decides about their captions, too.
    expect(height(1, { splitKeyframes: [] })).toBeCloseTo(0.72, 1);
    const settings = project(followed);
    expect(captionsFixed(settings, undefined, 1)).toBe(true);
    expect(captionsFixed(settings, undefined, 8)).toBe(false);
    expect(
      captionsFixed(project({ ...followed, aspect: "16:9" }), undefined, 1),
    ).toBe(false);
  });

  it("makes room for a picture in the first half", () => {
    setPicture("picture", wide);
    const broll = [item({ start: 0, end: 20, fit: "half" })];
    const at = (time: number) => paint({ ...followed, broll }, time).pictures;
    const [both, alone] = [at(3), at(9)];
    expect(of(wide, both)[0].to).toEqual(top);
    expect(of(video, both).at(-1)?.to).toEqual(bottom);
    expect(of(video, both).at(-1)?.from[2]).toBeCloseTo(810);
    // Somebody who is alone has the other half, not a part of it.
    expect(of(video, alone).map(({ to }) => to)).toEqual([bottom]);
    expect(of(video, alone)[0].from[2]).toBeCloseTo(1215);
    // Nothing is between them under a picture that covers everything.
    const covered = { ...followed, broll: [{ ...broll[0], fit: "cover" }] };
    expect(paint(covered as Partial<Project>, 3).texts[0].y / 1280).toBeCloseTo(
      0.72,
      1,
    );
  });
});

describe("two views of different sizes", () => {
  const LAPTOP = { width: 1920, height: 1080 };
  const upright = { x: 0, y: 0, width: 720, height: 405 };
  const below = { x: 0, y: 405, width: 720, height: 875 };
  const views = { frameMode: "split", splitShape: 1.7778 } as const;
  const behind = { frameMode: "split", splitShape: "frame" } as const;
  const small = { width: 389, height: 389, x: 1482, y: 642 };

  it("shows all of a screen in the wide one", () => {
    const [screen, camera] = paint(views, 1).pictures;
    expect(screen.to).toEqual(upright);
    expect(screen.from[2]).toBeCloseTo(1920, -1);
    expect(camera.to).toEqual(below);
    const other = { ...views, splitShape: 0, splitShape2: 1.7778 };
    const [first, second] = paint(other, 1).pictures;
    expect(first.to).toEqual({ ...below, y: 0 });
    expect(second.to).toEqual({ ...upright, y: 875 });
  });

  it("puts the small one on top, whichever it is", () => {
    const frame = { x: 0, y: 0, ...LAPTOP };
    const order = (changes: Partial<Project>) =>
      paint({ aspect: "16:9", ...changes }, 1, LAPTOP).pictures;
    const [large, corner] = order({ ...behind, splitX2: 30 });
    expect(large.to).toEqual(frame);
    expect(corner.to).toEqual(small);
    expect(corner.from[0]).toBeCloseTo(0.3 * (1920 - 1080));
    const [again, first] = order({
      ...behind,
      ...{ splitShape: 0, splitShape2: "frame", splitX: 30 },
    });
    expect([again.to, first.to]).toEqual([frame, small]);
    expect(first.from[0]).toBeCloseTo(0.3 * (1920 - 1080));
    // Nothing is left beside a screen in a frame of the same shape.
    expect(order(views).map(({ to }) => to)).toEqual([frame, small]);
  });

  it("puts a picture where a screen would be", () => {
    setPicture("picture", wide);
    const broll = [item({ fit: "half" })];
    const top = paint({ ...views, broll }, 3).pictures;
    expect(of(wide, top)[0].to).toEqual(upright);
    expect(of(video, top).map(({ to }) => to)).toEqual([upright, below]);
    const other = { splitShape: 0, splitShape2: 1.7778 };
    const bottom = paint({ ...views, ...other, broll }, 3).pictures;
    expect(of(wide, bottom)[0].to).toEqual({ ...upright, y: 875 });

    const { pictures } = paint({ ...behind, aspect: "16:9", broll }, 3, LAPTOP);
    expect(of(wide, pictures)[0].to).toEqual({ x: 0, y: 0, ...LAPTOP });
    expect(pictures.at(-1)).toMatchObject({ what: video, to: small });
    // A picture over everything also covers the small one.
    const covered = paint(
      { ...behind, aspect: "16:9", broll: [item()] },
      3,
      LAPTOP,
    ).pictures;
    expect(covered.at(-1)?.what).toBe(wide);
  });

  it("gives it half of the frame beside somebody who is alone", () => {
    setPicture("picture", wide);
    const splitKeyframes = [{ time: 0, parts: [{ x: 50, y: 50 }] }] as const;
    const { pictures } = paint(
      {
        ...views,
        splitKeyframes: [...splitKeyframes] as Project["splitKeyframes"],
        broll: [item({ fit: "half" })],
      },
      3,
    );
    expect(of(wide, pictures)[0].to).toMatchObject({ y: 0, height: 640 });
    expect(of(video, pictures)[0].to).toMatchObject({ y: 640, height: 640 });
  });

  it("captions people where both views meet, wherever that is", () => {
    const parts = [
      { x: 20, y: 50 },
      { x: 80, y: 50 },
    ] satisfies unknown[];
    const splitKeyframes = [{ time: 0, parts }] as Project["splitKeyframes"];
    const y = (changes: Partial<Project>) =>
      paint({ ...views, splitKeyframes, ...changes }, 1).texts[0].y;
    expect(y({})).toBeCloseTo(405, -1);
    expect(y({ splitShape: 0 })).toBeCloseTo(640, -1);
    // There is no such line where one view lies on the other.
    expect(y(behind)).toBeCloseTo(1280 * 0.72, -1);
  });

  it("keeps captions and titles off the small one", () => {
    const words = "A caption that needs all of the room there is, and more";
    const cues = [{ id: "a", start: 0, end: 20, text: words }];
    const box = (changes: Partial<Project>, size = LAPTOP) =>
      paint({ aspect: "16:9", fontSize: 3.6, cues, ...changes }, 1, size).boxes
        .caption!;
    const alone = box({});
    expect(alone.x + alone.width).toBeLessThan(small.x + 40);
    const beside = box({ ...behind, captionPosition: 80 });
    expect(beside.x + beside.width).toBeLessThan(small.x);
    expect(beside.x + beside.width / 2).toBeCloseTo(960, 0);
    // They have all of the width where nothing is in their way.
    const above = box({ ...behind, captionPosition: 30 });
    expect(above.width).toBeCloseTo(alone.width, 5);
    const left = box({ ...behind, splitCorner: "bottom-left" });
    expect(left.x).toBeGreaterThan(1920 - small.x);

    const clip: Clip = {
      ...{ id: "a", title: "A", start: 0, end: 9 },
      headline: "A title that is about as wide as this",
    };
    const title = (changes: Partial<Project>) =>
      paint({ headlinePosition: 16, ...changes }, 1, { clip }).boxes.headline!;
    const [, { to }] = paint(behind, 1).pictures;
    expect(to.y).toBeLessThan(title({}).y);
    expect(title(behind).y).toBeGreaterThan(to.y + to.height);
  });
});

describe("aiming a picture in the preview", () => {
  const shown = (changes: Partial<Broll>, picture = wide) => ({
    item: item(changes),
    image: picture,
    width: picture.width,
    height: picture.height,
  });
  it("follows the pointer", () => {
    const cutaway = shown({});
    const { x, y } = moveCutaway(project(), cutaway, 2, { x: -0.1, y: 0.2 });
    // A tenth of the frame shows a tenth of the visible 506 pixels.
    expect(x).toBeCloseTo(50 + (50.6 / (1600 - 506.25)) * 100, 0);
    expect(y).toBe(50);
    expect(moveCutaway(project(), cutaway, 2, { x: 9, y: 0 }).x).toBe(0);
  });

  it("has one direction, or none for a picture that is seen as a whole", () => {
    expect(cutawayAxis(project(), shown({}))).toBe("x");
    expect(cutawayAxis(project(), shown({}, image(900, 3000)))).toBe("y");
    expect(cutawayAxis(project(), shown({}, image(900, 1600)))).toBeUndefined();
    expect(cutawayAxis(project(), shown({ fit: "contain" }))).toBeUndefined();
  });

  it("still aims the video in its own half", () => {
    const aimed = movePicture(
      project({ cropX: 50 }),
      { time: 3, half: true },
      { x: 0.1, y: 0 },
    );
    const full = movePicture(
      project({ cropX: 50 }),
      { time: 3 },
      { x: 0.1, y: 0 },
    );
    // The half shows more of the video, so there is less to move.
    expect(50 - aimed.cropX!).toBeGreaterThan(50 - full.cropX!);
  });

  it("leaves captions where the two halves meet", () => {
    const half = shown({ fit: "half" });
    expect(captionsFixed(project(), half, 0)).toBe(true);
    expect(captionsFixed(project(), shown({}), 0)).toBe(false);
    expect(captionsFixed(project(), undefined, 0)).toBe(false);
    expect(captionsFixed(project({ aspect: "16:9" }), half, 0)).toBe(false);
    expect(captionsFixed(project({ frameMode: "split" }), half, 0)).toBe(false);
  });
});
