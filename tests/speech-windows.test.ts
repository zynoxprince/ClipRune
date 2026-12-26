import { describe, expect, it, vi } from "vitest";
import {
  evenWindows,
  PAUSE_WINDOWS,
  SpeechWindower,
  type WindowRule,
} from "@/lib/quiet-windows";
import { recognizeSpeech } from "@/lib/recognize-speech";
import { speechAudioChunks } from "@/lib/speech-windowing";
import type { Word } from "@/lib/types";
import { placeWords } from "@/lib/word-places";

const RATE = 16000;
/** Somebody who talks at these times, in seconds. */
const voice = (seconds: number, ...talks: [number, number][]) =>
  Float32Array.from({ length: seconds * RATE }, (_, i) =>
    talks.some(([from, to]) => i >= from * RATE && i < to * RATE)
      ? 0.3 * Math.sin(i * 0.15)
      : 0.0005 * Math.sin(i * 0.4),
  );
function windowsOf(samples: Float32Array, rule: WindowRule) {
  const windower = new SpeechWindower(rule);
  const windows = [...speechAudioChunks(samples)].flatMap(({ samples }) =>
    windower.push(samples),
  );
  windows.push(...windower.flush());
  // Nothing is lost, and nothing comes twice.
  let at = 0;
  for (const window of windows) {
    expect(window.startFrame).toBe(at);
    const start = at;
    expect(window.samples.every((v, i) => v === samples[start + i])).toBe(true);
    at += window.samples.length;
  }
  expect(at).toBe(samples.length);
  return windows.map(({ startFrame, samples }) => [
    startFrame / RATE,
    (startFrame + samples.length) / RATE,
  ]);
}

describe("windows that end at pauses", () => {
  it("wait for a real one, but not for the first seconds", () => {
    const sound = voice(24, [0, 4], [5, 10], [10.2, 14], [15, 24]);
    expect(windowsOf(sound, PAUSE_WINDOWS)).toEqual([
      [0, 14.5],
      [14.5, 24],
    ]);
  });
  it("end where it is quietest when nobody pauses", () => {
    const sound = voice(30, [0, 17.4], [17.6, 30]);
    const [[, end], ...others] = windowsOf(sound, PAUSE_WINDOWS);
    expect(end).toBeGreaterThan(17.3);
    expect(end).toBeLessThan(17.7);
    expect(others).toHaveLength(1);
  });
  it("are never longer than a model likes", () => {
    for (const [start, end] of windowsOf(voice(70, [0, 70]), PAUSE_WINDOWS))
      expect(end - start).toBeLessThanOrEqual(20);
    expect(windowsOf(voice(70), PAUSE_WINDOWS).length).toBeLessThan(10);
    expect(windowsOf(voice(3, [0, 3]), PAUSE_WINDOWS)).toEqual([[0, 3]]);
  });
});
it("cuts even windows at the quietest moment before their end", () => {
  const sound = voice(60, [0, 27], [27.3, 55], [55.4, 60]);
  const windows = windowsOf(sound, evenWindows(30, 5));
  expect(windows).toHaveLength(2);
  expect(windows[0][1]).toBeGreaterThan(26.9);
  expect(windows[0][1]).toBeLessThan(27.4);
});

describe("placing words in a sound", () => {
  const word = (text: string, first: number, last: number, says = true) => ({
    ...{ text, first, last, says },
  });
  it("begins and ends them with the voice", () => {
    const sound = voice(4, [0.5, 1.5], [2.2, 3.1]);
    const words = placeWords(
      [word("one", 0.6, 0.8), word("two", 1.2, 1.3), word("three", 2.5, 2.8)],
      sound,
      0,
    );
    expect(words.map(({ text }) => text)).toEqual(["one", "two", "three"]);
    expect(words[0].start).toBeCloseTo(0.5, 1);
    expect(words[0].end).toBe(words[1].start);
    expect(words[1].end).toBeCloseTo(1.5, 1);
    expect(words[2].start).toBeCloseTo(2.2, 1);
    expect(words[2].end).toBeCloseTo(3.1, 1);
  });
  it("divides two of them where it is quietest", () => {
    const sound = voice(2, [0.2, 0.9], [0.96, 1.8]);
    const [one, two] = placeWords(
      [word("one", 0.4, 0.7), word("two", 1.2, 1.5)],
      sound,
      0,
    );
    expect(one.end).toBeCloseTo(0.93, 1);
    expect(two.start).toBe(one.end);
  });
  it("puts nobody's words in a pause, even when they are noticed late", () => {
    const sound = voice(5, [0.5, 1.5], [3, 4]);
    const words = placeWords(
      [word("late", 1.55, 1.75), word("early", 2.6, 3.1)],
      sound,
      0.12,
    );
    expect(words[0].end).toBeLessThan(1.6);
    expect(words[1].start).toBeGreaterThan(2.9);
    for (const { start, end } of words) expect(end).toBeGreaterThan(start);
  });
  it("leaves signs with the word next to them", () => {
    const sound = voice(2, [0, 2]);
    const words = placeWords(
      [
        word("«", 0.1, 0.2, false),
        word("да", 0.4, 0.8),
        word("—", 1, 1, false),
      ],
      sound,
      0,
    );
    expect(words.map(({ text }) => text)).toEqual(["« да —"]);
    expect(placeWords([], sound, 0)).toEqual([]);
    expect(placeWords([word("да", 1, 1.2)], new Float32Array(RATE), 0)).toEqual(
      [],
    );
  });
});

describe("recognizing a long sound", () => {
  const { signal } = new AbortController();
  const said: Word[] = [
    { text: "Hello", start: 1, end: 1.5 },
    { text: "there.", start: 1.5, end: 2 },
  ];
  const windows = evenWindows(30, 5);

  it("puts the words of all windows in one row", async () => {
    const listen = vi.fn(async () => said);
    const [onHeard, onPartial] = [vi.fn(), vi.fn()];
    const sound = voice(50, [0, 28], [29, 50]);
    const output = await recognizeSpeech(
      speechAudioChunks(sound),
      { listen, windows },
      { signal, timesWords: true, onHeard, onPartial },
    );
    expect(listen).toHaveBeenCalledTimes(2);
    expect(output.text).toBe("Hello there. Hello there.");
    expect(output.words).toHaveLength(4);
    const second = output.words![2].start - 1;
    expect(second).toBeGreaterThan(25);
    expect(output.chunks[2]).toEqual({
      text: "Hello",
      timestamp: [second + 1, second + 1.5],
    });
    expect(onPartial.mock.calls.flat()).toEqual([
      { chunks: output.chunks.slice(0, 2), words: output.words!.slice(0, 2) },
      { chunks: output.chunks.slice(2), words: output.words!.slice(2) },
    ]);
    expect(onHeard).toHaveBeenLastCalledWith(sound.length);
  });
  it("does not promise the time of words that nobody can rely on", async () => {
    const onPartial = vi.fn();
    const output = await recognizeSpeech(
      speechAudioChunks(voice(5, [0, 5])),
      { listen: async () => said, windows },
      { signal, timesWords: false, onPartial },
    );
    expect(output).toEqual({
      text: "Hello there.",
      chunks: [
        { text: "Hello", timestamp: [1, 1.5] },
        { text: "there.", timestamp: [1.5, 2] },
      ],
    });
    expect(onPartial).toHaveBeenCalledWith({ chunks: output.chunks });
  });
  it("does not listen to silence", async () => {
    const listen = vi.fn(async () => said);
    const onHeard = vi.fn();
    const output = await recognizeSpeech(
      speechAudioChunks(voice(5)),
      { listen, windows },
      { signal, timesWords: true, onHeard },
    );
    expect(output).toEqual({ text: "", chunks: [], words: [] });
    expect(listen).not.toHaveBeenCalled();
    expect(onHeard).toHaveBeenCalledWith(5 * RATE);
  });
  it("stops when that is asked for", async () => {
    const controller = new AbortController();
    const listen = vi.fn(async () => {
      controller.abort(new Error("Cancelled"));
      return said;
    });
    await expect(
      recognizeSpeech(
        speechAudioChunks(voice(100, [0, 100])),
        { listen, windows },
        { signal: controller.signal, timesWords: true },
      ),
    ).rejects.toThrow("Cancelled");
    expect(listen).toHaveBeenCalledOnce();
  });
});
