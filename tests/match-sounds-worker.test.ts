import { beforeAll, describe, expect, it, vi } from "vitest";
import { PEAK_RATE } from "../src/lib/fine-wave";
import type { MatchRequest, MatchResponse } from "../src/lib/match-sounds";
import { fitSounds } from "../src/lib/sound-fit";
import { SOUND_RATE } from "../src/lib/waveform";
import { byClock, fromAfar, talk } from "./fixtures/made-up-talk";
import { wavOf } from "./helpers/wav";

vi.mock("../src/lib/sound-fit", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../src/lib/sound-fit")>();
  return { ...original, fitSounds: vi.fn(original.fitSounds) };
});

/** The worker, with everything that it says. */
const said: MatchResponse[] = [];
const worker = {
  onmessage: null as ((event: { data: MatchRequest }) => Promise<void>) | null,
  postMessage: (message: MatchResponse) => void said.push(message),
};
const ask = async (data: MatchRequest) => {
  said.length = 0;
  await worker.onmessage!({ data });
  return said.filter(({ id }) => id === data.id);
};
beforeAll(async () => {
  vi.stubGlobal("self", worker);
  await import("../src/workers/match-sounds");
});

describe("what listens to files", () => {
  const seconds = 40;
  const sound = talk(seconds + 10, 7);
  // The camera was switched on four seconds after the recorder.
  const camera = wavOf(
    [fromAfar(byClock(sound, { from: 4, pace: 1, seconds }))],
    SOUND_RATE,
  );
  const loud = sound.map((value) => value * 2);
  const recorder = wavOf([loud, new Float32Array(loud.length)], SOUND_RATE);

  it("tells how far it is, and then what it has heard", async () => {
    const news = await ask({
      ...{ id: 4, type: "listen", source: camera, duration: seconds },
    });
    const shares = news.flatMap((one) =>
      one.type === "progress" ? [one.share] : [],
    );
    expect(shares.length).toBeGreaterThan(30);
    expect(shares.length).toBeLessThanOrEqual(100);
    expect(shares).toEqual(shares.toSorted((a, b) => a - b));
    expect(shares.at(-1)).toBeCloseTo(1, 1);
    const last = news.at(-1)!;
    if (last.type !== "heard") throw new Error("Nothing was heard.");
    expect(last.heard.isUneven).toBe(false);
    expect(last.heard.waveform).toMatchObject({
      ...{ duration: seconds, quiet: expect.any(Array) },
    });
    expect(last.heard.waveform.loudness!.length).toBeGreaterThan(30);
    // Somebody can look at it from very near.
    const { fine } = last.heard;
    expect(fine).toHaveLength(seconds * PEAK_RATE);
    expect(Math.max(...fine)).toBe(1);
  });

  it("does not tell every little step", async () => {
    const seconds = 300;
    const long = new Float32Array(seconds * 8000).fill(0.1);
    const news = await ask({
      ...{ id: 14, type: "listen", duration: seconds },
      source: wavOf([long], 8000),
    });
    expect(news.at(-1)).toMatchObject({ type: "heard" });
    expect(news.length).toBeGreaterThan(50);
    expect(news.length).toBeLessThanOrEqual(101);
  });

  it("stops if nobody waits for it anymore", async () => {
    const work = ask({
      ...{ id: 11, type: "listen", source: camera, duration: seconds },
    });
    await worker.onmessage!({ data: { id: 11, type: "stop" } });
    const news = await work;
    expect(news.filter(({ type }) => type === "heard")).toEqual([]);
    expect(news.at(-1)).toMatchObject({ type: "failed", isSilent: false });
    // There is nothing to stop anymore, or yet.
    for (const id of [11, 12])
      await worker.onmessage!({ data: { id, type: "stop" } });
  });

  it("remembers that, to find out where files have the same sound", async () => {
    const news = await ask({
      ...{ id: 5, type: "listen", source: recorder },
      duration: loud.length / SOUND_RATE,
    });
    expect(news.at(-1)).toMatchObject({
      ...{ type: "heard", heard: { isUneven: true } },
    });
    const [found] = await ask({
      ...{ id: 6, type: "fit", video: 4, recording: 5, breaks: [12] },
    });
    if (found.type !== "found") throw new Error("There was no answer.");
    // A video of several files can go on somewhere else from there on.
    expect(vi.mocked(fitSounds).mock.lastCall![2]).toEqual([12]);
    expect(found.fits).toHaveLength(1);
    const [{ start, end, from, pace }] = found.fits;
    expect(start).toBeLessThan(1.5);
    expect(end).toBeGreaterThan(seconds - 1.5);
    expect(from - start * pace).toBeCloseTo(4, 1);
  });

  it("tells files in which nothing is heard from broken ones", async () => {
    const source = wavOf([new Float32Array(3 * SOUND_RATE)], SOUND_RATE);
    const news = await ask({ id: 9, type: "listen", source, duration: 3 });
    expect(news.at(-1)).toMatchObject({ type: "failed", isSilent: true });
  });

  it("says why it could not listen", async () => {
    const broken = await ask({
      ...{ id: 7, type: "listen", source: new Blob(["?"]), duration: 1 },
    });
    expect(broken).toEqual([
      {
        ...{ id: 7, type: "failed", isSilent: false },
        message: "This video's format could not be read.",
      },
    ]);
    const [unknown] = await ask({
      ...{ id: 8, type: "fit", video: 4, recording: 7, breaks: [] },
    });
    expect(unknown).toMatchObject({
      ...{ id: 8, type: "failed", isSilent: false },
      message: "Nobody has listened to this yet.",
    });
  });
});
