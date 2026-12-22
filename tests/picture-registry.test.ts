import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPicture,
  getPicture,
  HOLD_MS,
  holdPictures,
  isMissing,
  onPictureChange,
  pictureVersion,
  setPicture,
} from "@/lib/picture-registry";

const picture = () =>
  ({ width: 4, height: 4, close: vi.fn() }) as unknown as ImageBitmap;

describe("decoded pictures", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    for (const id of ["a", "b"]) clearPicture(id);
    vi.useRealTimers();
  });

  it("tells who draws them about every change", () => {
    const changed = vi.fn();
    const stop = onPictureChange(changed);
    const before = pictureVersion();
    const first = picture();
    setPicture("a", first);
    setPicture("a", first);
    expect(getPicture("a")).toBe(first);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(pictureVersion()).toBe(before + 1);
    stop();
    clearPicture("a");
    expect(changed).toHaveBeenCalledTimes(1);
    expect(getPicture("a")).toBeUndefined();
  });

  it("frees a picture when another one takes its place", () => {
    const [first, second] = [picture(), picture()];
    setPicture("a", first);
    setPicture("a", second);
    expect(first.close).toHaveBeenCalledTimes(1);
    expect(second.close).not.toHaveBeenCalled();
  });

  it("remembers that one is not on this device", () => {
    expect(isMissing("a")).toBe(false);
    setPicture("a", null);
    expect(isMissing("a")).toBe(true);
    expect(getPicture("a")).toBeUndefined();
    setPicture("a", picture());
    expect(isMissing("a")).toBe(false);
  });

  it("keeps what anybody holds, and drops the rest after a while", () => {
    const [a, b] = [picture(), picture()];
    const preview = holdPictures(["a", "b"]);
    const thisExport = holdPictures(["b"]);
    setPicture("a", a);
    setPicture("b", b);
    preview();
    preview();
    expect(getPicture("a")).toBe(a);
    vi.advanceTimersByTime(HOLD_MS);
    expect(getPicture("a")).toBeUndefined();
    expect(a.close).toHaveBeenCalledTimes(1);
    expect(getPicture("b")).toBe(b);
    thisExport();
    vi.advanceTimersByTime(HOLD_MS);
    expect(b.close).toHaveBeenCalledTimes(1);
  });

  it("does not drop a picture that is needed again in time", () => {
    const a = picture();
    const first = holdPictures(["a"]);
    setPicture("a", a);
    first();
    const second = holdPictures(["a"]);
    vi.advanceTimersByTime(HOLD_MS * 2);
    expect(getPicture("a")).toBe(a);
    second();
  });
});
