import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSoundMatcher,
  type HeardFile,
  type MatchRequest,
  type MatchResponse,
} from "../src/lib/match-sounds";
import { NoAudioError } from "../src/lib/no-audio-error";

let worker: {
  onmessage: ((event: { data: MatchResponse }) => void) | null;
  onerror: (() => void) | null;
  postMessage: ReturnType<typeof vi.fn<(request: MatchRequest) => void>>;
  terminate: ReturnType<typeof vi.fn>;
};
const reply = (data: MatchResponse) => worker.onmessage!({ data });
beforeEach(() => {
  vi.stubGlobal(
    "Worker",
    vi.fn(function () {
      worker = {
        ...{ onmessage: null, onerror: null },
        ...{ postMessage: vi.fn(), terminate: vi.fn() },
      };
      return worker;
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const heard = (loudness: number): HeardFile => ({
  waveform: { peaks: [1], duration: 1, loudness: [loudness] },
  ...{ fine: Float32Array.of(1), isUneven: false },
});
const [video, recording] = [new Blob(["video"]), new Blob(["recording"])];
const fits = [{ start: 0, end: 9, from: 3, pace: 1 }];

describe("comparing two sounds", () => {
  it("listens to both of them at the same time, and then compares", async () => {
    const matcher = createSoundMatcher();
    const [one, other] = [vi.fn(), vi.fn()];
    const seen = matcher.listen(video, { duration: 60, onProgress: one });
    const played = matcher.listen(recording, {
      ...{ duration: 90, onProgress: other },
    });
    expect(worker.postMessage.mock.calls).toEqual([
      [{ id: 0, type: "listen", source: video, duration: 60 }],
      [{ id: 1, type: "listen", source: recording, duration: 90 }],
    ]);
    reply({ id: 1, type: "progress", share: 0.4 });
    expect(other).toHaveBeenCalledExactlyOnceWith(0.4);
    expect(one).not.toHaveBeenCalled();
    // The shorter one is done first.
    reply({ id: 1, type: "heard", heard: heard(20) });
    reply({ id: 0, type: "heard", heard: heard(30) });
    expect(await seen).toEqual({ id: 0, ...heard(30) });
    expect(await played).toEqual({ id: 1, ...heard(20) });

    const found = matcher.fit(await seen, await played, [12]);
    expect(worker.postMessage).toHaveBeenLastCalledWith({
      ...{ id: 2, type: "fit", video: 0, recording: 1, breaks: [12] },
    });
    reply({ id: 2, type: "found", fits });
    expect(await found).toBe(fits);
    // Nothing fits, and that is an answer, too.
    const nothing = matcher.fit(await played, await seen);
    expect(worker.postMessage.mock.lastCall![0]).toMatchObject({ breaks: [] });
    reply({ id: 3, type: "found", fits: [] });
    expect(await nothing).toEqual([]);
    expect(worker.terminate).not.toHaveBeenCalled();
  });

  it("goes on with one of them if the other one cannot be read", async () => {
    const matcher = createSoundMatcher();
    const listen = (source: Blob) => matcher.listen(source, { duration: 1 });
    const [silent, broken, fine] = [video, recording, video].map(listen);
    reply({ id: 0, type: "failed", message: "", isSilent: true });
    await expect(silent).rejects.toBeInstanceOf(NoAudioError);
    const message = "This browser cannot decode it.";
    reply({ id: 1, type: "failed", message, isSilent: false });
    await expect(broken).rejects.toThrow(message);
    await expect(broken).rejects.not.toBeInstanceOf(NoAudioError);
    // Late news about something that has failed matters to nobody.
    reply({ id: 1, type: "progress", share: 0.5 });
    reply({ id: 2, type: "progress", share: 0.5 });
    reply({ id: 2, type: "heard", heard: heard(18) });
    expect(await fine).toMatchObject({ id: 2 });
  });

  it("stops one of them if nobody wants it anymore", async () => {
    const matcher = createSoundMatcher();
    const controller = new AbortController();
    const { signal } = controller;
    const seen = matcher.listen(video, { duration: 1 });
    const played = matcher.listen(recording, { duration: 1, signal });
    controller.abort();
    await expect(played).rejects.toMatchObject({ name: "AbortError" });
    expect(worker.postMessage).toHaveBeenLastCalledWith({
      ...{ id: 1, type: "stop" },
    });
    // It may have been ready at the same moment.
    reply({ id: 1, type: "heard", heard: heard(20) });
    reply({ id: 0, type: "heard", heard: heard(30) });
    expect(await seen).toMatchObject({ id: 0 });
    const calls = worker.postMessage.mock.calls.length;
    const late = matcher.listen(recording, { duration: 1, signal });
    await expect(late).rejects.toMatchObject({ name: "AbortError" });
    expect(worker.postMessage).toHaveBeenCalledTimes(calls);
    expect(worker.terminate).not.toHaveBeenCalled();
  });

  it("has nothing to stop once it knows a file", async () => {
    const matcher = createSoundMatcher();
    const controller = new AbortController();
    const { signal } = controller;
    const seen = matcher.listen(video, { duration: 1, signal });
    reply({ id: 0, type: "heard", heard: heard(30) });
    await seen;
    controller.abort();
    expect(worker.postMessage).toHaveBeenCalledOnce();
  });

  it("ends everything when nobody needs it anymore", async () => {
    const matcher = createSoundMatcher();
    const works = [
      matcher.listen(video, { duration: 1 }),
      matcher.fit({ id: 0 }, { id: 1 }),
    ];
    matcher.close();
    matcher.close();
    expect(worker.terminate).toHaveBeenCalledOnce();
    works.push(matcher.listen(recording, { duration: 1 }));
    for (const work of works)
      await expect(work).rejects.toMatchObject({ name: "AbortError" });
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
  });

  it("says so if it cannot start at all", async () => {
    const matcher = createSoundMatcher();
    const work = matcher.listen(video, { duration: 1 });
    worker.onerror!();
    const reason = "What compares sounds could not load.";
    await expect(work).rejects.toThrow(reason);
    await expect(matcher.fit({ id: 0 }, { id: 1 })).rejects.toThrow(reason);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });
});
