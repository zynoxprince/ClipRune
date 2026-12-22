import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pictureArea } from "@/lib/picture-area";
import { clearPicture, setPicture } from "@/lib/picture-registry";
import { drawFrame } from "@/lib/render";
import { createProject, type Clip, type Project } from "@/lib/types";
import { waveArea } from "@/lib/wave-render";

type Painted = { what: unknown; from: number[]; to: number[]; filter: string };
const ART = "data:image/jpeg;base64,AAAA";
const [WIDTH, HEIGHT] = [720, 1280];
const picture = (width: number, height: number) =>
  ({ width, height, close: () => undefined }) as unknown as ImageBitmap;
const film = picture(1920, 1080);
/** Another one for each test, as what is made of it is kept. */
let cover: ImageBitmap;

/** A canvas that writes down which pictures land where, and in which order. */
function canvas() {
  const pictures: Painted[] = [];
  const done: string[] = [];
  const saved: string[] = [];
  const context = {
    canvas: { width: WIDTH, height: HEIGHT },
    filter: "none",
    globalAlpha: 1,
    fillStyle: "",
    font: "",
    measureText: (text: string) => ({ width: text.length * 12 }),
    drawImage: (what: unknown, ...numbers: number[]) => {
      done.push("picture");
      pictures.push({
        what,
        from: numbers.slice(0, -4),
        to: numbers.slice(-4),
        filter: context.filter,
      });
    },
    fillText: () => done.push("text"),
    save: () => saved.push(context.filter),
    restore: () => (context.filter = saved.pop()!),
  };
  const only = new Proxy(context as unknown as Record<string, unknown>, {
    get: (known, key: string) =>
      key in known
        ? known[key]
        : (known[key] = vi.fn(() => {
            if (key === "clip") done.push("clip");
          })),
  });
  return {
    width: 0,
    height: 0,
    pictures,
    done,
    context: only,
    getContext: () => only,
  };
}
let made: ReturnType<typeof canvas>[] = [];
beforeEach(() => {
  made = [];
  cover = picture(1400, 1400);
  vi.stubGlobal("document", {
    createElement: () => {
      const next = canvas();
      made.push(next);
      return next;
    },
  });
});
afterEach(() => {
  clearPicture(ART);
  clearPicture("picture");
  vi.unstubAllGlobals();
});

const talk = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Talk", 60, "talk.mp4", 1920, 1080),
  frameMode: "card",
  captionStyle: "clean",
  cues: [{ id: "a", start: 0, end: 20, text: "Always readable" }],
  ...changes,
});
const podcast = (changes: Partial<Project> = {}): Project =>
  talk({
    width: 1400,
    height: 1400,
    audioOnly: true,
    artwork: ART,
    waveform: { peaks: [1], duration: 60, levels: "8".repeat(1_200) },
    ...changes,
  });
function paint(project: Project, video: unknown = film, clip?: Clip) {
  const screen = canvas();
  const boxes = drawFrame(
    screen.context as unknown as CanvasRenderingContext2D,
    video as HTMLCanvasElement,
    project,
    3,
    WIDTH,
    HEIGHT,
    clip,
  );
  return { ...screen, boxes };
}
const boxOf = (project: Project) => {
  const { x, y, width, height } = pictureArea(project, WIDTH, HEIGHT);
  return [x, y, width, height];
};

describe("a video on a card", () => {
  it("is on top of a soft copy of itself", () => {
    const project = talk();
    const { pictures, done } = paint(project);
    expect(pictures.map(({ what }) => what)).toEqual([film, film]);
    expect(pictures[0].filter).toMatch(/blur/);
    expect(pictures[1].filter).toBe("none");
    expect(pictures[1].to).toEqual(boxOf(project));
    // Its corners are round, and everything of the video is inside of them.
    expect(done.slice(0, 3)).toEqual(["picture", "clip", "picture"]);
    const [, , width, height] = pictures[1].from;
    expect(width / 1920).toBeCloseTo(1, 1);
    expect(height / 1080).toBeCloseTo(1, 1);
  });

  it("can have a plain color around it", () => {
    const { pictures } = paint(talk({ frameBackground: "solid" }));
    expect(pictures).toHaveLength(1);
  });

  it("is cut to the shape of the card where that is another one", () => {
    const project = talk({ cardShape: "1:1", cropX: 0 });
    const [, card] = paint(project).pictures;
    const [x, y, width, height] = card.from;
    expect([x, y]).toEqual([0, 0]);
    expect(width).toBeCloseTo(height, 0);
    expect(card.to[2]).toBeCloseTo(card.to[3], 0);
    expect(
      paint({ ...project, cropX: 100 }).pictures[1].from[0],
    ).toBeGreaterThan(800);
  });

  it("gets the look of the project, and so does what is around it", () => {
    const { pictures } = paint(talk({ look: "mono" }));
    expect(pictures[0].filter).toMatch(/grayscale|saturate/);
    expect(pictures[1].filter).toMatch(/grayscale|saturate/);
  });

  it("makes room for a picture that has the other half", () => {
    setPicture("picture", picture(800, 800));
    const broll = [
      { id: "picture", start: 0, end: 9, prompt: "", fit: "half" as const },
    ];
    const { pictures } = paint(talk({ broll }));
    // No card in there, and nothing soft around it either.
    expect(pictures.filter(({ what }) => what === film)).toHaveLength(1);
  });
});

describe("a recording without video", () => {
  it("shows its cover art, whatever is in the player", () => {
    setPicture(ART, cover);
    const project = podcast();
    const empty = { videoWidth: 0, videoHeight: 0, readyState: 4 };
    for (const video of [null, empty, film]) {
      const { pictures } = paint(project, video);
      expect(pictures.at(-1)).toMatchObject({ what: cover, filter: "none" });
      expect(pictures.at(-1)!.to).toEqual(boxOf(project));
      expect(pictures.some(({ what }) => what === film)).toBe(false);
    }
  });

  it("blurs what is behind only once", () => {
    setPicture(ART, cover);
    const project = podcast();
    paint(project);
    expect(made).toHaveLength(2);
    expect(made[0].pictures[0].filter).toMatch(/blur/);
    expect(paint(project).pictures[0].what).toBe(made[1]);
    expect(made).toHaveLength(2);
    // Another look needs another one.
    paint(podcast({ look: "mono" }));
    expect(made).toHaveLength(4);
  });

  it("has its wave above the picture and below the words", () => {
    setPicture(ART, cover);
    const project = podcast();
    const { boxes, done } = paint(project);
    expect(boxes.wave).toEqual(waveArea(project, WIDTH, HEIGHT));
    expect(done.lastIndexOf("picture")).toBeLessThan(done.indexOf("text"));
    const card = pictureArea(project, WIDTH, HEIGHT);
    expect(boxes.wave!.y).toBeGreaterThan(card.y + card.height);
    expect(boxes.caption!.y).toBeGreaterThan(
      boxes.wave!.y + boxes.wave!.height * 0.9,
    );
    expect(paint(podcast({ waveStyle: "none" })).boxes.wave).toBeUndefined();
    expect(paint(talk()).boxes.wave).toBeUndefined();
  });

  it("waits for a cover that is still being read", () => {
    const { pictures, boxes } = paint(podcast());
    expect(pictures).toEqual([]);
    expect(boxes.caption).toBeDefined();
  });
});
