import { afterEach, expect, it, vi } from "vitest";
import { abortableMediaTask, waitForMediaEvent } from "../src/lib/media-wait";
import { exportSize } from "../src/lib/export-settings";
afterEach(() => vi.useRealTimers());
it("uses even social dimensions at both export resolutions", () => {
  expect(exportSize("9:16", 720)).toEqual({ width: 720, height: 1280 });
  expect(exportSize("9:16", 1080)).toEqual({ width: 1080, height: 1920 });
  expect(exportSize("16:9", 1080)).toEqual({ width: 1920, height: 1080 });
  expect(exportSize("1:1", 720)).toEqual({ width: 720, height: 720 });
  expect(exportSize("4:5", 1080)).toEqual({ width: 1080, height: 1350 });
});
it("cancels a loading or seeking video immediately and removes listeners", async () => {
  vi.useFakeTimers();
  const target = new EventTarget(),
    controller = new AbortController();
  const removed = vi.spyOn(target, "removeEventListener");
  const wait = waitForMediaEvent(
    target,
    "seeked",
    controller.signal,
    10000,
    () => {},
  );
  const result = expect(wait).rejects.toMatchObject({ name: "AbortError" });
  controller.abort();
  await result;
  expect(removed).toHaveBeenCalledWith("seeked", expect.any(Function));
  expect(vi.getTimerCount()).toBe(0);
});
it("handles synchronous readiness, decode failure and timeout without orphan timers", async () => {
  vi.useFakeTimers();
  const target = new EventTarget(),
    signal = new AbortController().signal;
  await waitForMediaEvent(target, "loadeddata", signal, 10, () =>
    target.dispatchEvent(new Event("loadeddata")),
  );
  await expect(
    waitForMediaEvent(target, "loadeddata", signal, 10, () =>
      target.dispatchEvent(new Event("error")),
    ),
  ).rejects.toThrow("decode");
  const pending = expect(
    waitForMediaEvent(target, "seeked", signal, 10, () => {}),
  ).rejects.toThrow("seek timed out");
  await vi.advanceTimersByTimeAsync(10);
  await pending;
  expect(vi.getTimerCount()).toBe(0);
});
it("never starts a media operation when already cancelled", async () => {
  const controller = new AbortController();
  controller.abort();
  const begin = vi.fn();
  await expect(
    waitForMediaEvent(
      new EventTarget(),
      "loadeddata",
      controller.signal,
      10000,
      begin,
    ),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(begin).not.toHaveBeenCalled();
});
it("playback promises cannot block cancellation or exceed their timeout", async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const cancelled = expect(
    abortableMediaTask(new Promise(() => {}), controller.signal),
  ).rejects.toMatchObject({ name: "AbortError" });
  controller.abort();
  await cancelled;
  const timed = expect(
    abortableMediaTask(new Promise(() => {}), new AbortController().signal, 50),
  ).rejects.toThrow("playback could not start");
  await vi.advanceTimersByTimeAsync(50);
  await timed;
  expect(vi.getTimerCount()).toBe(0);
});
it("something that watches itself can take as long as it needs", async () => {
  vi.useFakeTimers();
  const { promise, resolve } = Promise.withResolvers<string>();
  const { signal } = new AbortController();
  const waiting = abortableMediaTask(promise, signal, Infinity);
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(3_600_000);
  resolve("there");
  await expect(waiting).resolves.toBe("there");
});
