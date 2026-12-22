import { describe, it, expect } from "vitest";
import { chooseRecordingMime } from "../src/lib/record-clip";
describe("export codec negotiation", () => {
  it("uses native MP4 when the browser supports it", () =>
    expect(
      chooseRecordingMime(
        "mp4",
        (mime) => mime === "video/mp4;codecs=avc1,mp4a.40.2",
      ),
    ).toBe("video/mp4;codecs=avc1,mp4a.40.2"));
  it("falls back to WebM capture for local MP4 conversion", () =>
    expect(chooseRecordingMime("mp4", (mime) => mime.includes("vp8"))).toBe(
      "video/webm;codecs=vp8,opus",
    ));
  it("never mislabels native MP4 as WebM", () =>
    expect(
      chooseRecordingMime("webm", (mime) => mime === "video/mp4"),
    ).toBeUndefined());
});
