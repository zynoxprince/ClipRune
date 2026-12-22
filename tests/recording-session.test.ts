import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Capture } from "../src/lib/capture";
import { MAX_RECORDING_BYTES, type RecordingKind } from "../src/lib/recording";
import {
  createRecordingSession,
  type RecordingState,
} from "../src/lib/recording-session";
import { removeRecording, unusedRecordings } from "../src/lib/recording-store";
import { fakeLocks } from "./helpers/locks";

const { chooseScreen, openCapture, startRecorder, readSourceFile } = vi.hoisted(
  () => ({
    chooseScreen: vi.fn(),
    openCapture: vi.fn(),
    startRecorder: vi.fn(),
    readSourceFile: vi.fn(),
  }),
);
vi.mock("../src/lib/capture", () => ({ chooseScreen, openCapture }));
vi.mock("../src/lib/recorder", () => ({ startRecorder }));
vi.mock("../src/lib/source-file", () => ({ readSourceFile }));

const HERE = { facing: "user" } as const;
const refused = (name: string, message = "") => new DOMException(message, name);

/** A picture that somebody can stop, or that ends by itself. */
const track = () => {
  const made = {
    readyState: "live",
    stop: vi.fn(() => (made.readyState = "ended")),
    getSettings: () => ({ width: 1280, height: 720 }),
  };
  return made;
};
const streamOf = (...tracks: ReturnType<typeof track>[]) =>
  ({
    getTracks: () => tracks,
    getVideoTracks: () => tracks,
  }) as unknown as MediaStream;
const captureOf = (more: Partial<Capture> = {}): Capture => ({
  stream: streamOf(track()),
  used: {},
  close: vi.fn(),
  ...more,
});

/** Answers that come whenever a test wants them. */
function answer<T>() {
  let give: (value: T) => void = () => {};
  let fail: (error: unknown) => void = () => {};
  const later = new Promise<T>((resolve, reject) => {
    give = resolve;
    fail = reject;
  });
  return { later, give, fail };
}

/** The recorder of the browser, which writes when it is told to. */
type Options = Parameters<
  typeof import("../src/lib/recorder").startRecorder
>[1];
let recorder: Options & { write: (text: string, seconds: number) => void };
let paused: boolean;
function recorderOf(_: MediaStream, options: Options) {
  let seconds = 0;
  let over = false;
  recorder = {
    ...options,
    write(text, at) {
      seconds = at;
      options.onPart(new Blob([text]));
    },
  };
  paused = false;
  return {
    seconds: () => seconds,
    pause: () => (paused = true),
    resume: () => (paused = false),
    async stop() {
      if (over) return;
      over = true;
      // Browsers hand over what is left, and only then say that it ended.
      await Promise.resolve();
      options.onPart(new Blob(["end"]));
      options.onEnd();
    },
  };
}

let locks: ReturnType<typeof fakeLocks>;
let session: ReturnType<typeof createRecordingSession>;
/** Waits until it gets there, and returns what it knows then. */
const at = <Stage extends RecordingState["stage"]>(stage: Stage) =>
  vi.waitFor(() => {
    const state = session.state();
    expect(state.stage).toBe(stage);
    return state as Extract<RecordingState, { stage: Stage }>;
  });
async function ready(kind: RecordingKind = "camera", more?: Partial<Capture>) {
  const capture = captureOf(more);
  openCapture.mockResolvedValueOnce(capture);
  await session.choose(kind, HERE);
  await at("ready");
  return capture;
}
async function recording(script?: string, kind?: RecordingKind) {
  const capture = await ready(kind);
  session.record({ countdown: 0, script });
  await at("recording");
  return capture;
}

beforeEach(async () => {
  locks = fakeLocks();
  vi.stubGlobal("navigator", { locks });
  vi.stubGlobal("MediaRecorder", { isTypeSupported: () => true });
  startRecorder.mockImplementation(recorderOf);
  readSourceFile.mockImplementation(async (media: Blob) => ({
    media,
    duration: 12.5,
  }));
  session = createRecordingSession();
});
afterEach(async () => {
  await session.close();
  vi.useRealTimers();
  locks.closeTab();
  for (const { id } of await unusedRecordings()) await removeRecording(id);
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("from a camera to a finished recording", () => {
  it("counts down, records, and shows what there is", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const capture = captureOf({ cameraAt: 0.64 });
    openCapture.mockResolvedValueOnce(capture);
    await session.choose("camera", HERE);
    expect(session.state()).toMatchObject({ stage: "ready", capture });
    session.record({ countdown: 2, script: "Welcome back! Today…" });
    expect(session.state()).toMatchObject({ stage: "countdown", left: 2 });
    vi.advanceTimersByTime(1_000);
    expect(session.state()).toMatchObject({ stage: "countdown", left: 1 });
    expect(startRecorder).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(session.state()).toMatchObject({ stage: "recording" });
    vi.useRealTimers();

    expect(session.isAtRisk()).toBe(true);
    recorder.write("one ", 2);
    session.pause();
    expect(paused).toBe(true);
    expect(session.state()).toMatchObject({ paused: true });
    session.goOn();
    expect(paused).toBe(false);
    recorder.write("two ", 12);
    expect(session.seconds()).toBe(12);
    await session.finish();
    const { take, note } = await at("review");
    expect(note).toBeUndefined();
    expect(take).toMatchObject({
      name: "Welcome back!",
      seconds: 12.5,
      stored: true,
      cameraAt: 0.64,
    });
    expect(take.file.name).toBe("Welcome back.mp4");
    expect(await take.file.text()).toBe("one two end");
    expect(capture.close).toHaveBeenCalledOnce();
    expect(session.isAtRisk()).toBe(false);
    // It stays in its list until a project has it.
    expect(await unusedRecordings()).toMatchObject([{ id: take.id }]);
  });

  it("lets somebody think again while it counts down", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    openCapture.mockResolvedValueOnce(captureOf());
    await session.choose("camera", HERE);
    session.record({ countdown: 3 });
    session.cancelCountdown();
    vi.advanceTimersByTime(10_000);
    expect(session.state().stage).toBe("ready");
    expect(startRecorder).not.toHaveBeenCalled();
  });

  it("starts over, and only forgets what is hardly anything", async () => {
    await recording();
    recorder.write("Err, ", 3);
    await session.startOver();
    expect(session.state().stage).toBe("ready");
    expect(await unusedRecordings()).toEqual([]);
    session.record({ countdown: 0 });
    recorder.write("A whole minute", 60);
    await session.startOver();
    expect(await unusedRecordings()).toMatchObject([{ seconds: 60 }]);
    // The camera is still on for the next one.
    expect(session.state().stage).toBe("ready");
  });

  it("ends in time for what a project can hold", async () => {
    await recording();
    const huge = new Blob(["all of it"]);
    Object.defineProperty(huge, "size", { value: MAX_RECORDING_BYTES + 1 });
    recorder.onPart(huge);
    expect((await at("review")).note).toMatch(/cannot hold more/);
  });

  it("keeps everything when it is closed in the middle", async () => {
    const capture = await recording();
    recorder.write("one ", 20);
    await session.close();
    expect(capture.close).toHaveBeenCalledOnce();
    expect(session.state()).toEqual({ stage: "choose" });
    const [left] = await unusedRecordings();
    expect(left).toMatchObject({ kind: "camera" });
    await session.look(left);
    const { take } = await at("review");
    expect(await take.file.text()).toBe("one end");
    await session.remove();
    expect(session.state()).toEqual({ stage: "choose" });
    expect(await unusedRecordings()).toEqual([]);
  });

  it("warns as long as something is nowhere but in this tab", async () => {
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => {
      throw refused("QuotaExceededError");
    });
    await recording();
    recorder.write("one ", 20);
    await session.finish();
    const { take } = await at("review");
    expect(take.stored).toBe(false);
    expect(await take.file.text()).toBe("one end");
    expect(session.isAtRisk()).toBe(true);
    vi.restoreAllMocks();
  });
});

describe("when something goes wrong", () => {
  it("says so if the camera cannot be used", async () => {
    openCapture.mockRejectedValueOnce(refused("NotFoundError"));
    await session.choose("camera", HERE);
    expect(session.state()).toMatchObject({
      stage: "choose",
      problem: expect.stringMatching(/^No camera with a microphone/),
    });
  });

  it("goes back quietly if nobody wants to share a screen after all", async () => {
    chooseScreen.mockRejectedValueOnce(
      refused("NotAllowedError", "Permission denied"),
    );
    await session.choose("screen", HERE);
    expect(session.state()).toEqual({ stage: "choose", problem: undefined });
    chooseScreen.mockRejectedValueOnce(refused("NotReadableError"));
    await session.choose("both", HERE);
    expect(session.state()).toMatchObject({
      problem: expect.stringMatching(/^This screen could not be recorded/),
    });
    expect(openCapture).not.toHaveBeenCalled();
  });

  it("turns the screen off when the camera next to it does not start", async () => {
    const shared = track();
    chooseScreen.mockResolvedValueOnce(streamOf(shared));
    openCapture.mockRejectedValueOnce(refused("NotReadableError"));
    await session.choose("both", HERE);
    expect(shared.stop).toHaveBeenCalled();
    expect(session.state()).toMatchObject({
      problem: expect.stringMatching(/^Your camera and microphone could not/),
    });
  });

  it("notices when a device is unplugged", async () => {
    const capture = await ready();
    openCapture.mock.lastCall![2].onLost("device");
    expect(capture.close).toHaveBeenCalled();
    expect(session.state()).toMatchObject({
      stage: "choose",
      problem: expect.stringMatching(/is gone/),
    });
    // In the middle of a recording, what there is counts.
    await recording();
    recorder.write("one ", 20);
    openCapture.mock.lastCall![2].onLost("device");
    expect(await (await at("review")).take.file.text()).toBe("one end");
  });

  it("ends when somebody stops to share the screen", async () => {
    const shared = track();
    chooseScreen.mockResolvedValueOnce(streamOf(shared));
    await recording(undefined, "screen");
    recorder.write("one ", 20);
    openCapture.mock.lastCall![2].onLost("screen");
    await at("review");
    expect(shared.stop).toHaveBeenCalled();
  });

  it("ends when the browser ends it", async () => {
    await recording();
    recorder.write("one ", 20);
    recorder.onEnd();
    await at("review");
  });

  it("explains that this browser cannot record it", async () => {
    vi.stubGlobal("MediaRecorder", { isTypeSupported: () => false });
    await ready();
    session.record({ countdown: 0 });
    const cannot = { problem: expect.stringMatching(/cannot record that/) };
    expect(session.state()).toMatchObject({ stage: "ready", ...cannot });
    vi.stubGlobal("MediaRecorder", { isTypeSupported: () => true });
    startRecorder.mockImplementationOnce(() => {
      throw refused("NotSupportedError");
    });
    session.record({ countdown: 0 });
    expect(session.state()).toMatchObject({ stage: "ready", ...cannot });
    expect(await unusedRecordings()).toEqual([]);
    // Other tabs do not have to think that this one is still at it.
    await vi.waitFor(async () =>
      expect(await locks.query()).toEqual({ held: [] }),
    );
  });

  it("does not make something of nothing", async () => {
    startRecorder.mockImplementationOnce((_: MediaStream, options: Options) => {
      const made = recorderOf(_, options);
      return { ...made, stop: async () => options.onEnd() };
    });
    await recording();
    await session.finish();
    expect(session.state()).toMatchObject({
      stage: "choose",
      problem: expect.stringMatching(/^Nothing was recorded/),
    });
  });

  it("still hands over a file that cannot be read", async () => {
    readSourceFile.mockRejectedValueOnce(new Error("What is this?"));
    await recording();
    recorder.write("one ", 20);
    await session.finish();
    const { take, note } = await at("review");
    expect(note).toMatch(/may be damaged/);
    expect(take.seconds).toBe(20);
    expect(await take.file.text()).toBe("one end");
  });
});

describe("answers that come too late", () => {
  it("do not turn on a camera nobody wants any more", async () => {
    const slow = answer<Capture>();
    const capture = captureOf();
    openCapture.mockReturnValueOnce(slow.later);
    const opening = session.choose("camera", HERE);
    expect(session.state().stage).toBe("opening");
    const voice = await ready("voice");
    slow.give(capture);
    await opening;
    expect(capture.close).toHaveBeenCalled();
    expect(session.state()).toMatchObject({ kind: "voice", capture: voice });
  });

  it("neither blame nor change what somebody does meanwhile", async () => {
    const slow = answer<Capture>();
    openCapture.mockReturnValueOnce(slow.later);
    const opening = session.choose("camera", HERE);
    session.back();
    slow.fail(refused("NotAllowedError"));
    await opening;
    expect(session.state()).toEqual({ stage: "choose" });
  });

  it("do not share a screen after the dialog is closed", async () => {
    const slow = answer<MediaStream>();
    const shared = track();
    chooseScreen.mockReturnValueOnce(slow.later);
    const opening = session.choose("screen", HERE);
    await session.close();
    slow.give(streamOf(shared));
    await opening;
    expect(shared.stop).toHaveBeenCalled();
    expect(openCapture).not.toHaveBeenCalled();
  });

  it("notice that sharing has ended already", async () => {
    const shared = track();
    const slow = answer<Capture>();
    chooseScreen.mockResolvedValueOnce(streamOf(shared));
    openCapture.mockReturnValueOnce(slow.later);
    const opening = session.choose("screen", HERE);
    shared.readyState = "ended";
    const capture = captureOf();
    slow.give(capture);
    await opening;
    expect(capture.close).toHaveBeenCalled();
    expect(session.state()).toEqual({ stage: "choose" });
  });

  it("do not bring back a recording that somebody left", async () => {
    await recording();
    recorder.write("one ", 20);
    await session.close();
    const [left] = await unusedRecordings();
    const slow = answer<{ media: Blob; duration: number }>();
    readSourceFile.mockReturnValueOnce(slow.later);
    const looking = session.look(left);
    await vi.waitFor(() => expect(readSourceFile).toHaveBeenCalled());
    session.back();
    slow.give({ media: new Blob(["one"]), duration: 20 });
    await looking;
    expect(session.state()).toEqual({ stage: "choose" });
  });

  it("keep the screen while another microphone starts", async () => {
    const shared = track();
    chooseScreen.mockResolvedValueOnce(streamOf(shared));
    const first = await ready("screen");
    openCapture.mockResolvedValueOnce(captureOf());
    await session.change({ facing: "user", microphone: "other" });
    expect(first.close).toHaveBeenCalled();
    expect(shared.stop).not.toHaveBeenCalled();
    expect(chooseScreen).toHaveBeenCalledOnce();
    expect(openCapture.mock.lastCall![1]).toMatchObject({
      microphone: "other",
    });
  });
});
