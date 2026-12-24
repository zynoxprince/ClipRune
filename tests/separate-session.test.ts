import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  HeardFile,
  MatchRequest,
  MatchResponse,
} from "../src/lib/match-sounds";
import { readSound } from "../src/lib/read-sound";
import {
  createSeparateSession,
  isReady,
  placedItems,
  shareOf,
  type SeparateSession,
  type SeparateState,
} from "../src/lib/separate-session";
import { SOUND_WISHES } from "../src/lib/separate-sound";

vi.mock("../src/lib/read-sound", () => ({ readSound: vi.fn() }));
const reads = vi.mocked(readSound);

/** Every worker that was started, the last one first. */
const workers: {
  onmessage: ((event: { data: MatchResponse }) => void) | null;
  onerror: (() => void) | null;
  postMessage: ReturnType<typeof vi.fn<(request: MatchRequest) => void>>;
  terminate: ReturnType<typeof vi.fn>;
}[] = [];
beforeEach(() => {
  workers.length = 0;
  reads.mockReset();
  reads.mockImplementation(async (file) => ({
    ...{ media: file, duration: file.size },
  }));
  vi.stubGlobal(
    "Worker",
    vi.fn(function () {
      workers.unshift({
        ...{ onmessage: null, onerror: null },
        ...{ postMessage: vi.fn(), terminate: vi.fn() },
      });
      return workers[0];
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const settled = () => new Promise((resolve) => setTimeout(resolve));
const asked = () => workers[0].postMessage.mock.calls.map(([call]) => call);
const reply = async (data: MatchResponse) => {
  workers[0].onmessage!({ data });
  await settled();
};
const known = (seconds: number, isUneven = false): HeardFile => ({
  waveform: { peaks: [1], duration: seconds, loudness: [18] },
  ...{ fine: Float32Array.of(1), isUneven },
});
/** What was asked last about the file with these many bytes. */
const idOf = (size: number) =>
  asked().findLast((one) => one.type === "listen" && one.source.size === size)!
    .id;
const hear = (size: number, isUneven?: boolean) =>
  reply({ id: idOf(size), type: "heard", heard: known(size, isUneven) });

/** A video of 60 seconds. Files are as long as they have bytes. */
const SECONDS = 60;
const media = new Blob(["v".repeat(SECONDS)]);
const file = (name: string, seconds: number, lastModified = 1) =>
  new File(["r".repeat(seconds)], name, { lastModified });
const open = (breaks: number[] = []) => {
  const session = createSeparateSession({ media, seconds: SECONDS, breaks });
  session.open();
  return session;
};
const only = (session: SeparateSession) => {
  const { items } = session.state();
  expect(items).toHaveLength(1);
  return items[0];
};
const fits = [{ start: 0, end: 50, from: 3, pace: 1 }];

describe("recordings that were made next to a video", () => {
  it("are found in it, as soon as both were heard", async () => {
    const session = open([20]);
    const news = vi.fn();
    const stop = session.subscribe(news);
    expect(asked()).toEqual([
      { id: 0, type: "listen", source: media, duration: SECONDS },
    ]);
    await reply({ id: 0, type: "progress", share: 0.5 });
    expect(session.state().own).toEqual({ stage: "listening", share: 0.5 });

    const recording = file("ZOOM0001.WAV", 90);
    session.add([recording]);
    expect(only(session)).toMatchObject({
      ...{ name: "ZOOM0001.WAV", stage: "reading", share: 0 },
    });
    await settled();
    expect(asked()[1]).toEqual({
      ...{ id: 1, type: "listen", source: recording, duration: 90 },
    });
    await reply({ id: 1, type: "progress", share: 0.4 });
    const working = only(session);
    expect(working).toMatchObject({
      ...{ stage: "listening", share: 0.4, duration: 90 },
    });
    if (working.stage !== "listening") throw new Error("It should listen.");
    // 36 of 90 seconds of the one, and 30 of 60 seconds of the other
    expect(shareOf(working, session.state().own, SECONDS)).toBeCloseTo(0.44);
    // It is heard, but the video goes on for a while.
    await hear(90);
    const heard = only(session);
    expect(heard).toMatchObject({ stage: "listening", share: 1, duration: 90 });
    expect(asked()).toHaveLength(2);
    await hear(SECONDS);
    // Nobody hears anything while the place is looked for.
    if (heard.stage !== "listening") throw new Error("It should listen.");
    expect(only(session)).toBe(heard);
    expect(shareOf(heard, session.state().own, SECONDS)).toBe(1);
    expect(session.state().own).toMatchObject({
      ...{ stage: "heard", waveform: { duration: SECONDS } },
      fine: Float32Array.of(1),
    });
    expect(asked()[2]).toEqual({
      ...{ id: 2, type: "fit", video: 0, recording: 1, breaks: [20] },
    });
    await reply({ id: 2, type: "found", fits });
    const item = only(session);
    expect(item).toEqual({
      ...{ id: item.id, name: "ZOOM0001.WAV", stage: "ready" },
      ...{ media: recording, duration: 90, ...known(90), found: fits },
    });
    const count = news.mock.calls.length;
    expect(count).toBeGreaterThan(5);
    stop();
    session.remove(item.id);
    expect(news).toHaveBeenCalledTimes(count);
  });

  it("are read one after the other, but do not wait for the video", async () => {
    const session = open();
    session.add([file("a.wav", 70), file("b.wav", 80)]);
    await settled();
    expect(reads).toHaveBeenCalledOnce();
    const { onProgress } = reads.mock.calls[0][1];
    onProgress(0.3);
    // Too late: it is listened to already.
    await reply({ id: idOf(70), type: "progress", share: 0.5 });
    expect(session.state().items).toMatchObject([
      { name: "a.wav", stage: "listening", share: 0.5 },
      { name: "b.wav", stage: "reading", share: 0 },
    ]);
    await hear(70);
    expect(reads).toHaveBeenCalledTimes(2);
    await hear(80);
    expect(asked().filter(({ type }) => type === "fit")).toEqual([]);
    await hear(SECONDS);
    expect(asked().filter(({ type }) => type === "fit")).toMatchObject([
      { video: 0, recording: 1 },
      { video: 0, recording: 2 },
    ]);
  });

  it("tell how far it is while a file is converted", async () => {
    const session = open();
    const { promise, resolve } =
      Promise.withResolvers<Awaited<ReturnType<typeof readSound>>>();
    reads.mockReturnValueOnce(promise);
    const recording = file("old.wma", 30);
    session.add([recording]);
    await settled();
    reads.mock.calls[0][1].onProgress(0.7);
    expect(only(session)).toMatchObject({ stage: "reading", share: 0.7 });
    const converted = new Blob(["w".repeat(33)]);
    resolve({ media: converted, duration: 31 });
    await settled();
    expect(asked()[1]).toMatchObject({ source: converted, duration: 31 });
  });

  it("are only taken once", async () => {
    const session = open();
    session.add([file("a.wav", 70), file("a.wav", 70)]);
    session.add([file("a.wav", 70), file("a.wav", 71)]);
    expect(session.state().items.map(({ name }) => name)).toEqual([
      "a.wav",
      "a.wav",
    ]);
    // Somebody who takes one out can have it again.
    session.remove(session.state().items[0].id);
    session.add([file("a.wav", 70)]);
    expect(session.state().items).toHaveLength(2);
    // Two takes can be called the same, and be as long as each other.
    session.add([file("a.wav", 70, 2)]);
    expect(session.state().items).toHaveLength(3);
  });

  it("can be placed by hand, and go back to where they fit", async () => {
    const session = open();
    session.add([file("a.wav", 90)]);
    await settled();
    await hear(90);
    await hear(SECONDS);
    // There is nothing to place yet.
    const { id } = only(session);
    session.place(id, 3);
    expect(only(session)).not.toHaveProperty("begins");
    await reply({ id: 2, type: "found", fits });
    const placed = () =>
      placedItems(session.state(), SECONDS, SOUND_WISHES).map(
        ({ fits }) => fits,
      );
    expect(placed()).toEqual([[{ start: 0, end: 50, from: 3, pace: 1 }]]);
    session.place(id, 12);
    expect(placed()).toEqual([[{ start: 12, end: 60, from: 0, pace: 1 }]]);
    session.place(id, undefined);
    expect(placed()).toEqual([fits]);
  });

  it("have to be placed by hand if the video has no sound", async () => {
    const session = open();
    session.add([file("a.wav", 90)]);
    await settled();
    await hear(90);
    await reply({ id: 0, type: "failed", message: "", isSilent: true });
    expect(session.state().own).toEqual({ stage: "silent" });
    expect(only(session)).toMatchObject({
      ...{ stage: "ready", found: [], begins: 0 },
    });
    // Neither can anybody compare it with a sound that cannot be read.
    const other = open();
    other.add([file("a.wav", 90)]);
    const problem = "This browser cannot decode it.";
    await reply({ id: 0, type: "failed", message: problem, isSilent: false });
    expect(other.state().own).toEqual({ stage: "failed", problem });
    await hear(90);
    expect(only(other)).toMatchObject({ found: [], begins: 0 });
  });
});

describe("recordings that nobody can use", () => {
  it("say why, and let the next one have its turn", async () => {
    const session = open();
    const problem = "No sound could be read from this file.";
    reads.mockRejectedValueOnce(new Error(problem));
    session.add([file("notes.pdf", 3), file("b.wav", 80), file("c.wav", 9)]);
    await settled();
    const stages = () =>
      session.state().items.map((item) => ({
        stage: item.stage,
        ...("problem" in item && { problem: item.problem }),
      }));
    expect(stages()[0]).toEqual({ stage: "failed", problem });
    expect(stages()[1]).toEqual({ stage: "listening" });
    await reply({ id: idOf(80), type: "failed", message: "", isSilent: true });
    expect(stages().slice(1)).toEqual([
      { stage: "failed", problem: "There is nothing to hear in this file." },
      { stage: "listening" },
    ]);
  });

  it("say so if nothing can compare them", async () => {
    const session = open();
    session.add([file("a.wav", 70)]);
    workers[0].onerror!();
    await settled();
    expect(session.state().own.stage).toBe("failed");
    expect(only(session)).toMatchObject({
      stage: "failed",
      problem: expect.stringContaining("What compares sounds could not load."),
    });
  });
});

describe("work that nobody waits for", () => {
  it("ends with the recording that somebody takes out", async () => {
    const session = open();
    session.add([file("wrong.wav", 70), file("b.wav", 80)]);
    await settled();
    const [{ id }] = session.state().items;
    const { signal } = reads.mock.calls[0][1];
    session.remove(id);
    expect(signal.aborted).toBe(true);
    await settled();
    expect(asked().at(-2)).toEqual({ id: 1, type: "stop" });
    // It is the other one's turn at once.
    expect(asked().at(-1)).toMatchObject({ type: "listen", duration: 80 });
    expect(only(session)).toMatchObject({ name: "b.wav" });
    // One that has not had its turn yet does not get one.
    session.add([file("c.wav", 90)]);
    session.remove(session.state().items[1].id);
    await hear(80);
    expect(reads).toHaveBeenCalledTimes(2);
    expect(only(session)).toMatchObject({ name: "b.wav" });
  });

  it("ends when somebody leaves, and begins again if they come back", async () => {
    const session = createSeparateSession({
      ...{ media, seconds: SECONDS, breaks: [] },
    });
    // Files can be there before anybody listens to them.
    session.add([file("a.wav", 70)]);
    expect(workers).toHaveLength(0);
    session.open();
    session.open();
    expect(workers).toHaveLength(1);
    await settled();
    session.close();
    session.close();
    expect(workers[0].terminate).toHaveBeenCalledOnce();
    await settled();
    expect(only(session).stage).toBe("listening");
    expect(session.state().own.stage).toBe("listening");
    session.open();
    expect(workers).toHaveLength(2);
    await settled();
    await hear(70);
    await hear(SECONDS);
    await reply({ id: 2, type: "found", fits });
    expect(only(session)).toMatchObject({ stage: "ready", found: fits });
  });
});

describe("what is heard of recordings in the end", () => {
  const item = (id: string, changes: object = {}) => ({
    ...{ id, name: `${id}.wav`, stage: "ready" as const, media },
    ...{ duration: 90, ...known(90), found: fits, ...changes },
  });
  const state = (
    ...items: SeparateState["items"][number][]
  ): SeparateState => ({
    items,
    own: { stage: "silent" },
  });
  it("are those that have a place in the video", () => {
    const items = state(
      { id: "x", name: "x.wav", stage: "reading", share: 0 },
      { id: "y", name: "y.wav", stage: "failed", problem: "No." },
      item("nowhere", { found: [] }),
      item("found"),
      item("gone", { begins: 70 }),
      item("placed", { begins: 55, found: [] }),
      item("first", { begins: 0 }),
    );
    const placed = placedItems(items, SECONDS, SOUND_WISHES);
    expect(placed.map(({ id, fits }) => ({ id, fits }))).toEqual([
      { id: "found", fits },
      { id: "placed", fits: [{ start: 55, end: 60, from: 0, pace: 1 }] },
      { id: "first", fits: [{ start: 0, end: 60, from: 0, pace: 1 }] },
    ]);
    expect(items.items.filter(isReady)).toHaveLength(5);
  });

  it("are heard on both sides, if one side has too little of them", () => {
    const items = state(item("even"), item("uneven", { isUneven: true }));
    const isMono = (wish?: boolean) =>
      placedItems(items, SECONDS, { ...SOUND_WISHES, isMono: wish }).map(
        ({ isMono }) => isMono,
      );
    expect(isMono()).toEqual([false, true]);
    expect(isMono(true)).toEqual([true, true]);
    expect(isMono(false)).toEqual([false, false]);
  });

  it("are as loud as the video, and as loud as somebody wants", () => {
    const items = state(item("a"));
    const gain = (volume: number, own = items.own) =>
      placedItems({ ...items, own }, SECONDS, { ...SOUND_WISHES, volume })[0]
        .gain;
    const loud = { ...known(60).waveform, loudness: [15] };
    const own = { stage: "heard", waveform: loud } as const;
    const louder = { ...own, fine: new Float32Array(1) };
    expect(gain(100)).toBeCloseTo(1);
    expect(gain(50)).toBeCloseTo(0.5);
    // Three decibels more
    expect(gain(100, louder)).toBeCloseTo(10 ** (3 / 20));
  });
});
