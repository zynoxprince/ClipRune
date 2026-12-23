import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LookRequest, LookResponse } from "../src/lib/look-protocol";
import { COLUMNS, ROWS } from "../src/lib/screen-changes";
import {
  findChanges,
  type ScreenInput,
  type SeenScreen,
} from "../src/lib/screen-job";

type Response = LookResponse<SeenScreen>;
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((event: { data: Response }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  requests: LookRequest<ScreenInput>[] = [];
  terminate = vi.fn();
  constructor(
    public url: URL,
    public options: WorkerOptions,
  ) {
    FakeWorker.all.push(this);
  }
  postMessage(message: LookRequest<ScreenInput>) {
    this.requests.push(message);
  }
  send(...messages: Response[]) {
    for (const data of messages) this.onmessage?.({ data });
  }
}

const input: ScreenInput = {
  source: new Blob(["video"]),
  width: 2500,
  height: 900,
  screen: 1600,
  stretches: [
    { first: 10, last: 12 },
    { first: 12, last: 50, jump: true },
  ],
};
const [stretch, jump] = input.stretches;
const looks = [
  { time: 2, changed: [] },
  { time: 2.2, changed: [0, COLUMNS * ROWS - 1] },
  { time: 2.4, changed: [7] },
];

function start() {
  const onProgress = vi.fn();
  const onSeen = vi.fn();
  const { signal } = new AbortController();
  const done = findChanges(input, { signal, onProgress, onSeen });
  return { onProgress, onSeen, done, worker: FakeWorker.all.at(-1)! };
}

beforeEach(() => {
  FakeWorker.all = [];
  vi.useFakeTimers();
  vi.stubGlobal("Worker", FakeWorker);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a look at everything that happens on a screen", () => {
  it("hands on what has changed, stretch by stretch", async () => {
    const { worker, onProgress, onSeen, done } = start();
    expect(worker.options).toEqual({
      type: "module",
      name: "cliprune-screen-changes",
    });
    expect(worker.requests).toEqual([{ type: "look", input }]);
    // A jump takes two looks, however far it goes.
    worker.send({ type: "ready" }, { type: "looked" });
    expect(onProgress).toHaveBeenLastCalledWith({
      stage: "looking",
      done: 1,
      total: 5,
    });
    const after = [
      { time: 2.4, changed: [] },
      { time: 10, changed: [3] },
    ];
    worker.send(
      { type: "seen", stretch: { ...stretch, looks } },
      { type: "seen", stretch: { ...jump, looks: after } },
      { type: "done" },
    );
    await expect(done).resolves.toBeUndefined();
    expect(onSeen.mock.calls).toEqual([
      [{ ...stretch, looks }],
      [{ ...jump, looks: after }],
    ]);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it.each<[string, SeenScreen]>([
    ["another stretch", { first: 10, last: 13, looks }],
    ["a jump instead of a stretch", { ...stretch, jump: true, looks }],
    [
      "a look from before",
      { ...stretch, looks: [{ time: 1.8, changed: [] }, ...looks] },
    ],
    [
      "a look from afterwards",
      { ...stretch, looks: [...looks, { time: 2.6, changed: [] }] },
    ],
    ["looks out of order", { ...stretch, looks: looks.toReversed() }],
    [
      "the same look twice",
      { ...stretch, looks: [looks[0], looks[0], looks[1]] },
    ],
    [
      "a field that is not there",
      { ...stretch, looks: [{ time: 2, changed: [COLUMNS * ROWS] }] },
    ],
    ["half a field", { ...stretch, looks: [{ time: 2, changed: [1.5] }] }],
  ])("does not believe in %s", async (_, stretch) => {
    const { worker, onSeen, done } = start();
    const failed = expect(done).rejects.toThrow(
      "What happens on this screen could not be read.",
    );
    worker.send({ type: "seen", stretch });
    await failed;
    expect(onSeen).not.toHaveBeenCalled();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("says what people can do when it does not work", async () => {
    const broken = start();
    const failed = expect(broken.done).rejects.toThrow(
      "The search for what happens on the screen could not load. Try again, or switch the views by hand.",
    );
    broken.worker.onerror!();
    await failed;
    const slow = start();
    const stuck = expect(slow.done).rejects.toThrow(
      "Looking through the screen stopped responding. Try again, or switch the views by hand.",
    );
    slow.worker.send({ type: "ready" });
    await vi.advanceTimersByTimeAsync(20_000);
    await stuck;
    vi.stubGlobal("Worker", undefined);
    await expect(start().done).rejects.toThrow(
      "This browser cannot look through videos. Switch the views by hand instead.",
    );
  });
});
