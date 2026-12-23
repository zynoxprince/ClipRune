import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supervised, type Job } from "../src/lib/supervised";

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const forever = new Promise<never>(() => {});

describe("work that can be called off or get stuck", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function start<T>(work: (job: Job) => Promise<T>) {
    const controller = new AbortController();
    const release = vi.fn();
    const outcome = supervised(work, {
      signal: controller.signal,
      silence: 1000,
      stuck: () => new Error("Stuck"),
      release,
    });
    // Tests look at it later than it can fail.
    outcome.catch(() => {});
    return { outcome, release, abort: () => controller.abort() };
  }

  it("returns what it makes, and lets go of everything once", async () => {
    const { outcome, release, abort } = start(async ({ touch }) => {
      for (let i = 0; i < 5; i++) {
        await later(900);
        touch();
      }
      return "done";
    });
    await vi.advanceTimersByTimeAsync(5000);
    await expect(outcome).resolves.toBe("done");
    expect(release).toHaveBeenCalledTimes(1);
    abort();
    await vi.advanceTimersByTimeAsync(5000);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("fails like the work does", async () => {
    const { outcome, release } = start(async () => {
      throw new Error("Broken");
    });
    await expect(outcome).rejects.toThrow("Broken");
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("ends right away when nobody waits anymore", async () => {
    const { outcome, release, abort } = start(() => forever);
    abort();
    expect(release).toHaveBeenCalledTimes(1);
    await expect(outcome).rejects.toMatchObject({ name: "AbortError" });
  });

  it("ends when nothing happens for too long", async () => {
    const { outcome, release } = start(() => forever);
    await vi.advanceTimersByTimeAsync(990);
    expect(release).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    await expect(outcome).rejects.toThrow("Stuck");
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("says why it ended, not what failed because of that", async () => {
    let failed = false;
    const { outcome, release, abort } = start(async ({ check }) => {
      await later(500);
      try {
        check();
      } finally {
        failed = true;
      }
    });
    abort();
    await expect(outcome).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(600);
    expect(failed).toBe(true);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("does not even begin if it was called off before", async () => {
    const work = vi.fn(async () => "done");
    const release = vi.fn();
    await expect(
      supervised(work, {
        signal: AbortSignal.abort(),
        silence: 1000,
        stuck: () => new Error("Stuck"),
        release,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(work).not.toHaveBeenCalled();
    expect(release).not.toHaveBeenCalled();
  });
});
