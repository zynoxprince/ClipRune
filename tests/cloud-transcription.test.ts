import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SpeechWindower,
  encodeWav,
  retryPolicy,
  responseToChunks,
  transcribeSamples,
  turnsIn,
  windowBoundaries,
} from "@/lib/cloud-transcription";
import { speechChunksToCues } from "@/lib/transcript";
import {
  CLOUD_SPEECH_MODEL,
  getCloudSpeechModel,
  getTranscriptionModel,
  isCloudSpeechModel,
  speechLanguageCode,
} from "@/lib/speech-models";
import type { SpeechChunk } from "@/lib/transcript";
import { ANNA, BEN, CEM, conversation } from "./helpers/voices";

const tone = (seconds: number, amplitude = 0.3) =>
  Float32Array.from(
    { length: Math.round(seconds * 16000) },
    (_, i) => Math.sin(i / 10) * amplitude,
  );

retryPolicy.baseDelayMs = 1;
afterEach(() => vi.unstubAllGlobals());

describe("cloud transcription helpers", () => {
  it("encodes 16-bit mono PCM WAV", () => {
    const wav = encodeWav(new Float32Array([0, 1, -1]));
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF");
    expect(wav.length).toBe(44 + 6);
    const view = new DataView(wav.buffer);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getInt16(46, true)).toBe(32767);
    expect(view.getInt16(48, true)).toBe(-32768);
  });

  it("covers all samples with contiguous windows that cut at quiet frames", () => {
    const samples = tone(300);
    // A silent gap near the first 120 s boundary.
    samples.fill(0, 117 * 16000, 117.5 * 16000);
    const windows = windowBoundaries(samples);
    expect(windows[0][0]).toBe(0);
    expect(windows.at(-1)![1]).toBe(samples.length);
    for (let i = 1; i < windows.length; i++)
      expect(windows[i][0]).toBe(windows[i - 1][1]);
    expect(windows[0][1]).toBeGreaterThan(117 * 16000);
    expect(windows[0][1]).toBeLessThan(117.5 * 16000);
    expect(windowBoundaries(tone(60))).toEqual([[0, 60 * 16000]]);
  });

  it("loses no word that seems to take no time", () => {
    const chunks = responseToChunks(
      {
        words: [
          { word: "It", start: 1, end: 1.2 },
          { word: "is", start: 1.2, end: 1.2 },
          { word: "a", start: 1.2, end: 1.1 },
          { word: "dog.", start: 1.2, end: 1.6 },
        ],
      },
      0,
    );
    expect(speechChunksToCues(chunks, 2)).toMatchObject([
      { text: "It is a dog.", start: 1, end: 1.6 },
    ]);
  });

  it("maps word timing, falls back to segments, and applies the offset", () => {
    expect(
      responseToChunks({ words: [{ word: " Hi ", start: 1, end: 1.5 }] }, 10),
    ).toEqual([{ text: "Hi", timestamp: [11, 11.5] }]);
    expect(
      responseToChunks(
        { segments: [{ text: "Hello there", start: 0, end: 2 }] },
        0,
      ),
    ).toEqual([{ text: "Hello there", timestamp: [0, 2] }]);
    expect(responseToChunks({ words: [{ word: "", start: 0 }] }, 0)).toEqual(
      [],
    );
    expect(responseToChunks({}, 0)).toEqual([]);
  });

  it("keeps diarized speakers on chunks and words", async () => {
    const body = {
      text: "hi there yes",
      words: [
        { word: "hi", start: 0, end: 0.3, speaker: 0 },
        { word: "there", start: 0.4, end: 0.8, speaker: 0 },
        { word: "yes", start: 1.2, end: 1.5, speaker: 1 },
      ],
    };
    expect(responseToChunks(body, 0).map((c) => c.speaker)).toEqual([0, 0, 1]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(body)),
    );
    const output = await transcribeSamples(tone(5), {
      key: "sk-test-key",
      language: "english",
      signal: new AbortController().signal,
    });
    expect(output.words).toEqual([
      { text: "hi", start: 0, end: 0.3, speaker: 0 },
      { text: "there", start: 0.4, end: 0.8, speaker: 0 },
      { text: "yes", start: 1.2, end: 1.5, speaker: 1 },
    ]);
    const request = JSON.parse(
      (vi.mocked(fetch).mock.calls[0][1] as RequestInit).body as string,
    );
    expect(request.diarize).toBe(true);
    const cues = speechChunksToCues(output.chunks, 5);
    expect(cues.map((c) => [c.text, c.speaker])).toEqual([
      ["hi there", 0],
      ["yes", 1],
    ]);
  });

  it("resolves model ids and language codes", () => {
    expect(getTranscriptionModel("scribe-v2")).toBe("scribe-v2");
    expect(getTranscriptionModel("gemini-3.5-transcribe")).toBe(
      "gemini-3.5-transcribe",
    );
    expect(isCloudSpeechModel("gemini-3.5-transcribe")).toBe(true);
    expect(isCloudSpeechModel("tiny")).toBe(false);
    expect(getCloudSpeechModel("gemini-3.5-transcribe")?.openRouterId).toBe(
      "google/gemini-3.5-transcribe",
    );
    expect(CLOUD_SPEECH_MODEL.id).toBe("scribe-v2");
    expect(getTranscriptionModel("tiny")).toBe("tiny");
    expect(() => getTranscriptionModel("nope")).toThrow();
    expect(speechLanguageCode("Spanish")).toBe("es");
    expect(speechLanguageCode("klingon")).toBeUndefined();
  });
});

describe("transcribeSamples", () => {
  const run = (samples: Float32Array, signal = new AbortController().signal) =>
    transcribeSamples(samples, {
      key: "sk-test-key",
      language: "english",
      signal,
    });

  it("posts each window with word timestamps and merges offsets", async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      void init;
      return Response.json({
        text: "word",
        words: [{ word: "word", start: 0.5, end: 1 }],
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const output = await run(tone(200));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://openrouter.ai/api/v1/audio/transcriptions");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer sk-test-key",
    );
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({
      model: CLOUD_SPEECH_MODEL.openRouterId,
      language: "en",
      response_format: "verbose_json",
      timestamp_granularities: ["word"],
      input_audio: { format: "wav" },
    });
    expect(output.chunks).toHaveLength(2);
    expect(output.chunks[0].timestamp).toEqual([0.5, 1]);
    expect(output.chunks[1].timestamp[0]).toBeGreaterThan(100);
  });

  it("sends the chosen hosted model and names it in progress", async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      void init;
      return Response.json({
        text: "hola",
        words: [{ word: "hola", start: 0.2, end: 0.6 }],
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const statuses: string[] = [];
    const gemini = getCloudSpeechModel("gemini-3.5-transcribe")!;
    const output = await transcribeSamples(tone(5), {
      key: "sk-test-key",
      language: "spanish",
      signal: new AbortController().signal,
      model: gemini,
      onStatus: (message) => statuses.push(message),
    });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body).toMatchObject({
      model: "google/gemini-3.5-transcribe",
      language: "es",
      response_format: "verbose_json",
    });
    expect(output.words?.[0]).toMatchObject({ text: "hola", start: 0.2 });
    expect(statuses.every((s) => s.includes("Gemini 3.5 Transcribe"))).toBe(
      true,
    );
  });

  it("skips silent audio without calling the network", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const output = await run(new Float32Array(16000 * 5));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(output.chunks).toEqual([]);
  });

  it.each([
    [401, /rejected your API key/],
    [402, /out of credits/],
    [429, /rate limiting/],
    [500, /failed \(500\)/],
  ])("explains HTTP %i", async (status, message) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: { message: "x" } }, { status })),
    );
    await expect(run(tone(5))).rejects.toThrow(message);
  });

  it("reports unreachable networks and honors cancellation", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("net"))),
    );
    await expect(run(tone(5))).rejects.toThrow(/Could not reach OpenRouter/);
    const controller = new AbortController();
    controller.abort(new Error("stopped"));
    await expect(run(tone(5), controller.signal)).rejects.toThrow("stopped");
  });
});

describe("streaming transcription", () => {
  const options = (signal = new AbortController().signal) => ({
    key: "sk-test-key",
    language: "english",
    signal,
  });

  it("windows a live stream contiguously and cuts at quiet frames", () => {
    const total = 300 * 16000;
    const stream = tone(300);
    stream.fill(0, 118 * 16000, 118.5 * 16000);
    const windower = new SpeechWindower();
    const windows = [];
    for (let at = 0; at < total; at += 4096)
      windows.push(
        ...windower.push(stream.slice(at, Math.min(total, at + 4096))),
      );
    windows.push(...windower.flush());
    let cursor = 0;
    for (const window of windows) {
      expect(window.startFrame).toBe(cursor);
      cursor += window.samples.length;
    }
    expect(cursor).toBe(total);
    expect(windows[0].samples.length).toBeGreaterThan(118 * 16000);
    expect(windows[0].samples.length).toBeLessThan(118.5 * 16000);
    expect(windows.length).toBe(3);
  });

  it("retries rate limits and outages, then succeeds", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        ++calls < 3
          ? Response.json({}, { status: calls === 1 ? 429 : 503 })
          : Response.json({
              text: "ok",
              words: [{ word: "ok", start: 0, end: 1 }],
            }),
      ),
    );
    const output = await transcribeSamples(tone(5), options());
    expect(calls).toBe(3);
    expect(output.chunks[0].text).toBe("ok");
  });

  it("does not retry a rejected key", async () => {
    const fetchMock = vi.fn(async () => Response.json({}, { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(transcribeSamples(tone(5), options())).rejects.toThrow(
      /rejected your API key/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps at most three requests in flight and orders results by time", async () => {
    let active = 0;
    let peak = 0;
    let sequence = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const mine = sequence++;
        active++;
        peak = Math.max(peak, active);
        // Later windows answer first, to prove ordering is by position.
        await new Promise((resolve) => setTimeout(resolve, 30 - mine * 5));
        active--;
        return Response.json({
          text: `w${mine}`,
          words: [{ word: `w${mine}`, start: 1, end: 2 }],
        });
      }),
    );
    const output = await transcribeSamples(tone(130 * 6), options());
    expect(peak).toBeLessThanOrEqual(3);
    expect(output.chunks.map((c) => c.text)).toEqual(
      output.chunks.map((_, i) => `w${i}`),
    );
    const starts = output.chunks.map((c) => c.timestamp[0] as number);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
  });

  it("passes on finished windows in the order of speech, also before a failure", async () => {
    let sequence = 0;
    const heard: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const mine = sequence++;
        // The second window answers before the first one, the fourth fails.
        await new Promise((resolve) =>
          setTimeout(resolve, [20, 5, 30, 60][mine] ?? 0),
        );
        return mine === 3
          ? Response.json({}, { status: 402 })
          : Response.json({
              text: `w${mine}`,
              words: [{ word: `w${mine}`, start: 1, end: 2 }],
            });
      }),
    );
    await expect(
      transcribeSamples(tone(130 * 5), {
        ...options(),
        onPartial: ({ chunks, words }) => {
          heard.push(...chunks.map((chunk) => chunk.text));
          expect(words).toHaveLength(chunks.length);
        },
      }),
    ).rejects.toThrow(/out of credits/);
    expect(heard).toEqual(["w0", "w1", "w2"]);
  });

  describe("with several people", () => {
    // Anna and Ben talk in turns. Cem joins them for the last two minutes.
    const turns = Array.from({ length: 34 }, (_, index) => ({
      who: index % 2 ? BEN : index > 20 && index % 4 === 0 ? CEM : ANNA,
      start: index * 11,
      end: index * 11 + 10.4,
    }));
    const samples = conversation(374, turns);
    /**
     * Numbers people like the service does: anew in every request, by who is
     * heard first in it. The first window can also be the last to answer.
     */
    function service(delays: number[] = []) {
      let sent = 0;
      let index = 0;
      const requests: { from: number; labels: unknown[] }[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: string, init: RequestInit) => {
          const { input_audio } = JSON.parse(init.body as string);
          const seconds =
            (Buffer.from(input_audio.data, "base64").length - 44) / 32_000;
          const from = sent;
          sent += seconds;
          const labels: unknown[] = [];
          requests.push({ from, labels });
          const words = turns.flatMap(({ who, start, end }) => {
            if (end <= from || start >= from + seconds) return [];
            if (!labels.includes(who)) labels.push(who);
            const speaker = labels.indexOf(who);
            return Array.from({ length: 26 }, (_, word) => ({
              word: `w${word}`,
              start: start + word * 0.4 - from,
              end: start + word * 0.4 + 0.38 - from,
              speaker,
            })).filter((word) => word.start >= 0 && word.end <= seconds);
          });
          await new Promise((done) => setTimeout(done, delays[index++] ?? 0));
          return Response.json({ text: "words", words });
        }),
      );
      return requests;
    }
    const whoAt = (time: number) =>
      turns.find(({ start, end }) => time >= start && time < end)?.who;

    it("gives everybody one number in all windows", async () => {
      const requests = service([40, 0, 10]);
      const heard: SpeechChunk[] = [];
      const { words, chunks } = await transcribeSamples(samples, {
        ...options(),
        onPartial: (part) => heard.push(...part.chunks),
      });
      expect(requests.length).toBeGreaterThanOrEqual(3);
      // Otherwise this would prove nothing.
      expect(
        new Set(requests.map(({ labels }) => labels.indexOf(BEN))).size,
      ).toBeGreaterThan(1);
      expect(words!.length).toBeGreaterThan(800);
      const people = [ANNA, BEN, CEM];
      for (const { start, speaker } of words!)
        expect(speaker).toBe(people.indexOf(whoAt(start + 0.01)!));
      // Whatever was passed on before is the same.
      expect(heard).toEqual(chunks);
    });

    it("keeps to numbers that a project can store", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          Response.json({
            text: "words",
            // More people than anybody could follow, with odd numbers.
            words: Array.from({ length: 110 }, (_, index) => ({
              word: "w",
              start: index,
              end: index + 0.9,
              speaker: 5_000 - index,
            })),
          }),
        ),
      );
      const { words } = await transcribeSamples(
        samples.subarray(0, 112 * 16_000),
        options(),
      );
      expect(words!.map(({ speaker }) => speaker)).toEqual(
        Array.from({ length: 110 }, (_, index) => Math.min(index, 99)),
      );
    });
  });

  it("listens only to moments in which one person talks", () => {
    const word = (speaker: number | undefined, start: number, end: number) =>
      ({ text: "w", timestamp: [start, end], speaker }) as SpeechChunk;
    const turns = turnsIn(
      [
        word(4, 100, 100.4),
        word(4, 100.5, 101),
        // Ben talks over what Anna says, and she over one of his words.
        word(4, 101.1, 103),
        word(1, 101.5, 101.8),
        word(1, 102, 102.3),
        word(4, 103.5, 104),
        word(1, 104, 104.5),
        word(undefined, 104.5, 105),
        word(1, 104.6, 105.2),
        { text: "w", timestamp: [106, null], speaker: 7 },
      ],
      90,
    );
    expect([...turns.keys()]).toEqual([4, 1, 7]);
    const rounded = [...turns.values()].map((ranges) =>
      ranges.map(({ start, end }) => [start, end].map((x) => +x.toFixed(3))),
    );
    expect(rounded).toEqual([
      [
        [10, 11],
        [13.5, 14],
      ],
      [[14, 15.2]],
      [],
    ]);
  });

  it("stops everything when one window fails", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        ++calls === 2
          ? Response.json({}, { status: 402 })
          : Response.json({ text: "fine", words: [] }),
      ),
    );
    await expect(transcribeSamples(tone(130 * 5), options())).rejects.toThrow(
      /out of credits/,
    );
  });
});
