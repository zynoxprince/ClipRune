import { afterEach, describe, expect, it, vi } from "vitest";
import { brollAlpha } from "@/lib/broll";
import { coverOf, filmAt, filmStill, saveCover } from "@/lib/cover";
import { demoProject } from "@/lib/demo";
import { headlineAlpha } from "@/lib/overlay-render";
import { clearPicture, getPicture } from "@/lib/picture-registry";
import { drawFrame } from "@/lib/render";
import type { Clip, Project } from "@/lib/types";
import { moveTo } from "@/lib/video-moves";
import { textIn } from "./helpers/texts";

vi.mock("@/lib/render", () => ({ drawFrame: vi.fn() }));
const { stillOf, withPeople, files } = vi.hoisted(() => ({
  stillOf: vi.fn(),
  withPeople: vi.fn(),
  files: new Map<string, Blob>(),
}));
vi.mock("@/lib/source-still", () => ({ stillOf }));
vi.mock("@/lib/one-cutout", () => ({ withPeople }));
vi.mock("@/lib/broll-store", () => ({
  findBrollFile: async (_: string, id: string) => files.get(id),
  followBrollImages: () => ({ at: () => undefined, release: () => undefined }),
}));

const project: Project = {
  ...demoProject(),
  headlineSeconds: 3,
  motion: "push",
  progressBar: "bottom",
};
const clip: Clip = {
  id: "one",
  title: "The water",
  start: 10,
  end: 30,
  score: 0,
  reason: "",
  cuts: [{ start: 18, end: 22, kind: "manual" }],
};
const text = { title: true, captions: false };

describe("cover pictures", () => {
  it.each([5, 10, 20, 29.9, 40])(
    "have their title at any moment (%s s)",
    (time) => {
      const cover = coverOf(project, clip, time, text);
      expect(cover.clip.headline).toBe("The water");
      expect(headlineAlpha(cover.project, cover.clip, time)).toBe(1);
    },
  );

  it("prefer the title that is on the screen, and can do without", () => {
    const titled = { ...clip, headline: "  It is the water  " };
    expect(coverOf(project, titled, 12, text).clip.headline).toBe(
      "It is the water",
    );
    expect(
      coverOf(project, titled, 12, { ...text, title: false }).clip.headline,
    ).toBeUndefined();
  });

  it("have captions on request, and nothing that moves", () => {
    const cover = coverOf(project, clip, 12, text).project;
    expect(cover.cues).toEqual([]);
    expect(cover).toMatchObject({ motion: "none", progressBar: "none" });
    expect(
      coverOf(project, clip, 12, { ...text, captions: true }).project.cues,
    ).toBe(project.cues);
  });

  it("have the texts of their moment, already all there", () => {
    const written: Clip = {
      ...clip,
      texts: [
        {
          ...{ id: "a", start: 11, end: 14, text: "Look", x: 50, y: 30 },
          ...{ size: 6, style: "box", color: "accent", animation: "type" },
        },
      ],
    };
    const { texts } = coverOf(project, written, 11, text).clip;
    expect(texts).toEqual([{ ...written.texts![0], animation: "none" }]);
    expect(coverOf(project, clip, 11, text).clip.texts).toBeUndefined();
  });

  it("say it in the language in which the clip is seen", () => {
    const written: Clip = {
      ...{ ...clip, headline: "It is the water" },
      texts: [textIn("note", "Look", { start: 10, end: 30 })],
      translated: {
        Spanish: { headline: "Es el agua", texts: { note: "Mira" } },
      },
    };
    const spanish = { ...project, captionLanguage: "Spanish" as const };
    const words = (project: Project, options = text) => {
      const cover = coverOf(project, written, 12, options).clip;
      return [cover.headline, cover.texts?.[0].text];
    };
    expect(words(project)).toEqual(["It is the water", "Look"]);
    expect(words(spanish)).toEqual(["Es el agua", "Mira"]);
    expect(words(spanish, { ...text, title: false })).toEqual([
      undefined,
      "Mira",
    ]);
  });

  it("show a cutaway at its best, wherever in it the moment is", () => {
    const broll = [
      { id: "a", start: 9, end: 12, prompt: "a" },
      { id: "b", start: 14, end: 17, prompt: "b" },
    ];
    const at = (time: number) =>
      coverOf({ ...project, broll }, clip, time, text).project.broll!;
    for (const time of [9, 11.95]) {
      expect(at(time).map(({ id }) => id)).toEqual(["a"]);
      expect(brollAlpha(at(time)[0], time)).toBe(1);
    }
    expect(at(13)).toEqual([]);
  });
});

describe("saving a cover", () => {
  afterEach(() => vi.unstubAllGlobals());
  const picture = new Blob(["picture"], { type: "image/jpeg" });
  const canvas = (saved: Blob | null) => {
    const sizes: number[][] = [];
    const element = {
      width: 0,
      height: 0,
      getContext: () => ({}),
      toBlob(done: (blob: Blob | null) => void) {
        sizes.push([element.width, element.height]);
        done(saved);
      },
    };
    vi.stubGlobal("document", { createElement: () => element });
    return sizes;
  };

  it("waits until a video shows the moment it was sent to", async () => {
    const sizes = canvas(picture);
    vi.mocked(drawFrame).mockClear();
    vi.stubGlobal("requestAnimationFrame", (then: () => void) =>
      setTimeout(then, 1),
    );
    const video = Object.assign(new EventTarget(), {
      currentSrc: "blob:video",
      seeking: true,
      currentTime: 5,
    });
    const arrive = async () => {
      video.seeking = false;
      video.dispatchEvent(new Event("seeked"));
      await new Promise((resolve) => setTimeout(resolve, 20));
    };
    // It is on its way, and goes on to another moment from there.
    moveTo(video as unknown as HTMLVideoElement, 12);
    const saving = saveCover(
      video as unknown as HTMLVideoElement,
      { ...project, demo: undefined },
      clip,
      11,
      text,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(drawFrame).not.toHaveBeenCalled();
    await arrive();
    expect(video.currentTime).toBe(12);
    video.seeking = true;
    await arrive();
    expect(await saving).toBe(picture);
    expect(drawFrame).toHaveBeenCalledOnce();
    expect(vi.mocked(drawFrame).mock.lastCall![1]).toBe(video);
    // What the video shows counts, not what was known when saving started.
    expect(vi.mocked(drawFrame).mock.lastCall![3]).toBe(12);
    expect(sizes).toEqual([[1080, 1920]]);
  });

  it("finds the people in the picture if something is behind them", async () => {
    canvas(picture);
    const video = Object.assign(new EventTarget(), {
      ...{ currentSrc: "blob:video", seeking: false, currentTime: 12 },
      ...{ readyState: 4 },
    }) as unknown as HTMLVideoElement;
    const own = { ...project, demo: undefined };
    withPeople.mockReset().mockImplementation(async (_, __, draw) => {
      draw({ picture: "the picture", cutout: "somebody" });
    });
    const last = () => vi.mocked(drawFrame).mock.lastCall!;
    await saveCover(video, own, clip, 12, text);
    expect(withPeople).not.toHaveBeenCalled();
    expect(last()[1]).toBe(video);
    const colored = { ...own, behindPeople: "color" } as const;
    vi.mocked(drawFrame).mockClear();
    await saveCover(video, colored, clip, 12, text);
    expect(withPeople.mock.lastCall!.slice(0, 2)).toEqual([
      video,
      { rim: true, area: { x: 0, y: 0, width: 1, height: 1 } },
    ]);
    expect(drawFrame).toHaveBeenCalledOnce();
    expect(last()[1]).toBe("the picture");
    expect(last()[7]).toMatchObject({ cutout: "somebody" });
    // Nobody gets a cover that shows the room instead.
    withPeople.mockRejectedValue(new Error("Offline."));
    await expect(saveCover(video, colored, clip, 12, text)).rejects.toThrow(
      "Offline.",
    );
    expect(drawFrame).toHaveBeenCalledOnce();
  });

  it("has the picture that is behind them ready before that", async () => {
    canvas(picture);
    const url = "data:image/jpeg;base64,AAAA";
    const beach = { close: vi.fn() };
    vi.stubGlobal("createImageBitmap", async () => beach);
    vi.mocked(drawFrame)
      .mockClear()
      .mockImplementationOnce(() => {
        expect(getPicture(url)).toBe(beach);
        return {} as never;
      });
    const look = { behindPeople: "picture", behindPicture: url } as const;
    const own = { ...project, demo: undefined, ...look };
    await saveCover(null, own, clip, 12, text);
    expect(drawFrame).toHaveBeenCalledOnce();
    clearPicture(url);
  });

  it("says so when the browser cannot save the picture", async () => {
    canvas(null);
    await expect(saveCover(null, project, clip, 11, text)).rejects.toThrow(
      "Your browser could not save this picture.",
    );
    expect(vi.mocked(drawFrame).mock.lastCall![3]).toBe(11);
  });

  it("shows the moment of a video that is over it", async () => {
    canvas(picture);
    const film = { seconds: 9, from: 2 };
    const broll = [{ id: "waves", start: 15, end: 26, prompt: "", film }];
    const media = new Blob(["waves"]);
    const still = { shows: "waves" };
    files.set("waves", media);
    stillOf.mockResolvedValue(still);
    // Four of the seconds until then were cut.
    await saveCover(null, { ...project, broll }, clip, 24, text);
    const [file, moment, size] = stillOf.mock.lastCall!;
    expect([file, moment, size]).toEqual([media, 7, 1920]);
    const { films } = vi.mocked(drawFrame).mock.lastCall![7]!;
    expect(films!(broll[0])).toBe(still);
    expect(films!({ ...broll[0], id: "other" })).toBeUndefined();
  });
});

describe("a video on a cover", () => {
  const film = { seconds: 9 };
  const broll = [
    { id: "a", start: 10, end: 12, prompt: "a" },
    { id: "b", start: 14, end: 17, prompt: "b", film },
  ];
  const look = (id: string) =>
    filmStill("one", { id, moment: 1 }, 100, new AbortController().signal);

  it("is only looked for where there is one", () => {
    expect(filmAt(broll, clip, 11)).toBeUndefined();
    expect(filmAt(broll, clip, 13)).toBeUndefined();
    expect(filmAt(undefined, clip, 15)).toBeUndefined();
    expect(filmAt(broll, clip, 15.5)).toEqual({ id: "b", moment: 1.5 });
  });

  it("is seen as it begins if there is no picture of its moment", async () => {
    files.clear();
    expect(await look("b")).toBeUndefined();
    files.set("b", new Blob(["b"]));
    stillOf.mockResolvedValue(null);
    expect(await look("b")).toBeUndefined();
    stillOf.mockRejectedValue(new Error("Broken."));
    expect(await look("b")).toBeUndefined();
  });
});
