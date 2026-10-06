import { describe, it, expect } from "vitest";
import {
  parseSubtitles,
  serializeSubtitles,
  parseTime,
  formatTime,
  plainTextCues,
  activeCue,
} from "../src/lib/transcript";
const srt =
  "1\n00:00:01,250 --> 00:00:03,500\nHello world.\n\n2\n00:00:04,000 --> 00:00:07,000\nA second\nline.";
describe("subtitle imports", () => {
  it("parses SRT with milliseconds and multiline captions", () => {
    const cues = parseSubtitles(srt);
    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({
      start: 1.25,
      end: 3.5,
      text: "Hello world.",
    });
    expect(cues[1].text).toBe("A second line.");
  });
  it("accepts VTT header, cue identifiers, settings, BOM and CRLF", () => {
    const input =
      "\uFEFFWEBVTT\r\n\r\nintro\r\n00:01.000 --> 00:02.500 align:start\r\n<b>Hello</b> there";
    expect(parseSubtitles(input)[0]).toMatchObject({
      start: 1,
      end: 2.5,
      text: "Hello there",
    });
  });
  it("rejects backwards and invalid cues and clamps source duration", () => {
    expect(
      parseSubtitles("1\n00:03 --> 00:02\nBad\n\n2\ninvalid --> 00:04\nBad"),
    ).toEqual([]);
    expect(parseSubtitles(srt, 5)[1].end).toBe(5);
  });
  it("re-times partial captions to a selected clip", () => {
    const text = serializeSubtitles(parseSubtitles(srt), 2, 5);
    expect(text).toContain("00:00:00,000 --> 00:00:01,500");
    expect(text).toContain("00:00:02,000 --> 00:00:03,000");
  });
  it("round trips VTT and SRT timing", () => {
    for (const vtt of [true, false]) {
      const cues = parseSubtitles(srt);
      expect(
        parseSubtitles(serializeSubtitles(cues, 0, Infinity, vtt)),
      ).toEqual(cues);
    }
  });
  it.each(["\n", "\r\n", "\r"])(
    "keeps all words after blank and whitespace-only caption lines with %j line endings",
    (newline) => {
      const text = [
        "",
        "First paragraph",
        "",
        " \t ",
        "Second paragraph",
        "مرحبا 世界 🌍",
        "",
      ].join(newline);
      const cues = [
        { id: "paragraphs", start: 4, end: 7, text },
        { id: "next", start: 8, end: 10, text: "A separate caption" },
      ];
      for (const vtt of [false, true]) {
        const exported = serializeSubtitles(cues, 5, 9, vtt);
        expect(exported).toContain(
          "First paragraph\nSecond paragraph\nمرحبا 世界 🌍",
        );
        expect(parseSubtitles(exported)).toEqual([
          {
            id: "cue-0",
            start: 0,
            end: 2,
            text: "First paragraph Second paragraph مرحبا 世界 🌍",
          },
          { id: "cue-1", start: 3, end: 4, text: "A separate caption" },
        ]);
      }
      expect(cues[0].text).toBe(text);
    },
  );
  it("carries millisecond rounding into the next minute", () => {
    expect(
      serializeSubtitles([{ id: "a", start: 59.9999, end: 61, text: "Hi" }]),
    ).toContain("00:01:00,000");
  });
  it("handles boundaries and proportional pasted text", () => {
    expect(activeCue(parseSubtitles(srt), 3.5)).toBeUndefined();
    expect(plainTextCues("", 10)).toEqual([]);
    const cues = plainTextCues("First thought. Second thought.", 30);
    expect(cues[0].start).toBe(0);
    expect(cues.at(-1)?.end).toBe(30);
  });
  it("formats hours and parses fractional seconds", () => {
    expect(formatTime(3661)).toBe("1:01:01");
    expect(formatTime(61)).toBe("01:01");
    expect(parseTime("01:02:03,250")).toBe(3723.25);
    expect(parseTime("-1")).toBeNaN();
  });
});

describe("speech caption segmentation", () => {
  it("groups words into short captions and breaks on sentence boundaries", async () => {
    const { speechChunksToCues } = await import("../src/lib/transcript");
    const words =
      "This is a short sentence. Here is another useful thought.".split(" ");
    const cues = speechChunksToCues(
      words.map((text, i) => ({ text, timestamp: [i * 0.4, (i + 1) * 0.4] })),
      10,
    );
    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({
      start: 0,
      end: 2,
      text: "This is a short sentence.",
    });
    expect(cues[1].text).toBe("Here is another useful thought.");
  });
  it("keeps pauses, clamps missing end times, and rejects invalid chunks", async () => {
    const { speechChunksToCues } = await import("../src/lib/transcript");
    const cues = speechChunksToCues(
      [
        { text: "Hello", timestamp: [0, 1] },
        { text: "world", timestamp: [2, 3] },
        { text: "again", timestamp: [3, null] },
        { text: "bad", timestamp: [20, 19] },
      ],
      5,
    );
    expect(cues).toHaveLength(2);
    expect(cues[1]).toMatchObject({ start: 2, end: 5, text: "world again" });
  });
});

describe("caption splitting", () => {
  it("splits text proportionally at an exact playhead and rejects boundaries", async () => {
    const { splitCue } = await import("../src/lib/transcript");
    const cue = { id: "a", start: 2, end: 6, text: "One two three four" };
    expect(splitCue(cue, 4)).toEqual([
      { id: "a", start: 2, end: 4, text: "One two" },
      { id: "a-split", start: 4, end: 6, text: "three four" },
    ]);
    expect(splitCue(cue, 2)).toBeNull();
    expect(splitCue({ ...cue, text: "One" }, 3)).toBeNull();
  });
});
