import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  retryPolicy,
  runCloudTranscription,
} from "../src/lib/cloud-transcription";
import { excerptOf, inSource, samplesOf, videosOf } from "../src/lib/excerpts";
import { knownVoices } from "../src/lib/known-voices";
import { SoundUnsupportedError } from "../src/lib/open-sound";
import type { streamSpeech16k } from "../src/lib/speech-stream";
import type { Cue } from "../src/lib/types";
import { ANNA, BEN, CEM, conversation, type Person } from "./helpers/voices";

const state = vi.hoisted(() => ({
  stream: vi.fn<typeof streamSpeech16k>(),
  prepare: vi.fn(),
}));
vi.mock("../src/lib/speech-stream", async (original) => ({
  ...(await original<typeof import("../src/lib/speech-stream")>()),
  streamSpeech16k: state.stream,
}));
vi.mock("../src/lib/audio-preparation", async (original) => ({
  ...(await original<typeof import("../src/lib/audio-preparation")>()),
  prepareAudioSamples: state.prepare,
}));

const RATE = 16_000;
/** Anna and Ben talk in the first video, Ben and Cem in the second one. */
const TURNS = [
  { who: ANNA, start: 1, end: 12 },
  { who: BEN, start: 13, end: 24 },
  { who: BEN, start: 31, end: 43 },
  { who: CEM, start: 45, end: 57 },
];
const SOURCE = {
  parts: [0, 30].map((start) => ({ name: `${start}.mp4`, start })),
  duration: 60,
};
const sound = conversation(60, TURNS);
const said = (start: number, end: number, speaker: number): Cue => ({
  ...{ id: `${start}`, text: "Some words", start, end, speaker },
});
/** In this project, Ben was heard first. */
const PROJECT = {
  ...SOURCE,
  cues: [said(1, 12, 1), said(13, 24, 0)],
  speakers: [{ name: "Ben" }, { name: "Anna" }],
};

/** What the service gets, and how it answers: with numbers of its own. */
function service() {
  const seconds: number[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      const { input_audio } = JSON.parse(init.body as string);
      const wav = Buffer.from(input_audio.data, "base64").subarray(44);
      seconds.push(wav.length / 2 / RATE);
      const labels: Person[] = [];
      const words = TURNS.filter(({ start }) => start > 30).flatMap(
        ({ who, start, end }) => {
          if (!labels.includes(who)) labels.push(who);
          return Array.from({ length: (end - start) * 2 }, (_, index) => ({
            ...{ word: "word", speaker: labels.indexOf(who) },
            start: start - 30 + index / 2,
            end: start - 30 + index / 2 + 0.45,
          }));
        },
      );
      return Response.json({ text: "words", words });
    }),
  );
  return seconds;
}
function run(
  changes: Partial<Parameters<typeof runCloudTranscription>[0]> = {},
) {
  const excerpt = excerptOf(SOURCE, videosOf(SOURCE, [1]));
  const onWaveform = vi.fn();
  const onPartial = vi.fn();
  const result = runCloudTranscription({
    source: new Blob(["film"]),
    duration: 60,
    excerpt,
    known: knownVoices(PROJECT),
    key: "sk-test-key",
    language: "english",
    signal: new AbortController().signal,
    onWaveform,
    onPartial,
    ...changes,
  });
  return { result, excerpt, onWaveform, onPartial };
}
/** Who says something at these moments of the source. */
const whoSays = (
  words: readonly { start: number; end: number; speaker?: number }[] = [],
) => {
  const found = new Map<Person, Set<number | undefined>>();
  for (const { start, speaker } of words) {
    const { who } = TURNS.find(
      (turn) => start >= turn.start && start < turn.end,
    )!;
    found.set(who, (found.get(who) ?? new Set()).add(speaker));
  }
  return [BEN, CEM].map((who) => [...(found.get(who) ?? [])]);
};

retryPolicy.baseDelayMs = 1;
beforeEach(() => {
  state.stream.mockReset().mockImplementation(async (_, options) => {
    const heard = options.excerpt
      ? samplesOf(sound, options.excerpt, RATE)
      : sound;
    for (let at = 0; at < heard.length; at += RATE)
      await options.onChunk(heard.slice(at, at + RATE), at);
    return "native";
  });
  state.prepare.mockReset().mockResolvedValue(sound);
});
afterEach(() => vi.unstubAllGlobals());

describe("transcribing one of several videos", () => {
  it("sends nothing of the others, and knows the people in them", async () => {
    const sent = service();
    const { result, excerpt, onWaveform, onPartial } = run();
    const { words, chunks } = await result;
    expect(sent).toEqual([30]);
    expect(words).toHaveLength(48);
    expect(words![0]).toMatchObject({ start: 1, end: 1.45 });
    // Ben keeps his number, and Cem gets one that nobody has.
    expect(whoSays(inSource(excerpt, words!))).toEqual([[0], [2]]);
    expect(chunks.map(({ speaker }) => speaker)).toEqual(
      words!.map(({ speaker }) => speaker),
    );
    expect(onPartial).toHaveBeenCalledOnce();
    // A waveform is about all of a source, or about nothing.
    expect(onWaveform).not.toHaveBeenCalled();
    const [meeting, listening] = state.stream.mock.calls;
    expect(meeting[1].excerpt?.stretches.map(({ from }) => from)).toEqual([
      { start: 1, end: 11 },
      { start: 13, end: 23 },
    ]);
    expect(listening[1]).toMatchObject({ duration: 60, excerpt });
  });

  it("numbers people as they come where nobody is known", async () => {
    service();
    const { result, excerpt } = run({ known: undefined });
    const { words } = await result;
    expect(whoSays(inSource(excerpt, words!))).toEqual([[0], [1]]);
    expect(state.stream).toHaveBeenCalledOnce();
  });

  it("also works in browsers that can only read all of it", async () => {
    state.stream.mockRejectedValue(new SoundUnsupportedError("No codec."));
    const sent = service();
    const { result, excerpt, onWaveform } = run();
    const { words } = await result;
    expect(sent).toEqual([30]);
    expect(whoSays(inSource(excerpt, words!))).toEqual([[0], [2]]);
    // Now that it was heard as a whole, its waveform is known as well.
    expect(onWaveform).toHaveBeenCalledOnce();
    expect(onWaveform.mock.calls[0][0].duration).toBe(60);
    expect(state.prepare).toHaveBeenCalledOnce();
  });

  it("goes on if somebody cannot be heard again", async () => {
    service();
    state.stream.mockRejectedValueOnce(new Error("Bad packet clock"));
    const { result, excerpt } = run();
    const { words } = await result;
    // Everybody is new, but nobody has the number of somebody else.
    expect(whoSays(inSource(excerpt, words!))).toEqual([[2], [3]]);
  });

  it("can be stopped while it listens to the others", async () => {
    const sent = service();
    const controller = new AbortController();
    state.stream.mockImplementationOnce(async () => {
      controller.abort(new DOMException("Stopped", "AbortError"));
      throw new Error("Something else");
    });
    const { result } = run({ signal: controller.signal });
    await expect(result).rejects.toThrow("Stopped");
    expect(sent).toEqual([]);
    expect(state.prepare).not.toHaveBeenCalled();
  });

  it("is possible in files that are too long to transcribe as a whole", async () => {
    const day = 20 * 3600;
    const known = undefined;
    await expect(
      run({ duration: day, excerpt: undefined, known }).result,
    ).rejects.toThrow(/up to 4 hours/);
    vi.stubGlobal("AudioDecoder", class {});
    service();
    const long = { parts: SOURCE.parts, duration: day };
    const excerpt = excerptOf(long, videosOf(long, [0]));
    state.stream.mockImplementation(async (_, { onChunk }) => {
      for (let at = 0; at < 30; at++)
        await onChunk(sound.slice(at * RATE, (at + 1) * RATE), at * RATE);
      return "native";
    });
    const { words } = await run({ duration: day, excerpt, known }).result;
    expect(words).toHaveLength(48);
  });
});
