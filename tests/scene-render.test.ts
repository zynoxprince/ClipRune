import { afterEach, describe, expect, it, vi } from "vitest";
import { clearPicture, setPicture } from "@/lib/picture-registry";
import { drawFrame } from "@/lib/render";
import type { Broll, Project, SplitPart, SplitScene } from "@/lib/types";
import { recorded } from "./helpers/two-pictures";

const [SCREEN, CAMERA] = [0, 1] as const;
const [WIDTH, HEIGHT] = [720, 1280];
const film = { width: 2500, height: 900 } as unknown as HTMLCanvasElement;
/** Where the camera begins, in pixels of the film. */
const BORDER = 1600;

type Drawn = {
  what: unknown;
  /** Left, top, width and height in the film, and in the frame. */
  from: number[];
  to: number[];
  filter: string;
  opacity: number;
};
/** Every picture that is drawn for one frame, the last one on top. */
function paint(
  project: Project,
  time: number,
  {
    onWord,
    pictureTime,
  }: { onWord?: (y: number) => void; pictureTime?: number } = {},
) {
  const drawn: Drawn[] = [];
  const saved: { filter: string; globalAlpha: number }[] = [];
  const context = {
    canvas: { width: WIDTH, height: HEIGHT },
    filter: "none",
    globalAlpha: 1,
    fillStyle: "",
    font: "",
    measureText: (text: string) => ({ width: text.length * 12 }),
    drawImage: (what: unknown, ...numbers: number[]) =>
      drawn.push({
        what,
        from: numbers.slice(0, -4),
        to: numbers.slice(-4),
        filter: context.filter,
        opacity: context.globalAlpha,
      }),
    fillText: (_: string, _x: number, y: number) => onWord?.(y),
    save: () => {
      const { filter, globalAlpha } = context;
      saved.push({ filter, globalAlpha });
    },
    restore: () => Object.assign(context, saved.pop()),
  };
  const only = new Proxy(context as unknown as Record<string, unknown>, {
    get: (known, key: string) =>
      key in known ? known[key] : (known[key] = vi.fn()),
  });
  drawFrame(
    only as unknown as CanvasRenderingContext2D,
    film,
    project,
    time,
    WIDTH,
    HEIGHT,
    { id: "a", title: "", start: 0, end: 60 },
    pictureTime,
  );
  return drawn;
}
const project = (splitScenes: SplitScene[], changes: Partial<Project> = {}) =>
  recorded({ captionStyle: "clean", splitScenes, ...changes });
const lone = (only: 0 | 1, zoom?: number): SplitScene => ({
  time: 0,
  only,
  ...(zoom && { zoom }),
});

describe("the only view in the picture", () => {
  it("is on top of a soft copy of the same picture", () => {
    const drawn = paint(project([lone(SCREEN)]), 5);
    expect(drawn).toHaveLength(2);
    const [behind, screen] = drawn;
    expect(behind.filter).toMatch(/^blur\(/);
    // The camera is not to be seen, not even blurred.
    expect(behind.from[0] + behind.from[2]).toBeLessThan(BORDER);
    expect(behind.to[0]).toBeLessThan(0);
    expect(behind.to[3]).toBeGreaterThan(HEIGHT);
    expect(screen.filter).toBe("none");
    expect(screen.from[2]).toBeGreaterThan(1_590);
    const [x, y, width, height] = screen.to;
    expect([x, width]).toEqual([0, WIDTH]);
    expect(height).toBeCloseTo(405, -1);
    expect(y + height / 2).toBeCloseTo(HEIGHT / 2, -1);
    const [behindCamera] = paint(project([lone(CAMERA, 10)]), 5);
    expect(behindCamera.from[0]).toBeGreaterThan(BORDER);
  });

  it("jumps with the picture it is aimed at, not before", () => {
    const points = [
      { time: 0, x: 55, y: 50 },
      { time: 12 - 0.0002, x: 55, y: 50 },
      { time: 12, x: 95, y: 50 },
    ];
    const aimed = project([{ ...lone(CAMERA), points }]);
    const left = (pictureTime?: number) =>
      paint(aimed, 12.01, { pictureTime })[0].from[0];
    expect(left(11.99)).toBeLessThan(BORDER + 100);
    expect(left(12)).toBeGreaterThan(BORDER + 300);
  });

  it("can have a plain color around it", () => {
    const plain = { frameBackground: "solid" } as const;
    const drawn = paint(project([lone(SCREEN)], plain), 5);
    expect(drawn.map(({ filter }) => filter)).toEqual(["none"]);
  });

  it("needs nothing around it where it fills the frame", () => {
    const [camera, ...others] = paint(project([lone(CAMERA)]), 5);
    expect(others).toEqual([]);
    expect(camera.to).toEqual([0, 0, WIDTH, HEIGHT]);
    expect(camera.from[0]).toBeGreaterThan(BORDER);
  });

  it("gets the look of the project, and so does what is around it", () => {
    const vivid = project([lone(SCREEN)], { look: "vivid" });
    const [behind, screen] = paint(vivid, 5);
    expect(screen.filter).not.toBe("none");
    expect(behind.filter).toBe(
      `${screen.filter} ${behind.filter.slice(behind.filter.indexOf("blur"))}`,
    );
  });

  it("gets closer all the time only where it fills the frame", () => {
    const push = { motion: "push" } as const;
    const width = (only: 0 | 1, time: number) =>
      paint(project([lone(only)], push), time).at(-1)!.from[2];
    expect(width(CAMERA, 50)).toBeLessThan(width(CAMERA, 1) * 0.98);
    expect(width(SCREEN, 50)).toBeCloseTo(width(SCREEN, 1));
  });
});

describe("one scene that turns into the next", () => {
  const scenes: SplitScene[] = [{ time: 10, only: CAMERA }, { time: 20 }];

  it("moves the camera over the screen", () => {
    const drawn = paint(project(scenes), 10.25);
    expect(drawn.map(({ from }) => from[0] > BORDER)).toEqual([false, true]);
    expect(drawn.map(({ opacity }) => opacity)).toEqual([1, 1]);
    const [, camera] = drawn;
    const settled = paint(project(scenes), 5)[1];
    expect(camera.to[1]).toBeGreaterThan(0);
    expect(camera.to[1]).toBeLessThan(settled.to[1]);
  });

  it("is over at once if nobody wants it to move", () => {
    const still = { splitChange: "cut" } as const;
    expect(paint(project(scenes, still), 10.01)).toEqual(
      paint(project(scenes), 15),
    );
  });

  it("fades what comes, what goes, and what is behind", () => {
    const wholes = [
      { time: 5, only: SCREEN },
      { time: 10, only: CAMERA, zoom: 10 },
    ];
    const drawn = paint(project(wholes), 10.25);
    expect(
      drawn.map(({ filter, opacity }) => [filter !== "none", opacity]),
    ).toEqual([
      [true, 1],
      [true, 0.5],
      // The screen is wider than a square camera is high.
      [false, expect.any(Number)],
      [false, 0.5],
    ]);
  });
});

describe("a browser without canvas filters", () => {
  afterEach(() => vi.unstubAllGlobals());
  /** Soft copies are made on a canvas that is kept. */
  const regions = { frame: [] as number[][], soft: [] as number[][] };
  /** Which parts of the frame get their colors, and of soft copies. */
  const colored = (time: number) => {
    regions.frame = [];
    regions.soft = [];
    const canvas = (kind: keyof typeof regions) => {
      const context: Record<string, unknown> = {
        canvas: { width: WIDTH, height: HEIGHT },
        measureText: (text: string) => ({ width: text.length * 12 }),
        getImageData: (...region: number[]) => {
          regions[kind].push(region);
          return { data: new Uint8ClampedArray(4) };
        },
      };
      return new Proxy(context, {
        get: (known, key: string) =>
          key in known || key === "filter"
            ? known[key]
            : (known[key] = vi.fn()),
        has: (known, key) => key !== "filter" && key in known,
      }) as unknown as CanvasRenderingContext2D;
    };
    vi.stubGlobal("document", {
      createElement: () => ({ getContext: () => canvas("soft") }),
    });
    const scenes: SplitScene[] = [
      { time: 5, only: SCREEN },
      { time: 10, only: CAMERA },
    ];
    drawFrame(
      canvas("frame"),
      film,
      project(scenes, { look: "vivid" }),
      time,
      WIDTH,
      HEIGHT,
      { id: "a", title: "", start: 0, end: 60 },
    );
    return { ...regions };
  };

  it("colors every part of the picture once", () => {
    const { frame, soft } = colored(8);
    expect(frame).toEqual([[0, expect.any(Number), WIDTH, expect.any(Number)]]);
    expect(frame[0][3]).toBeLessThan(HEIGHT / 2);
    expect(soft).toHaveLength(1);
    // Views on their way are not everywhere yet, so all of it is done at once.
    expect(colored(10.25)).toEqual({
      frame: [[0, 0, WIDTH, HEIGHT]],
      soft: [],
    });
    expect(colored(12)).toEqual({ frame: [[0, 0, WIDTH, HEIGHT]], soft: [] });
  });
});

describe("captions of a recording that follows somebody", () => {
  /** Between both views while they are there, and lower without them. */
  const position = (time: number, changes: Partial<Project> = {}) => {
    const words: number[] = [];
    const parts = [
      { x: 25, y: 50 },
      { x: 75, y: 50 },
    ] as [SplitPart, SplitPart];
    const followed = project([{ time: 10, only: CAMERA }, { time: 20 }], {
      splitKeyframes: [{ time: 0, parts }],
      captionPosition: 72,
      cues: [{ id: "a", start: 0, end: 60, text: "Readable" }],
      ...changes,
    });
    paint(followed, time, { onWord: (y) => words.push(y) });
    return (words[0] / HEIGHT) * 100;
  };

  it("glide along with its views", () => {
    const [between, half, usual] = [5, 10.25, 15].map((time) => position(time));
    expect(usual - between).toBeGreaterThan(30);
    expect(half).toBeCloseTo((between + usual) / 2, 0);
    expect(position(20.25)).toBeCloseTo(half, 0);
    expect(position(10.01, { splitChange: "cut" })).toBeCloseTo(usual);
  });
});

describe("a picture that has the other half", () => {
  afterEach(() => clearPicture("photo"));
  const photo = { width: 1000, height: 1000, close: () => undefined };
  const cutaway: Broll = {
    ...{ id: "photo", start: 9, end: 30, prompt: "A photo", own: true },
    fit: "half",
  };

  it("leaves the rest to the only view, right away", () => {
    setPicture("photo", photo as unknown as ImageBitmap);
    const scenes: SplitScene[] = [{ time: 10, only: CAMERA }, { time: 20 }];
    const pictured = project(scenes, { broll: [cutaway] });
    for (const time of [10.1, 15]) {
      const drawn = paint(pictured, time);
      const camera = drawn.filter(({ what }) => what === film);
      expect(camera).toHaveLength(1);
      expect(camera[0].from[0]).toBeGreaterThan(BORDER);
      expect(camera[0].to.slice(2)).toEqual([WIDTH, HEIGHT / 2]);
    }
    // Later both are there again, one of them behind the picture.
    const [first] = paint(pictured, 20.1);
    expect(first).toEqual(paint(pictured, 25)[0]);
  });
});
