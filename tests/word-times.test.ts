import { describe, expect, it } from "vitest";
import { spreadSpeech, wordsDuring } from "@/lib/word-times";
import { spoken } from "./helpers/said";

const near = (times: number[][]) =>
  times.map((time) => time.map((value) => expect.closeTo(value, 6)));

describe("words that nobody has heard one by one", () => {
  it("share the time of their caption by how long they are", () => {
    expect(spreadSpeech(2, 5, ["a", "bbb", "cc"])).toEqual(
      near([
        [2, 2.5],
        [2.5, 4],
        [4, 5],
      ]),
    );
    expect(spreadSpeech(0, 1, [])).toEqual([]);
  });

  it("are not said where it is quiet", () => {
    const quiet: [number, number][] = [
      [0, 1],
      [2, 3],
      [3.5, 4],
      [9, 12],
    ];
    // What is left are two seconds: from 1 to 2, 3 to 3.5 and 4 to 4.5.
    expect(spreadSpeech(0.5, 4.5, ["aa", "aa", "aa", "aa"], quiet)).toEqual(
      near([
        [1, 1.5],
        [1.5, 2],
        [3, 3.5],
        [4, 4.5],
      ]),
    );
    // A word can go on after a short rest, which is then a part of it.
    expect(spreadSpeech(1, 3.5, ["aa", "a"], [[1.5, 2]])).toEqual(
      near([
        [1, 1 + 4 / 3 + 0.5],
        [1 + 4 / 3 + 0.5, 3.5],
      ]),
    );
  });

  it("have nothing to do with the pauses before them", () => {
    const quiet: [number, number][] = [
      [0, 1],
      [4, 4.5],
    ];
    expect(spreadSpeech(3, 5, ["aa", "aa"], quiet)).toEqual(
      near([
        [3, 3.75],
        [3.75, 5],
      ]),
    );
  });

  it("are somewhere even if nothing was heard at all", () => {
    expect(spreadSpeech(2, 4, ["a", "b"], [[0, 9]])).toEqual(
      near([
        [2, 3],
        [3, 4],
      ]),
    );
  });
});

describe("words during some time", () => {
  const words = spoken("one two three four");
  const during = (start: number, end: number) =>
    wordsDuring(words, { start, end }).map(({ text }) => text);
  it("are heard then, at least in part", () => {
    expect(during(0, 9)).toEqual(["one", "two", "three", "four"]);
    expect(during(0.3, 0.6)).toEqual(["one", "two"]);
    expect(during(0.4, 0.5)).toEqual([]);
    expect(during(1.2, 1.3)).toEqual(["three"]);
    expect(wordsDuring(undefined, { start: 0, end: 1 })).toEqual([]);
  });

  it("have some length", () => {
    const short = { text: "x", start: 0.6, end: 0.6 };
    expect(
      wordsDuring([words[0], short, words[2]], { start: 0, end: 2 }),
    ).toEqual([words[0], words[2]]);
  });
});
