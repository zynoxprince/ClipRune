import { afterEach, describe, expect, it, vi } from "vitest";
import { shownSince } from "../src/lib/picture-time";

/** A video that only moves on to its latest picture when it is asked. */
function video(pictures: number[], currentTime: number) {
  const closed = vi.fn();
  vi.stubGlobal(
    "VideoFrame",
    class {
      timestamp = (pictures.length > 1 ? pictures.shift()! : pictures[0]) * 1e6;
      constructor(source: unknown) {
        expect(source).toBe(element);
      }
      close = closed;
    },
  );
  const element = { currentTime } as HTMLVideoElement;
  return { element, closed };
}
afterEach(() => vi.unstubAllGlobals());

describe("the picture that is on screen", () => {
  it("is the latest one, whatever the clock says", () => {
    const { element, closed } = video([5.9, 5.933], 5.97);
    expect(shownSince(element)).toBeCloseTo(5.933, 9);
    expect(closed).toHaveBeenCalledTimes(2);
  });
  it("is unknown if the browser has no idea", () => {
    expect(shownSince(video([0], 12).element)).toBeUndefined();
    vi.stubGlobal("VideoFrame", undefined);
    expect(shownSince({ currentTime: 3 } as HTMLVideoElement)).toBeUndefined();
    vi.stubGlobal(
      "VideoFrame",
      class {
        constructor() {
          throw new DOMException("No picture yet", "InvalidStateError");
        }
      },
    );
    expect(shownSince({ currentTime: 3 } as HTMLVideoElement)).toBeUndefined();
  });
});
