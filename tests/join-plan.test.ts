import { describe, expect, it } from "vitest";
import {
  bitrateFor,
  canCopy,
  fillsFrame,
  frameFor,
  usualEncoding,
  type JoinFacts,
} from "../src/lib/join-plan";

const video = (
  width: number,
  height: number,
  duration = 10,
  encoding?: string,
): JoinFacts => ({ width, height, duration, encoding });

describe("how several videos become one", () => {
  it("keeps pictures as they are if all were made in the same way", () => {
    const [a, b] = ["h264 1080p", "h264 4K"];
    expect(canCopy([video(1920, 1080, 5, a), video(1920, 1080, 9, a)])).toBe(
      true,
    );
    expect(canCopy([video(1920, 1080, 5, a), video(1920, 1080, 9, b)])).toBe(
      false,
    );
    // Two that cannot be moved are not alike because of that.
    expect(canCopy([video(1920, 1080), video(1920, 1080)])).toBe(false);
    expect(canCopy([video(1920, 1080, 5, a), video(1920, 1080)])).toBe(false);
  });

  it("takes the shape that is seen for the longest time", () => {
    const wide = video(1280, 720, 30);
    expect(frameFor([video(1080, 1920, 20), wide])).toEqual({
      width: 1280,
      height: 720,
    });
    expect(
      frameFor([video(1080, 1920, 20), wide, video(720, 1280, 20)]),
    ).toEqual({ width: 1080, height: 1920 });
  });

  it("is as large as the largest one of that shape", () => {
    expect(
      frameFor([video(640, 360, 60), video(1920, 1080, 1), video(480, 480)]),
    ).toEqual({ width: 1920, height: 1080 });
  });

  it("keeps the shape that somebody has worked in", () => {
    const like = { width: 1280, height: 720 };
    const upright = [video(1080, 1920, 90), video(1080, 1920, 20)];
    // Nothing else has that shape anymore, or most videos have another one.
    expect(frameFor(upright, like)).toEqual(like);
    expect(frameFor([...upright, video(1280, 720)], like)).toEqual(like);
    // It grows with a larger picture, but not for one that is hardly larger.
    expect(frameFor([...upright, video(1920, 1080)], like)).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(frameFor([video(1366, 768)], like)).toEqual(like);
    // A little of a picture is cut off before the shape changes.
    expect(frameFor([video(1920, 1088)], like)).toEqual({
      width: 1928,
      height: 1084,
    });
    expect(frameFor([video(3840, 2160)], like)).toEqual({
      width: 2560,
      height: 1440,
    });
    expect(frameFor([], { width: 3840, height: 2160 })).toEqual({
      width: 2560,
      height: 1440,
    });
  });

  it("does not move pictures into a frame of another shape", () => {
    const upright = video(1080, 1920, 5, "h264");
    expect(canCopy([upright, upright])).toBe(true);
    expect(canCopy([upright, upright], { width: 1080, height: 1920 })).toBe(
      true,
    );
    expect(canCopy([upright, upright], { width: 1920, height: 1080 })).toBe(
      false,
    );
  });

  it("knows which pictures are worth to stay as they are", () => {
    const frame = { width: 1920, height: 1080 };
    const [ours, theirs] = ["ours", "theirs"];
    const long = video(1920, 1080, 60, ours);
    expect(usualEncoding([long, video(1920, 1080, 20, theirs)], frame)).toBe(
      ours,
    );
    // Several of one kind count together.
    const short = video(1920, 1080, 25, theirs);
    expect(
      usualEncoding([short, video(1920, 1080, 40, ours), short], frame),
    ).toBe(theirs);
    // Others have to be made anew, whatever they are like.
    expect(usualEncoding([video(1280, 720, 99, ours), short], frame)).toBe(
      theirs,
    );
    expect(usualEncoding([video(1280, 720, 99, ours)], frame)).toBeUndefined();
    expect(usualEncoding([video(1920, 1080, 99)], frame)).toBeUndefined();
    // Nobody saves much time with so little.
    expect(usualEncoding([video(1280, 720, 200, ours), short], frame)).toBe(
      undefined,
    );
  });

  it("is never larger than anybody can see in an export", () => {
    const { width, height } = frameFor([video(3840, 2160), video(1920, 1080)]);
    expect([width, height]).toEqual([2560, 1440]);
    const upright = frameFor([video(2160, 3840), video(1080, 1920)]);
    expect(upright).toEqual({ width: 1440, height: 2560 });
  });

  it("has whole pairs of pixels, which encoders want", () => {
    expect(frameFor([video(853, 479), video(1, 1, 0.1)])).toEqual({
      width: 854,
      height: 480,
    });
    const { width, height } = frameFor([video(4095, 2303)]);
    expect([width % 2, height % 2]).toEqual([0, 0]);
  });

  it("cuts off an edge that nobody misses, but no more than that", () => {
    const frame = video(1920, 1080);
    expect(fillsFrame(video(1280, 720), frame)).toBe(true);
    // Cameras for films are a little wider.
    expect(fillsFrame(video(1920, 1088), frame)).toBe(true);
    expect(fillsFrame(video(1998, 1080), frame)).toBe(false);
    expect(fillsFrame(video(1080, 1920), frame)).toBe(false);
    expect(fillsFrame(video(1440, 1080), frame)).toBe(false);
  });

  it("gives long ones fewer bits, so that they can still be stored", () => {
    const frame = { width: 1920, height: 1080 };
    expect(bitrateFor(frame, 60)).toBe(Math.round(1920 * 1080 * 30 * 0.2));
    const hours = 24 * 3600;
    const bytes = (bitrateFor(frame, hours) * hours) / 8;
    expect(bytes).toBeLessThanOrEqual(6.001 * 1024 ** 3);
    expect(bytes).toBeGreaterThan(5.9 * 1024 ** 3);
  });
});
