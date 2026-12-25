import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeCutter, isOpen, settled } from "./helpers/fake-cutter";
import {
  SmallCanvas,
  SmallVideo,
  stubCanvases,
  type Drawable,
} from "./helpers/small-canvas";

vi.mock("../src/lib/cutout", () => ({ openCutter: () => new FakeCutter() }));

import { cutPictures } from "../src/lib/cut-pictures";
import { withPeople } from "../src/lib/one-cutout";
import type { Cutout } from "../src/lib/cutout-protocol";
import type { FilmPictures } from "../src/lib/source-film";
import {
  createProject,
  type Clip,
  type Project,
  type TextOverlay,
} from "../src/lib/types";

/** Pictures of a film that has so many per second, all in one canvas. */
function filmAt(times: readonly number[], rate: number) {
  const canvas = new SmallCanvas(32, 18);
  const context = canvas.getContext();
  let index = 0;
  let began: number | undefined;
  return {
    close: vi.fn(async () => {}),
    next: vi.fn(async () => {
      if (index >= times.length) return;
      const next = Math.floor(times[index++] * rate) / rate;
      if (next !== began) {
        const red = Math.round(next * rate)
          .toString(16)
          .padStart(2, "0");
        context.fillStyle = `#${red}0000`;
        context.fillRect(0, 0, 32, 18);
      }
      began = next;
      return { canvas, began, duration: 1 / rate } as never;
    }),
  } satisfies FilmPictures;
}
const shown = (canvas: unknown) => (canvas as Drawable).pointAt(3, 3)[0];

const behind = (start: number, end: number): TextOverlay => ({
  ...{ id: "t", start, end, text: "Hello", x: 50, y: 50, size: 10 },
  ...{ style: "shadow", color: "accent", animation: "none", behind: true },
});
const clip = (...texts: TextOverlay[]): Clip => ({
  ...{ id: "a", title: "", start: 0, end: 30, texts },
});
const project = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Talk", 60, "talk.mp4", 1920, 1080),
  ...{ behindPeople: "color", ...changes },
});
const times = Array.from({ length: 6 }, (_, i) => i / 30);

beforeEach(() => {
  FakeCutter.reset();
  stubCanvases();
});
afterEach(() => void vi.unstubAllGlobals());

async function start(
  given = times,
  {
    rate = 30,
    ...options
  }: { rate?: number } & Partial<Parameters<typeof cutPictures>[2]> = {},
) {
  const film = filmAt(given, rate);
  const controller = new AbortController();
  const opening = cutPictures(film, given, {
    ...{ project: project(), clip: clip(), signal: controller.signal },
    ...options,
  });
  opening.catch(() => {});
  const cutter = FakeCutter.last;
  return { film, controller, opening, cutter };
}

describe("people in the pictures of an export", () => {
  it("are looked for in the next one while one is used", async () => {
    const { opening, cutter, film } = await start();
    await cutter.load();
    const pictures = await opening;
    const first = pictures.next();
    await settled();
    await cutter.asked[0].answer();
    const one = await first;
    expect(shown(one!.canvas)).toBe(0);
    expect(one!.cutout).toBeDefined();
    await settled();
    // The second one is on its way, and does not change the first.
    expect(cutter.asked).toHaveLength(2);
    expect(cutter.asked[1].color[0]).toBe(1);
    expect(shown(one!.canvas)).toBe(0);
    expect(isOpen(one!.cutout!)).toBe(true);
    const second = pictures.next();
    await cutter.asked[1].answer();
    expect(shown((await second)!.canvas)).toBe(1);
    expect(isOpen(one!.cutout!)).toBe(false);
    expect(film.next).toHaveBeenCalledTimes(3);
    await pictures.close();
  });

  it("are all there, in order, until the last one", async () => {
    FakeCutter.isQuick = true;
    const { opening, cutter, film } = await start();
    const pictures = await opening;
    const seen: number[] = [];
    for (let at = 0; at < times.length; at++) {
      const { canvas, cutout } = (await pictures.next())!;
      expect(isOpen(cutout!)).toBe(true);
      seen.push(shown(canvas));
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5]);
    expect(cutter.asked.map(({ options }) => !!options.isNew)).toEqual([
      ...[true, false, false, false, false, false],
    ]);
    expect(await pictures.next()).toBeUndefined();
    await pictures.close();
    expect(film.close).toHaveBeenCalledOnce();
  });

  it("are only looked for once in a picture that comes twice", async () => {
    FakeCutter.isQuick = true;
    const { opening, cutter } = await start(times, { rate: 15 });
    const pictures = await opening;
    const cutouts: Cutout[] = [];
    for (let at = 0; at < times.length; at++) {
      const { cutout } = (await pictures.next())!;
      expect(isOpen(cutout!)).toBe(true);
      cutouts.push(cutout!);
    }
    expect(cutter.asked).toHaveLength(3);
    expect(cutouts[0]).toBe(cutouts[1]);
    expect(cutouts[1]).not.toBe(cutouts[2]);
    await pictures.close();
    for (const cutout of cutouts) expect(isOpen(cutout)).toBe(false);
  });

  it("are not looked for where nothing goes by them", async () => {
    FakeCutter.isQuick = true;
    const given = [0, 0.5, 1, 1.5, 2, 2.5, 3];
    const { opening, cutter } = await start(given, {
      ...{
        project: project({ behindPeople: "keep" }),
        clip: clip(behind(1, 2)),
      },
    });
    const pictures = await opening;
    const found: boolean[] = [];
    for (let i = 0; i < given.length; i++)
      found.push(!!(await pictures.next())!.cutout);
    expect(found).toEqual([false, false, true, true, false, false, false]);
    // Half a second is more than from one picture to the next.
    expect(cutter.asked.map(({ options }) => options.isNew)).toEqual([
      ...[true, true],
    ]);
    await pictures.close();
  });

  it("are looked for once more if a text appears in the same picture", async () => {
    FakeCutter.isQuick = true;
    const { opening, cutter } = await start([1, 1 + 1 / 30], {
      ...{ rate: 1, project: project({ behindPeople: "keep" }) },
      clip: clip(behind(1.02, 2)),
    });
    const pictures = await opening;
    expect((await pictures.next())!.cutout).toBeUndefined();
    expect((await pictures.next())!.cutout).toBeDefined();
    expect(cutter.asked).toHaveLength(1);
    await pictures.close();
  });

  it("make an export fail if they cannot be found", async () => {
    const { opening, cutter } = await start();
    await cutter.load();
    const pictures = await opening;
    const next = pictures.next();
    await settled();
    cutter.asked[0].fail(new Error("No memory."));
    await expect(next).rejects.toThrow("No memory.");
    await pictures.close();
    const other = await start();
    other.cutter.fail(new Error("Offline."));
    await expect(other.opening).rejects.toThrow("Offline.");
  });

  it("are not looked for any longer once an export ends", async () => {
    const { opening, cutter, controller, film } = await start();
    await cutter.load();
    const pictures = await opening;
    const next = pictures.next();
    next.catch(() => {});
    await settled();
    controller.abort();
    expect(cutter.close).toHaveBeenCalled();
    await expect(next).rejects.toMatchObject({ name: "AbortError" });
    await pictures.close();
    expect(film.close).toHaveBeenCalledOnce();
    const gone = AbortSignal.abort();
    const { opening: late } = await start(times, { signal: gone }).catch(
      (error) => ({ opening: Promise.reject(error) }),
    );
    await expect(late).rejects.toMatchObject({ name: "AbortError" });
    expect(FakeCutter.all).toHaveLength(1);
  });

  it("are closed if nobody has used them yet", async () => {
    FakeCutter.isQuick = true;
    const made = vi.spyOn(FakeCutter.prototype, "cut");
    const { opening } = await start();
    const pictures = await opening;
    const { cutout } = (await pictures.next())!;
    await settled();
    expect(made).toHaveBeenCalledTimes(2);
    const coming = await (made.mock.results[1].value as Promise<Cutout>);
    await pictures.close();
    expect([isOpen(cutout!), isOpen(coming)]).toEqual([false, false]);
    made.mockRestore();
  });
});

describe("people in a single picture", () => {
  const video = new SmallVideo(64, 36, (_, __, time) => [time, 0, 0, 255]);
  const area = { x: 0, y: 0, width: 1, height: 1 };

  it("are found in what a video shows when it begins", async () => {
    video.currentTime = 7;
    const draw = vi.fn(
      ({ picture, cutout }: { picture: unknown; cutout: Cutout }) => {
        expect([shown(picture), isOpen(cutout)]).toEqual([7, true]);
      },
    );
    const done = withPeople(video as never, { area, rim: true }, draw);
    const cutter = FakeCutter.last;
    // It plays on in the meantime.
    video.currentTime = 9;
    await cutter.load();
    expect(cutter.asked[0].options).toEqual({ area, rim: true });
    const cutout = await cutter.asked[0].answer();
    await done;
    expect(draw).toHaveBeenCalledOnce();
    expect(isOpen(cutout)).toBe(false);
    expect(cutter.close).toHaveBeenCalledOnce();
  });

  it("leave nothing behind if they cannot be found", async () => {
    const canvases = stubCanvases();
    const draw = vi.fn();
    const done = withPeople(video as never, { area }, draw);
    FakeCutter.last.fail(new Error("Offline."));
    await expect(done).rejects.toThrow("Offline.");
    expect(draw).not.toHaveBeenCalled();
    expect(FakeCutter.last.close).toHaveBeenCalledOnce();
    expect(canvases.map(({ width }) => width)).toEqual([1]);
  });
});
