import { describe, expect, it } from "vitest";
import { captionsOfParts } from "../src/lib/part-captions";
import type { SpeechChunk } from "../src/lib/transcript";

/** Two videos in one source: four seconds, then six. */
const source = {
  parts: [
    { name: "a.mp4", start: 0 },
    { name: "b.mp4", start: 4 },
  ],
  duration: 10,
};
const chunk = (
  start: number | null,
  end: number | null,
  text: string,
  speaker?: number,
): SpeechChunk => ({
  text,
  timestamp: [start, end] as [number, number | null],
  speaker,
});
const facts = (chunks: SpeechChunk[], project: typeof source = source) =>
  captionsOfParts(chunks, project).map(({ start, end, text }) => [
    start,
    end,
    text,
  ]);

describe("captions of several videos", () => {
  it("end where a video does, even in the middle of a sentence", () => {
    // Without a pause, a model hears one sentence.
    const heard = [
      chunk(3, 3.6, "and then"),
      chunk(3.6, 3.95, "we"),
      chunk(4.05, 4.6, "left the house"),
    ];
    expect(facts(heard)).toEqual([
      [3, 3.95, "and then we"],
      [4.05, 4.6, "left the house"],
    ]);
  });

  it("share the words of a sentence that was heard across both", () => {
    const heard = [chunk(2, 6, "one two six ten")];
    expect(facts(heard)).toEqual([
      [2, 3.999, "one two"],
      [4, 6, "six ten"],
    ]);
  });

  it("leave a word whole that sounds right where they meet", () => {
    // Most of it is in the second video, so all of it is seen there.
    expect(facts([chunk(3.9, 4.5, "Hello")])).toEqual([[4, 4.5, "Hello"]]);
    expect(facts([chunk(3.4, 4.1, "Bye")])).toEqual([[3.4, 3.999, "Bye"]]);
  });

  it("know who talks, and have an id each", () => {
    const captions = captionsOfParts(
      [chunk(1, 2, "Hello.", 0), chunk(3, 5, "Good morning", 1)],
      source,
    );
    expect(captions.map(({ text, speaker }) => [text, speaker])).toEqual([
      ["Hello.", 0],
      ["Good", 1],
      ["morning", 1],
    ]);
    expect(captions.map(({ id }) => id)).toEqual([
      "speech-0",
      "speech-1",
      "speech-2",
    ]);
  });

  it("cope with times that a model left open", () => {
    expect(
      facts([chunk(1, null, "Hello."), chunk(5, null, "Bye now.")]),
    ).toEqual([
      [1, 3.999, "Hello."],
      [5, 10, "Bye now."],
    ]);
  });

  it("are the same as ever for a single file", () => {
    const heard = [
      chunk(3, 3.6, "and then"),
      chunk(3.6, 4.4, "we"),
      chunk(4.4, 4.6, "left"),
    ];
    const whole = { parts: [], duration: 10 };
    expect(facts(heard, whole)).toEqual([[3, 4.6, "and then we left"]]);
  });
});
