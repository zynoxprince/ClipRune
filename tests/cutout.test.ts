import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openCutter } from "../src/lib/cutout";
import type { CutoutAnswer, CutoutRequest } from "../src/lib/cutout-protocol";
import {
  bitmap,
  SmallCanvas,
  stubCanvases,
  type Drawable,
} from "./helpers/small-canvas";

class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((event: { data: CutoutAnswer }) => void) | null = null;
  onerror: (() => void) | null = null;
  requests: CutoutRequest[] = [];
  terminate = vi.fn();
  constructor(
    public url: URL,
    public options: WorkerOptions,
  ) {
    FakeWorker.all.push(this);
  }
  postMessage(request: CutoutRequest, transfer: unknown[]) {
    // The picture is handed over, and not copied once more.
    expect(transfer).toEqual([request.picture]);
    this.requests.push(request);
  }
  send(data: CutoutAnswer) {
    this.onmessage?.({ data });
  }
  answer(id: number) {
    const people = { columns: 1, rows: 1, shares: [1] };
    const mask = bitmap(1, 1, () => [0, 0, 0, 255]);
    this.send({ type: "cut", id, people, mask });
    return mask;
  }
}
const open = () => {
  const cutter = openCutter();
  return { cutter, worker: FakeWorker.all.at(-1)! };
};
/** How something ends that is not over yet. */
const ending = (promise: Promise<unknown>) => {
  const seen = vi.fn();
  promise.then(
    () => seen("done"),
    (error: Error) => seen(error.message),
  );
  return seen;
};
const film = { width: 1920, height: 1080 };
const source = bitmap(
  film.width,
  film.height,
  (x, y) =>
    [
      ...[
        Math.floor((x / film.width) * 255),
        Math.floor((y / film.height) * 255),
      ],
      ...([0, 255] as const),
    ] as never,
);

beforeEach(() => {
  FakeWorker.all = [];
  vi.useFakeTimers();
  stubCanvases();
  vi.stubGlobal("Worker", FakeWorker);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("asking for people in a picture", () => {
  it("sends a small copy of it, and tells whose it was", async () => {
    const { cutter, worker } = open();
    expect(worker.options).toEqual({ type: "module", name: "cliprune-cutout" });
    const first = cutter.cut(source, film, { rim: true, isNew: true });
    const second = cutter.cut(source, film, { blur: 0.02 });
    const [one, two] = worker.requests;
    expect(one).toMatchObject({ rim: true, isNew: true });
    expect(two).toMatchObject({ blur: 0.02, isNew: false });
    expect([one.picture.width, one.picture.height]).toEqual([960, 540]);
    // They can come back in any order.
    const [later, sooner] = [worker.answer(two.id), worker.answer(one.id)];
    const whole = { x: 0, y: 0, width: 1, height: 1 };
    await expect(first).resolves.toMatchObject({ mask: sooner, area: whole });
    await expect(second).resolves.toMatchObject({ mask: later, area: whole });
  });

  it("only shows the part in which somebody can be", async () => {
    const { cutter, worker } = open();
    const area = { x: 0.5, y: 0, width: 0.25, height: 1 };
    const cutting = cutter.cut(source, film, { area });
    const { id, picture } = worker.requests[0];
    // A small part has all of its points.
    expect([picture.width, picture.height]).toEqual([427, 960]);
    const [first, last] = [0, 426].map(
      (x) => (picture as unknown as Drawable).pointAt(x, 5)[0] / 255,
    );
    expect(first).toBeCloseTo(0.5, 1);
    expect(last).toBeCloseTo(0.75, 1);
    worker.answer(id);
    expect((await cutting).area).toEqual(area);
  });

  it("does not make small pictures bigger", async () => {
    const { cutter, worker } = open();
    const small = new SmallCanvas(320, 180);
    void cutter.cut(small as never, { width: 320, height: 180 });
    const { picture } = worker.requests[0];
    expect([picture.width, picture.height]).toEqual([320, 180]);
  });

  it("is not possible in a browser that is too old", () => {
    vi.stubGlobal("OffscreenCanvas", undefined);
    expect(openCutter).toThrow("Try a current one");
  });
});

describe("a worker that finds people", () => {
  it("has a minute to load what it needs", async () => {
    const { cutter, worker } = open();
    const ready = ending(cutter.ready);
    const cutting = ending(cutter.cut(source, film));
    await vi.advanceTimersByTimeAsync(59_000);
    expect(ready).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ready.mock.lastCall?.[0]).toMatch(/finds people/);
    expect(cutting.mock.lastCall).toEqual(ready.mock.lastCall);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("has less for a picture, and all the time while nobody waits", async () => {
    const { cutter, worker } = open();
    const waiting = ending(cutter.cut(source, film));
    await vi.advanceTimersByTimeAsync(50_000);
    worker.send({ type: "ready" });
    await expect(cutter.ready).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(19_000);
    worker.answer(0);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(waiting.mock.calls).toEqual([["done"]]);
    const next = ending(cutter.cut(source, film));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(next.mock.lastCall?.[0]).toMatch(/takes too long here/);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("tells everybody why it cannot go on", async () => {
    const { cutter, worker } = open();
    const [ready, one, two] = [
      cutter.ready,
      cutter.cut(source, film),
      cutter.cut(source, film),
    ].map(ending);
    worker.send({ type: "failed", message: "No memory." });
    // Nothing that comes later changes that.
    worker.onerror?.();
    await vi.advanceTimersByTimeAsync(0);
    for (const seen of [ready, one, two])
      expect(seen.mock.calls).toEqual([["No memory."]]);
    await expect(cutter.cut(source, film)).rejects.toThrow("No memory.");
    expect(worker.requests).toHaveLength(2);
  });

  it("can fail before it says anything", async () => {
    const { cutter, worker } = open();
    worker.onerror?.();
    await expect(cutter.ready).rejects.toThrow(/finds people/);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it("is gone as soon as nobody needs it", async () => {
    const { cutter, worker } = open();
    const cutting = cutter.cut(source, film);
    cutter.close();
    cutter.close();
    await expect(cutting).rejects.toMatchObject({ name: "AbortError" });
    await expect(cutter.cut(source, film)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(worker.terminate).toHaveBeenCalledOnce();
    // An answer that was on its way comes to nobody.
    worker.answer(0);
    await vi.advanceTimersByTimeAsync(120_000);
  });
});
