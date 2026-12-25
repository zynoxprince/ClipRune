import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Capture } from "../src/lib/capture";
import { NoAudioError } from "../src/lib/no-audio-error";
import { removeRecording, unusedRecordings } from "../src/lib/recording-store";
import type { ReadTake } from "../src/lib/take-sound";
import { createVoiceSession, type VoiceState } from "../src/lib/voice-session";
import { fakeLocks } from "./helpers/locks";

const { openCapture, recordableKinds, startRecorder, readTake, readVoiceFile } =
  vi.hoisted(() => ({
    openCapture: vi.fn(),
    recordableKinds: vi.fn(),
    startRecorder: vi.fn(),
    readTake: vi.fn(),
    readVoiceFile: vi.fn(),
  }));
vi.mock("../src/lib/capture", () => ({ openCapture, recordableKinds }));
vi.mock("../src/lib/recorder", () => ({ startRecorder }));
vi.mock("../src/lib/take-sound", () => ({ readTake, readVoiceFile }));

const HERE = { facing: "user" } as const;
type Microphone = Capture & { track: { readyState: string } };
function microphone(): Microphone {
  const track = { readyState: "live" };
  return {
    stream: { getAudioTracks: () => [track] } as unknown as MediaStream,
    level: () => 0.5,
    used: {},
    close: vi.fn(() => (track.readyState = "ended")),
    track,
  };
}

/** The recorder of the browser, which hands over what it is told to. */
type Options = Parameters<
  typeof import("../src/lib/recorder").startRecorder
>[1];
let recorder: Options & {
  /** Seconds that it has recorded so far. */
  at: (seconds: number) => void;
  stop: ReturnType<typeof vi.fn>;
};
function recorderOf(_: MediaStream, options: Options) {
  let seconds = 0;
  let over: Promise<void> | undefined;
  const stop = vi.fn(
    () =>
      (over ??= Promise.resolve().then(() => {
        options.onPart(new Blob([`until ${seconds}`]));
        options.onEnd();
      })),
  );
  recorder = { ...options, at: (now) => (seconds = now), stop };
  return { seconds: () => seconds, pause() {}, resume() {}, stop };
}
type Wanted = Parameters<typeof import("../src/lib/take-sound").readTake>[1];
/** A take in which somebody says one word, one second after it began. */
const takeFrom = ({ id, name, at }: Wanted): ReadTake => ({
  ...{ id, name, loudness: -20, speech: [[1, 2]] },
  recorded: new Float32Array(3),
  quieted: new Float32Array(3),
  phrases: [{ from: 1, to: 2, at: at(1) }],
});

/** Whoever waits for a file. Nobody calls it off, unless a test does. */
const converting = {
  signal: new AbortController().signal,
  onProgress: vi.fn(),
};
let locks: ReturnType<typeof fakeLocks>;
let page: EventTarget & { visibilityState: string };
let session: ReturnType<typeof createVoiceSession>;
const at = <Stage extends VoiceState["stage"]>(stage: Stage) =>
  vi.waitFor(() => {
    const state = session.state();
    expect(state.stage).toBe(stage);
    return state as Extract<VoiceState, { stage: Stage }>;
  });
async function ready() {
  const capture = microphone();
  openCapture.mockResolvedValueOnce(capture);
  await session.open(HERE);
  expect(session.state()).toEqual({ stage: "ready", capture });
  return capture;
}
/** Says something from this moment of the clip on, while it plays. */
async function say(begins = 0) {
  const play = vi.fn();
  session.record({ countdown: 0, begins, play });
  await at("recording");
  expect(play).toHaveBeenCalledOnce();
}
async function recorded(begins = 0) {
  await say(begins);
  await session.finish();
  await at("ready");
}
const names = () => session.takes().map(({ name }) => name);
const stored = async () => (await unusedRecordings()).map(({ id }) => id);

beforeEach(() => {
  locks = fakeLocks();
  page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  vi.stubGlobal("navigator", { locks });
  vi.stubGlobal("document", page);
  vi.stubGlobal("MediaRecorder", { isTypeSupported: () => true });
  recordableKinds.mockReturnValue(["voice"]);
  startRecorder.mockImplementation(recorderOf);
  readTake.mockImplementation(async (_: Blob, wanted: Wanted) =>
    takeFrom(wanted),
  );
  readVoiceFile.mockImplementation(
    async (file: File, { id, begins }: { id: string; begins: number }) =>
      takeFrom({ id, name: file.name, begins, at: (time) => begins + time }),
  );
  session = createVoiceSession();
});
afterEach(async () => {
  await session.close();
  vi.useRealTimers();
  locks.closeTab();
  for (const { id } of await unusedRecordings()) await removeRecording(id);
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("a voice over a clip", () => {
  it("counts down, plays the clip, and keeps what was said meanwhile", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const capture = await ready();
    const play = vi.fn();
    session.record({ countdown: 3, begins: 4, play });
    for (const left of [3, 2, 1]) {
      expect(session.state()).toEqual({ stage: "countdown", capture, left });
      expect(startRecorder).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(session.state()).toEqual({ stage: "recording", capture });
    expect(play).toHaveBeenCalledOnce();
    // The clip begins to play a moment after the recorder.
    recorder.at(0.4);
    session.saw(4);
    recorder.at(2.4);
    session.saw(6);
    expect(session.seconds()).toBe(2.4);
    const finished = session.finish();
    expect(session.state().stage).toBe("reading");
    await finished;
    expect(session.state()).toEqual({ stage: "ready", capture });
    const [take] = session.takes();
    expect(take.name).toBe("Take 1");
    expect(take.phrases[0].at).toBeCloseTo(4.6, 9);
    const [file, wanted] = readTake.mock.lastCall!;
    expect(await file.text()).toBe("until 2.4");
    expect(wanted.begins).toBe(4);
    // The microphone stays on for the next one.
    expect(capture.close).not.toHaveBeenCalled();
    await recorded();
    expect(names()).toEqual(["Take 1", "Take 2"]);
    expect(openCapture).toHaveBeenCalledOnce();
  });

  it("can be called off before it begins", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const capture = await ready();
    session.record({ countdown: 3, begins: 0, play: vi.fn() });
    await vi.advanceTimersByTimeAsync(1000);
    session.cancelCountdown();
    expect(session.state()).toEqual({ stage: "ready", capture });
    await vi.advanceTimersByTimeAsync(5000);
    expect(startRecorder).not.toHaveBeenCalled();
    // The next one counts from the beginning again.
    session.record({ countdown: 3, begins: 0, play: vi.fn() });
    expect(session.state()).toMatchObject({ left: 3 });
  });

  it("goes on for a moment when the clip is over", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await ready();
    await say();
    session.ended();
    await vi.advanceTimersByTimeAsync(700);
    expect(session.state().stage).toBe("recording");
    await vi.advanceTimersByTimeAsync(200);
    await at("ready");
    expect(names()).toEqual(["Take 1"]);
    // Whoever does not want to wait for it can stop right away.
    await say();
    session.ended();
    await session.finish();
    await at("ready");
    // Nothing of that ends the next one, which has begun by then.
    await say();
    await vi.advanceTimersByTimeAsync(2000);
    expect(session.state().stage).toBe("recording");
    expect(names()).toEqual(["Take 1", "Take 2"]);
    // The clip can end once more, if somebody has gone back in it.
    session.ended();
    await vi.advanceTimersByTimeAsync(500);
    session.ended();
    // Only a countdown can be called off.
    session.cancelCountdown();
    await vi.advanceTimersByTimeAsync(500);
    expect(session.state().stage).toBe("recording");
    await vi.advanceTimersByTimeAsync(400);
    await at("ready");
    expect(names()).toHaveLength(3);
  });

  it("ends when the browser gives up, with what there is", async () => {
    await ready();
    await say();
    recorder.at(3);
    recorder.onPart(new Blob(["until then"]));
    recorder.onEnd();
    await at("ready");
    expect(names()).toEqual(["Take 1"]);
  });

  it("is not interrupted by a file, nor is a countdown", async () => {
    await ready();
    const file = new File([], "Voice.wav");
    session.record({ countdown: 3, begins: 0, play: vi.fn() });
    await session.addFile(file, 0, converting);
    expect(session.state().stage).toBe("countdown");
    session.cancelCountdown();
    await say();
    await session.addFile(file, 0, converting);
    expect(session.state().stage).toBe("recording");
    await session.finish();
    await at("ready");
    expect(names()).toEqual(["Take 1"]);
    expect(readVoiceFile).not.toHaveBeenCalled();
  });

  it("ends when somebody leaves the tab, and says so", async () => {
    await ready();
    await say();
    page.dispatchEvent(new Event("visibilitychange"));
    expect(session.state().stage).toBe("recording");
    page.visibilityState = "hidden";
    page.dispatchEvent(new Event("visibilitychange"));
    expect(await at("ready")).toMatchObject({
      note: "It ended when you left this tab.",
    });
    expect(names()).toEqual(["Take 1"]);
    // The next thing that somebody does is another matter.
    page.visibilityState = "visible";
    await recorded();
    expect(session.state()).not.toMatchObject({ note: expect.anything() });
  });

  it("ends before it takes too much memory", async () => {
    await ready();
    await say();
    recorder.at(599);
    recorder.onPart(new Blob(["much"]));
    expect(session.state().stage).toBe("recording");
    recorder.at(601);
    recorder.onPart(new Blob(["more"]));
    expect((await at("ready")).note).toMatch(/up to 10 minutes long/);
    expect(names()).toEqual(["Take 1"]);
  });

  it("does not keep a take in which nobody says anything", async () => {
    await ready();
    readTake.mockRejectedValueOnce(new NoAudioError("Nothing was heard."));
    await recorded();
    expect(session.state()).toMatchObject({ problem: "Nothing was heard." });
    expect(session.takes()).toEqual([]);
    locks.closeTab();
    expect(await stored()).toEqual([]);
  });

  it("keeps the file of a take that cannot be read", async () => {
    await ready();
    readTake.mockRejectedValueOnce(new Error("Cannot decode"));
    await recorded();
    expect(session.state()).toMatchObject({
      problem: expect.stringContaining("It is kept with your recordings"),
    });
    expect(await stored()).toHaveLength(1);
  });
});

describe("the microphone", () => {
  it("may not be there, or not be allowed", async () => {
    openCapture.mockRejectedValueOnce(new DOMException("", "NotAllowedError"));
    await session.open(HERE);
    expect(session.state()).toEqual({
      stage: "closed",
      problem: expect.stringContaining("may not use your microphone yet"),
    });
    // A file does not need one.
    await session.addFile(new File([], "Narration"), 2, converting);
    expect(session.state()).toMatchObject({ stage: "closed" });
    expect(names()).toEqual(["Narration"]);
    expect(session.takes()[0].phrases[0].at).toBe(3);
    // Somebody can allow it in the meantime.
    await ready();
    recordableKinds.mockReturnValue([]);
    await session.open(HERE);
    expect(session.state()).toMatchObject({
      problem: expect.stringContaining("This browser cannot record here"),
    });
  });

  it("can be another one, whose answer counts even if it comes first", async () => {
    const { promise, resolve } = Promise.withResolvers<Capture>();
    const late = microphone();
    openCapture.mockReturnValueOnce(promise);
    const first = session.open(HERE);
    expect(session.state()).toEqual({ stage: "opening" });
    const capture = await ready();
    resolve(late);
    await first;
    expect(late.close).toHaveBeenCalledOnce();
    expect(session.state()).toEqual({ stage: "ready", capture });
    // The one before is turned off.
    await ready();
    expect(capture.close).toHaveBeenCalledOnce();
  });

  it("can still be there when the one before is refused", async () => {
    const [refused, allowed] = [
      Promise.withResolvers<Capture>(),
      Promise.withResolvers<Capture>(),
    ];
    openCapture
      .mockReturnValueOnce(refused.promise)
      .mockReturnValueOnce(allowed.promise);
    const opening = [session.open(HERE), session.open(HERE)];
    refused.reject(new DOMException("", "NotAllowedError"));
    await opening[0];
    // Somebody may still answer the other question.
    expect(session.state()).toEqual({ stage: "opening" });
    allowed.resolve(microphone());
    await opening[1];
    expect(session.state().stage).toBe("ready");
  });

  it("can change as soon as somebody has finished", async () => {
    await ready();
    await say();
    const last = Promise.withResolvers<void>();
    recorder.stop.mockReturnValueOnce(last.promise);
    recorder.onPart(new Blob(["all of it"]));
    const finished = session.finish();
    // The one before is turned off with that, which is no reason to worry.
    const other = microphone();
    openCapture.mockResolvedValueOnce(other);
    await session.open({ ...HERE, microphone: "other" });
    last.resolve();
    await finished;
    expect(session.state()).toEqual({ stage: "ready", capture: other });
    expect(other.close).not.toHaveBeenCalled();
    expect(names()).toEqual(["Take 1"]);
  });

  it("stays the same while somebody talks", async () => {
    await ready();
    await say();
    await session.open({ ...HERE, microphone: "other" });
    expect(openCapture).toHaveBeenCalledOnce();
    expect(session.state().stage).toBe("recording");
  });

  it("can be gone in the middle of a take, which is still good", async () => {
    const capture = await ready();
    await say();
    recorder.at(5);
    capture.track.readyState = "ended";
    openCapture.mock.lastCall![2].onLost("device");
    expect(await at("closed")).toMatchObject({
      problem: expect.stringContaining("The microphone is gone."),
    });
    expect(names()).toEqual(["Take 1"]);
    expect(await readTake.mock.lastCall![0].text()).toBe("until 5");
    expect(capture.close).toHaveBeenCalledOnce();
  });

  it("can be gone while somebody gets ready", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await ready();
    const play = vi.fn();
    session.record({ countdown: 3, begins: 0, play });
    openCapture.mock.lastCall![2].onLost("device");
    expect(session.state().stage).toBe("closed");
    await vi.advanceTimersByTimeAsync(5000);
    expect(play).not.toHaveBeenCalled();
    expect(startRecorder).not.toHaveBeenCalled();
  });

  it("is of no use to a browser that cannot record", async () => {
    await ready();
    const wanted = { countdown: 0, begins: 0, play: vi.fn() };
    vi.stubGlobal("MediaRecorder", { isTypeSupported: () => false });
    session.record(wanted);
    expect(session.state()).toMatchObject({
      stage: "ready",
      problem: expect.stringContaining("This browser cannot record that."),
    });
    vi.stubGlobal("MediaRecorder", { isTypeSupported: () => true });
    startRecorder.mockImplementationOnce(() => {
      throw new DOMException("", "NotSupportedError");
    });
    session.record(wanted);
    expect(session.state()).toMatchObject({ problem: expect.anything() });
    expect(wanted.play).not.toHaveBeenCalled();
    // Nothing is left of what never was a recording.
    await vi.waitFor(async () => {
      expect((await locks.query()).held).toEqual([]);
      expect(await stored()).toEqual([]);
    });
  });
});

describe("what was said", () => {
  it("can come from a file, also while nobody has allowed a microphone yet", async () => {
    const { promise, resolve } = Promise.withResolvers<Capture>();
    openCapture.mockReturnValueOnce(promise);
    const opening = session.open(HERE);
    const reading = Promise.withResolvers<ReadTake>();
    readVoiceFile.mockReturnValueOnce(reading.promise);
    const adding = session.addFile(new File([], "Voice.wav"), 0, converting);
    expect(session.state()).toEqual({ stage: "reading" });
    // It is allowed in the meantime, but one thing comes after the other.
    const capture = microphone();
    resolve(capture);
    await opening;
    expect(session.state()).toEqual({ stage: "reading", capture });
    session.record({ countdown: 0, begins: 0, play: vi.fn() });
    expect(startRecorder).not.toHaveBeenCalled();
    reading.resolve(
      takeFrom({ id: "1", name: "Voice", begins: 0, at: Number }),
    );
    await adding;
    expect(session.state()).toEqual({ stage: "ready", capture });
    readVoiceFile.mockRejectedValueOnce(new Error("This file is silent."));
    await session.addFile(new File([], "Silence.wav"), 0, converting);
    expect(session.state()).toMatchObject({ problem: "This file is silent." });
    expect(names()).toEqual(["Voice"]);
  });

  it("may have to be converted, which somebody can call off", async () => {
    await ready();
    const memo = new File([], "Memo.amr");
    await session.addFile(memo, 1.5, converting);
    expect(readVoiceFile).toHaveBeenCalledExactlyOnceWith(memo, {
      ...{ id: expect.any(String), begins: 1.5, converting },
    });
    const stopping = new AbortController();
    readVoiceFile.mockImplementationOnce(async () => {
      stopping.abort();
      throw stopping.signal.reason;
    });
    const { signal } = stopping;
    await session.addFile(memo, 0, { ...converting, signal });
    // Nobody has to be told about what they have done themselves.
    expect(session.state().stage).toBe("ready");
    expect(session.state()).not.toMatchObject({ problem: expect.anything() });
    expect(names()).toEqual(["Memo.amr"]);
  });

  it("can move, go, and come back to where it was", async () => {
    await ready();
    for (const begins of [0, 5, 10]) await recorded(begins);
    const begin = () => session.takes().map(({ phrases }) => phrases[0].at);
    expect(begin()).toEqual([1, 6, 11]);
    const [, { id }] = session.takes();
    session.move(id, 7.5, 20);
    expect(begin()).toEqual([1, 7.5, 11]);
    // Some of it always stays in the clip.
    session.move(id, 30, 20);
    expect(begin()[1]).toBeLessThan(20);
    session.remove(id);
    expect(names()).toEqual(["Take 1", "Take 3"]);
    expect(session.removed()?.name).toBe("Take 2");
    session.bringBack();
    expect(names()).toEqual(["Take 1", "Take 2", "Take 3"]);
    expect(session.removed()).toBeUndefined();
    // There is no such take.
    session.remove("nothing");
    expect(names()).toEqual(["Take 1", "Take 2", "Take 3"]);
    expect(session.removed()).toBeUndefined();
    // Nothing gets a name that something else had.
    session.remove(id);
    await recorded();
    expect(names()).toEqual(["Take 1", "Take 3", "Take 4"]);
  });

  it("stays on this device if it was recorded here", async () => {
    await ready();
    expect(session.stays()).toBe(false);
    // Whoever chose a file has that already.
    await session.addFile(new File([], "Voice.wav"), 0, converting);
    expect(session.stays()).toBe(false);
    await recorded();
    expect(session.stays()).toBe(true);
    session.remove(session.takes()[1].id);
    expect(session.stays()).toBe(false);
  });

  it("is only stored for as long as it may be needed", async () => {
    await ready();
    await recorded();
    await recorded();
    session.remove(session.takes()[0].id);
    // It is this tab's business, so no other one offers it.
    expect(await stored()).toEqual([]);
    await session.forget();
    expect(session.takes()).toEqual([]);
    expect(session.removed()).toBeUndefined();
    locks.closeTab();
    expect(await stored()).toEqual([]);
  });

  it("is gone once somebody has taken it out for good", async () => {
    await ready();
    for (const begins of [0, 5, 10]) await recorded(begins);
    const [first, second, third] = session.takes();
    session.remove(first.id);
    // Only one can come back, which is the last one.
    session.remove(second.id);
    expect(session.removed()).toBe(second);
    session.bringBack();
    session.bringBack();
    expect(names()).toEqual(["Take 2", "Take 3"]);
    session.remove(third.id);
    await session.close();
    locks.closeTab();
    expect(await stored()).toEqual([second.id]);
  });

  it("stays with the recordings if the dialog goes by itself", async () => {
    const capture = await ready();
    await recorded();
    const [{ id }] = session.takes();
    await say();
    recorder.at(8);
    await session.close();
    expect(capture.close).toHaveBeenCalledOnce();
    // Without its microphone, it would not hand over the last piece.
    const [stopped] = recorder.stop.mock.invocationCallOrder;
    const [closed] = vi.mocked(capture.close).mock.invocationCallOrder;
    expect(closed).toBeGreaterThan(stopped);
    expect(session.takes()).toEqual([]);
    const all = await unusedRecordings();
    expect(all).toHaveLength(2);
    expect(all.map((recording) => recording.id)).toContain(id);
    // Its last piece is there as well.
    expect(all.map(({ seconds }) => seconds)).toContain(8);
  });

  it("is not lost if the dialog is closed while it gets ready", async () => {
    await ready();
    await say();
    const reading = Promise.withResolvers<ReadTake>();
    readTake.mockReturnValueOnce(reading.promise);
    const finished = session.finish();
    await vi.waitFor(() => expect(readTake).toHaveBeenCalled());
    await session.close();
    expect(await stored()).toEqual([]);
    reading.resolve(takeFrom({ id: "1", name: "", begins: 0, at: Number }));
    await finished;
    expect(session.takes()).toEqual([]);
    expect(await stored()).toHaveLength(1);
    // Whoever opens it again starts anew.
    expect(session.state()).toEqual({ stage: "opening" });
    await ready();
  });

  it("does not come back from a dialog that was closed before", async () => {
    await ready();
    const [old, next] = [
      Promise.withResolvers<ReadTake>(),
      Promise.withResolvers<ReadTake>(),
    ];
    const wanted = { begins: 0, at: Number };
    readVoiceFile
      .mockReturnValueOnce(old.promise)
      .mockReturnValueOnce(next.promise);
    const reading = session.addFile(new File([], "Old.wav"), 0, converting);
    await vi.waitFor(() => expect(readVoiceFile).toHaveBeenCalledOnce());
    await session.close();
    await ready();
    const other = session.addFile(new File([], "New.wav"), 0, converting);
    old.resolve(takeFrom({ id: "1", name: "Old", ...wanted }));
    await reading;
    // It neither appears there, nor does it end what is going on.
    expect(session.takes()).toEqual([]);
    expect(session.state().stage).toBe("reading");
    next.resolve(takeFrom({ id: "2", name: "New", ...wanted }));
    await other;
    expect(names()).toEqual(["New"]);
  });

  it("leaves nothing behind in the page", async () => {
    const [adding, removing] = [
      vi.spyOn(page, "addEventListener"),
      vi.spyOn(page, "removeEventListener"),
    ];
    await ready();
    await recorded();
    expect(adding).toHaveBeenCalledOnce();
    expect(removing).toHaveBeenCalledWith(...adding.mock.calls[0]);
  });

  it("tells everybody who listens", async () => {
    const listener = vi.fn();
    const leave = session.subscribe(listener);
    await ready();
    expect(listener).toHaveBeenCalled();
    leave();
    listener.mockClear();
    await recorded();
    expect(listener).not.toHaveBeenCalled();
  });
});
