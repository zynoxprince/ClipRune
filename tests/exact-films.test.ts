import type { InputVideoTrack } from "mediabunny";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const files = vi.hoisted(() => new Map<string, Blob>());
const openFilm = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/broll-store", () => ({
  findBrollFile: async (_: string, id: string) => files.get(id),
}));
vi.mock("../src/lib/source-film", () => ({ openFilm }));

import { filmTime } from "../src/lib/cutaways";
import { openExactFilms } from "../src/lib/exact-films";
import type { Broll } from "../src/lib/types";
import { film } from "./helpers/films";

/** What was read, from the opening of a decoder to its end. */
type Run = { times: number[]; read: number; isClosed: boolean };
let runs: Run[];
let trouble: unknown;
let sample: Blob;
beforeAll(async () => void (sample = await film()));
beforeEach(() => {
  runs = [];
  trouble = undefined;
  files.clear();
  for (const id of ["one", "two"]) files.set(id, sample);
  openFilm.mockReset();
  openFilm.mockImplementation(async (_: unknown, track: InputVideoTrack) => ({
    at: (times: number[]) => {
      const run: Run = { times, read: 0, isClosed: false };
      runs.push(run);
      return {
        async next() {
          if (trouble) throw trouble;
          if (run.read === times.length) return;
          return { canvas: { shows: times[run.read++], track } };
        },
        close: async () => void (run.isClosed = true),
      };
    },
  }));
});

const cutaway = (
  id: string,
  [start, end]: [number, number],
  seconds: number,
  from = 0,
): Broll => ({
  ...{ id, start, end, prompt: id },
  film: { seconds, ...(from && { from }) },
});
const clip = { start: 0, end: 10 };
const steps = Array.from({ length: 20 }, (_, index) => index / 2);
const openAll = (
  items: Broll[],
  { signal = new AbortController().signal, range = clip } = {},
) =>
  openExactFilms({
    projectId: "project",
    items,
    clip: range,
    times: steps,
    signal,
  });
const shows = (picture: unknown) => (picture as { shows: number }).shows;

describe("the videos of a clip, picture by picture", () => {
  it("are at the right moment whenever something is drawn", async () => {
    const items: Broll[] = [
      cutaway("one", [1, 3], 9, 2),
      { id: "p", start: 3, end: 4, prompt: "a picture" },
      cutaway("two", [5, 9], 60),
    ];
    const faster = { ...clip, speed: 2 };
    for (const range of [clip, faster]) {
      const films = (await openAll(items, { range }))!;
      for (const time of steps) {
        await films.at(time);
        for (const item of items) {
          const picture = films.picture(item);
          const isSeen = !!item.film && time >= item.start && time < item.end;
          expect(!!picture).toBe(isSeen);
          if (isSeen)
            expect(shows(picture)).toBe(
              filmTime(item, item.film!, time, range),
            );
        }
      }
      await films.close();
    }
  });

  it("are read from the beginning again when they start over", async () => {
    const item = cutaway("one", [1, 6], 5, 3);
    const films = (await openAll([item]))!;
    const seen: number[] = [];
    for (const time of steps) {
      await films.at(time);
      const picture = films.picture(item);
      if (picture) seen.push(shows(picture));
    }
    const round = [3, 3.5, 4, 4.5];
    expect(seen).toEqual([...round, ...round, ...round.slice(0, 2)]);
    expect(runs.map(({ times }) => times)).toEqual([
      round,
      round,
      round.slice(0, 2),
    ]);
    // Each of them is closed before the next one begins, and in the end.
    expect(runs.every(({ isClosed }) => isClosed)).toBe(true);
    await films.close();
  });

  it("give back their decoder as soon as they are over", async () => {
    const items = [cutaway("one", [0, 2], 9), cutaway("two", [4, 9], 9)];
    const films = (await openAll(items))!;
    for (const time of [0, 0.5, 1, 1.5]) await films.at(time);
    expect(runs).toHaveLength(1);
    expect(runs[0].isClosed).toBe(false);
    await films.at(2);
    await vi.waitFor(() => expect(runs[0].isClosed).toBe(true));
    await films.at(4);
    expect(runs[1].isClosed).toBe(false);
    await films.close();
    expect(runs[1].isClosed).toBe(true);
    expect(films.picture(items[1])).toBeUndefined();
  });

  it("go on behind another one that covers them for a while", async () => {
    // The first one that is known is the one that is seen.
    const items = [cutaway("two", [3, 5], 30), cutaway("one", [0, 9], 30)];
    const films = (await openAll(items))!;
    const seen: [string, number][] = [];
    for (const time of steps) {
      await films.at(time);
      for (const item of items) {
        const picture = films.picture(item);
        if (picture) seen.push([item.id, shows(picture)]);
      }
    }
    expect(seen).toEqual(
      steps
        .filter((time) => time < 9)
        .map((time) =>
          time >= 3 && time < 5 ? ["two", time - 3] : ["one", time],
        ),
    );
    await films.close();
  });

  it("are left out where their file is missing", async () => {
    files.delete("one");
    const items = [cutaway("one", [0, 2], 9), cutaway("two", [4, 9], 9)];
    const films = (await openAll(items))!;
    expect(films.at(1)).toBeUndefined();
    expect(films.picture(items[0])).toBeUndefined();
    await films.at(4);
    expect(films.picture(items[1])).toBeDefined();
    await films.close();
  });

  it("are only looked at if they are seen in the clip", async () => {
    const films = (await openAll([
      cutaway("one", [30, 40], 9),
      cutaway("two", [4, 9], 9),
    ]))!;
    expect(openFilm).toHaveBeenCalledTimes(1);
    await films.close();
  });

  it("need another way to export if one cannot be read like that", async () => {
    const items = [cutaway("one", [0, 2], 9), cutaway("two", [4, 9], 9)];
    openFilm.mockResolvedValueOnce(null);
    expect(await openAll(items)).toBeNull();
    files.set("two", new Blob(["No video at all."]));
    expect(await openAll(items)).toBeNull();
  });

  it("say which one is broken", async () => {
    const item = cutaway("one", [0, 9], 9);
    const films = (await openAll([item]))!;
    await films.at(0);
    trouble = new Error("Decoding failed.");
    await expect(films.at(0.5)).rejects.toThrow(
      "The B-roll video “one” could not be read. Take it out of your clip, or export with compatibility recording.",
    );
    await films.close();
  });

  it("stop when nobody waits for them anymore", async () => {
    const item = cutaway("one", [0, 9], 9);
    const controller = new AbortController();
    const { signal } = controller;
    const films = (await openAll([item], { signal }))!;
    controller.abort();
    trouble = new Error("Closed.");
    await expect(films.at(0)).rejects.toMatchObject({ name: "AbortError" });
    await films.close();
    await expect(openAll([item], { signal })).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});
