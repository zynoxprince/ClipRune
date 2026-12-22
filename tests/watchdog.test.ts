import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWatchdog } from "../src/lib/watchdog";

describe("a watchdog", () => {
  const onSilence = vi.fn();
  let slept = 0;
  beforeEach(() => {
    vi.useFakeTimers();
    onSilence.mockReset();
    slept = 0;
    const clock = performance.now.bind(performance);
    vi.spyOn(performance, "now").mockImplementation(() => clock() + slept);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  /** As after sleeping: the clock went on, but no timer had a turn. */
  const oversleep = (milliseconds: number) => {
    slept += milliseconds;
  };

  it("speaks up once nothing was heard for long enough", () => {
    const watchdog = createWatchdog(onSilence);
    vi.advanceTimersByTime(60_000);
    expect(onSilence).not.toHaveBeenCalled();
    watchdog.expect(20_000);
    vi.advanceTimersByTime(19_999);
    watchdog.expect(20_000);
    vi.advanceTimersByTime(19_999);
    expect(onSilence).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onSilence).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(60_000);
    expect(onSilence).toHaveBeenCalledOnce();
  });
  it("is quiet once it is stopped", () => {
    const watchdog = createWatchdog(onSilence);
    watchdog.expect(20_000);
    watchdog.stop();
    vi.advanceTimersByTime(60_000);
    expect(onSilence).not.toHaveBeenCalled();
  });
  it("gives work that could not run the same time again, but only once", () => {
    const watchdog = createWatchdog(onSilence);
    watchdog.expect(20_000);
    oversleep(300_000);
    vi.advanceTimersByTime(20_000);
    expect(onSilence).not.toHaveBeenCalled();
    vi.advanceTimersByTime(19_999);
    expect(onSilence).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onSilence).toHaveBeenCalledOnce();

    // Timers of a hidden tab can be late every time, and it can still be stuck.
    watchdog.expect(20_000);
    oversleep(300_000);
    vi.advanceTimersByTime(20_000);
    oversleep(300_000);
    vi.advanceTimersByTime(20_000);
    expect(onSilence).toHaveBeenCalledTimes(2);
  });
  it("forgives again after there was news", () => {
    const watchdog = createWatchdog(onSilence);
    for (let night = 0; night < 3; night++) {
      watchdog.expect(20_000);
      oversleep(300_000);
      vi.advanceTimersByTime(20_000);
    }
    expect(onSilence).not.toHaveBeenCalled();
  });
});
