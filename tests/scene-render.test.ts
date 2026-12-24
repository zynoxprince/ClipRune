import { afterEach, describe, expect, it, vi } from "vitest";
import { clearPicture, setPicture } from "@/lib/picture-registry";
import { drawFrame } from "@/lib/render";
import type { Broll, Clip, Project, SplitPart, Scene } from "@/lib/types";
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
    onTint,
    pictureTime,
    cuts,
  }: {
    onWord?: (y: number) => void;
    onTint?: (area: number[]) => void;
    pictureTime?: number;
    cuts?: Clip["cuts"];
  } = {},
) {
  const drawn: Drawn[] = [];
  type State = {
    filter: string;
    globalAlpha: number;
    globalCompositeOperation: string;
  };
  const saved: State[] = [];
  const context = {
    canvas: { width: WIDTH, height: HEIGHT },
    filter: "none",
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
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
    fillRect: (...area: number[]) => {
      if (context.globalCompositeOperation === "soft-light") onTint?.(area);
    },
    save: () => {
      const { filter, globalAlpha, globalCompositeOperation } = context;
      saved.push({ filter, globalAlpha, globalCompositeOperation });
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
    { id: "a", title: "", start: 0, end: 60, cuts },
    { pictureTime },
  );
  return drawn;
}
const project = (splitScenes: Scene[], changes: Partial<Project> = {}) =>
  recorded({ captionStyle: "clean", splitScenes, ...changes });
const lone = (only: 0 | 1, zoom?: number): Scene => ({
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
  const scenes: Scene[] = [{ time: 10, only: CAMERA }, { time: 20 }];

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
  const colored = (project: Project, time: number, cuts?: Clip["cuts"]) => {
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
    drawFrame(
      canvas("frame"),
      film,
      { ...project, look: "vivid" },
      time,
      WIDTH,
      HEIGHT,
      { id: "a", title: "", start: 0, end: 60, cuts },
    );
    return { ...regions };
  };

  it("colors every part of the picture once", () => {
    const switched = project([
      { time: 5, only: SCREEN },
      { time: 10, only: CAMERA },
    ]);
    const { frame, soft } = colored(switched, 8);
    expect(frame).toEqual([[0, expect.any(Number), WIDTH, expect.any(Number)]]);
    expect(frame[0][3]).toBeLessThan(HEIGHT / 2);
    expect(soft).toHaveLength(1);
    // Views on their way are not everywhere yet, so all of it is done at once.
    const all = { frame: [[0, 0, WIDTH, HEIGHT]], soft: [] };
    expect(colored(switched, 10.25)).toEqual(all);
    expect(colored(switched, 12)).toEqual(all);
    // Pictures leave sideways when something has been cut out.
    const cuts: Clip["cuts"] = [{ kind: "manual", start: 10.3, end: 13 }];
    const leaving = { ...switched, transition: "slide" } as const;
    expect(colored(leaving, 10.25, cuts)).toEqual(all);
    const plain = { ...leaving, frameBackground: "solid" } as const;
    const [[left, top, width, height]] = colored(plain, 10.25, cuts).frame;
    expect([left, top, height]).toEqual([0, 0, HEIGHT]);
    expect(width).toBeLessThan(WIDTH - 100);
  });

  it("colors a card without what its corners show, or half of a frame", () => {
    const card = recorded({
      ...{ captionStyle: "none", aspect: "9:16", cardShape: "1:1" },
      ...{ frameMode: "card", cropX: 80 },
      cropScenes: [{ time: 10, only: 0, zoom: 200 }],
    });
    for (const time of [5, 10.25, 15]) {
      const { frame, soft } = colored(card, time);
      expect(frame).toEqual([]);
      // The one around the card, and the card itself.
      expect(soft).toHaveLength(2);
      const [, [x, y, width, height]] = soft;
      expect([x, y]).toEqual([0, 0]);
      expect(width).toBe(height);
      expect(width).toBeGreaterThan(300);
    }
    // Beside a picture there is no card.
    const photo = { width: 1000, height: 1000, close: () => undefined };
    setPicture("photo", photo as unknown as ImageBitmap);
    const cutaway: Broll = {
      ...{ id: "photo", start: 0, end: 30, prompt: "A photo", own: true },
      fit: "half",
    };
    const { frame } = colored({ ...card, broll: [cutaway] }, 15);
    clearPicture("photo");
    const areas = frame.map(([, , width, height]) => width * height);
    expect(areas.reduce((sum, area) => sum + area)).toBe(WIDTH * HEIGHT);
  });
});

describe("closer looks in the layouts with one view", () => {
  const only = (cropScenes: Scene[], changes: Partial<Project>) =>
    recorded({
      ...{ captionStyle: "none", aspect: "9:16" },
      // The whole recording is one picture then.
      ...{ cameraAt: undefined, cropScenes },
      ...changes,
    });
  const near: Scene = { time: 10, only: 0, zoom: 200 };
  /** Where in the film a picture begins, and how much of it there is. */
  const across = ({ from: [left, , width] }: Drawn) => [left, width];

  it("shows less of the picture in the same frame", () => {
    const filled = only([near], { frameMode: "fill", cropX: 30 });
    const [usual, closer] = [5, 15].map((time) => paint(filled, time));
    for (const drawn of [usual, closer]) {
      expect(drawn).toHaveLength(1);
      expect(drawn[0].to).toEqual([0, 0, WIDTH, HEIGHT]);
      expect(drawn[0].filter).toBe("none");
    }
    const [[before], [now]] = [usual, closer];
    expect(now.from[2]).toBeCloseTo(before.from[2] / 2);
    expect(now.from[0] + now.from[2] / 2).toBeCloseTo(
      before.from[0] + before.from[2] / 2,
      0,
    );
  });

  it("has a soft copy around all of a picture that filled the frame", () => {
    const wide = [{ time: 10, only: 0, zoom: 10 }] as const;
    const filled = only([...wide], { frameMode: "fill", cropX: 20 });
    expect(paint(filled, 5)).toHaveLength(1);
    const [behind, all, ...others] = paint(filled, 15);
    expect(others).toEqual([]);
    expect(behind.filter).toMatch(/^blur\(/);
    expect(all.filter).toBe("none");
    expect(all.from[2]).toBeGreaterThan(2_490);
    expect(all.to[3]).toBeCloseTo((WIDTH * 900) / 2500, -1);
    const plain = { ...filled, frameBackground: "solid" } as const;
    expect(paint(plain, 15).map(({ filter }) => filter)).toEqual(["none"]);
  });

  it("covers more of the frame than all of the picture does", () => {
    const fitted = only([near], { frameMode: "fit", cropX: 80 });
    const [usual, closer, again] = [5, 15, 25].map((time) =>
      paint(
        { ...fitted, cropScenes: [{ ...near, zoom: 60 }, { time: 20 }] },
        time,
      ),
    );
    const last = (drawn: Drawn[]) => drawn.at(-1)!;
    expect(across(last(usual))).toEqual([0, 2500]);
    expect(last(closer).to[3]).toBeCloseTo(HEIGHT * 0.6, -1);
    expect(last(closer).to[2]).toBe(WIDTH);
    // Nobody has aimed it, and what is in a crop counts for nothing here.
    const [left, width] = across(last(closer));
    expect(left + width / 2).toBeCloseTo(1250, 0);
    expect(again).toEqual(usual);
    // What is behind all of it does not move.
    const soft = { ...fitted, frameBackground: "blur" } as const;
    const behind = [5, 10.2, 15].map((time) => paint(soft, time)[0]);
    expect(behind[1]).toEqual(behind[0]);
    expect(behind[2]).toEqual(behind[0]);
  });

  it("stays in its card, and leaves what is around that alone", () => {
    const card = only([near], { frameMode: "card", cardShape: "1:1" });
    const [usual, closer] = [5, 15].map((time) => paint(card, time));
    expect(usual).toHaveLength(2);
    expect(closer[0]).toEqual(usual[0]);
    expect(closer[1].to).toEqual(usual[1].to);
    expect(closer[1].from[2]).toBeCloseTo(usual[1].from[2] / 2);
  });

  it("has the picture behind it that it is a part of", () => {
    const camera = recorded({
      ...{ captionStyle: "none", aspect: "9:16", frameMode: "card" },
      ...{ cardShape: "1:1", cropX: 90, cropScenes: [near] },
    });
    for (const time of [5, 15]) {
      const [left, width] = across(paint(camera, time)[0]);
      expect(left).toBeGreaterThanOrEqual(BORDER);
      const middle = left + width / 2 - (BORDER + 2500) / 2;
      expect(Math.abs(middle)).toBeLessThan(2);
    }
  });

  it("goes on getting closer where the movement does that", () => {
    const push = { motion: "push" } as const;
    const width = (changes: Partial<Project>, time: number) =>
      paint(only([{ ...near, time: 0 }], { ...push, ...changes }), time).at(-1)!
        .from[2];
    for (const frameMode of ["fill", "card"] as const)
      expect(width({ frameMode }, 50)).toBeLessThan(
        width({ frameMode }, 1) * 0.98,
      );
    // Something that is seen as a whole does not move by itself.
    expect(width({ frameMode: "fit" }, 50)).toBeCloseTo(
      width({ frameMode: "fit" }, 1),
    );
  });

  it("gets a look, and so does what is around it", () => {
    const vivid = only([{ ...near, zoom: 60 }], {
      ...{ frameMode: "fit", frameBackground: "blur", look: "vivid" },
    });
    const [behind, closer] = paint(vivid, 15);
    expect(closer.filter).not.toBe("none");
    expect(behind.filter.startsWith(`${closer.filter} blur`)).toBe(true);
  });

  it("gets the tint of a look where there is a picture, and only there", () => {
    const cool = only([{ ...near, zoom: 60 }], {
      ...{ frameMode: "fit", look: "cool", transition: "slide" },
    });
    const tinted = (changes: Partial<Project>, time: number) => {
      const areas: number[][] = [];
      const onTint = (area: number[]) => areas.push(area);
      // Pictures leave sideways when something has been cut out.
      const cuts: Clip["cuts"] = [{ kind: "manual", start: 10.3, end: 13 }];
      const drawn = paint({ ...cool, ...changes }, time, { onTint, cuts });
      return { areas, picture: drawn.at(-1)!.to };
    };
    // Around it is a plain color that somebody has chosen.
    for (const time of [5, 10.2, 15]) {
      const { areas, picture } = tinted({}, time);
      expect(areas).toEqual([picture]);
      expect(picture[0] < 0).toBe(time === 10.2);
      expect(picture[3]).toBeLessThan(HEIGHT);
    }
    const all = [[0, 0, WIDTH, HEIGHT]];
    for (const time of [5, 10.2, 15])
      expect(tinted({ frameBackground: "blur" }, time).areas).toEqual(all);
  });

  it("shows a part of cover art, too", () => {
    const art = { width: 1000, height: 1000, close: () => undefined };
    setPicture("data:art", art as unknown as ImageBitmap);
    const audio = only([near], {
      ...{ audioOnly: true, artwork: "data:art", frameMode: "fill" },
      ...{ width: 1000, height: 1000, cropY: undefined },
    });
    const [usual, closer] = [5, 15].map((time) => paint(audio, time).at(-1)!);
    clearPicture("data:art");
    expect(closer.what).toBe(art);
    expect(closer.from[2]).toBeCloseTo(usual.from[2] / 2);
    expect(closer.from[1] + closer.from[3] / 2).toBeCloseTo(500, 0);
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
    const scenes: Scene[] = [{ time: 10, only: CAMERA }, { time: 20 }];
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
