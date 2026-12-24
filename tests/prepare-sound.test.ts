import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  native: vi.fn(),
  listen: vi.fn(),
  loadMusic: vi.fn(),
  loadSounds: vi.fn(),
  noiseOfClip: vi.fn(),
}));
vi.mock("../src/lib/export-webcodecs", () => ({
  exportWithWebCodecs: state.native,
  WEBCODECS_MAX_OUTPUT_BYTES: 100 * 1024 * 1024,
}));
vi.mock("../src/lib/listen", () => ({ listen: state.listen }));
vi.mock("../src/lib/music-store", () => ({ loadMusic: state.loadMusic }));
vi.mock("../src/lib/sound-library", () => ({ loadSounds: state.loadSounds }));
vi.mock("../src/lib/clip-noise", () => ({ noiseOfClip: state.noiseOfClip }));
vi.mock("../src/lib/render", () => ({ drawFrame: vi.fn() }));

import { exportClip } from "../src/lib/export";
import type { LoadedMix } from "../src/lib/mix-audio";
import { NoAudioError } from "../src/lib/no-audio-error";
import { drawFrame } from "../src/lib/render";
import {
  createProject,
  type Clip,
  type Project,
  type VisualSettings,
} from "../src/lib/types";

/** Ten seconds that are 6 dB quieter than the target. */
const quietVoice = {
  peaks: [1],
  duration: 10,
  quiet: [],
  loudness: new Array<number>(50).fill(20),
};
const choice = { id: "song", name: "Song" };
const song = { planes: [], from: 0, to: 1, gain: 1 };
const noise = { sampleRate: 48_000, powers: new Float32Array(9) };

beforeEach(() => {
  vi.clearAllMocks();
  state.native.mockResolvedValue({
    blob: new Blob(["video"]),
    extension: "webm",
    width: 720,
    height: 1280,
  });
  state.listen.mockResolvedValue(quietVoice);
  state.loadMusic.mockResolvedValue(song);
  state.noiseOfClip.mockResolvedValue(noise);
});

async function run(
  settings: Partial<VisualSettings> &
    Partial<
      Pick<Project, "waveform" | "audioOnly" | "cues" | "words" | "broll">
    >,
  {
    clip = {},
    signal = new AbortController().signal,
  }: { clip?: Partial<Clip>; signal?: AbortSignal } = {},
) {
  const stages: string[] = [];
  await exportClip(
    { ...createProject("Talk", 10, "talk.mp4", 320, 180), ...settings },
    { id: "clip", title: "Clip", start: 0, end: 10, ...clip },
    "blob:source",
    vi.fn(),
    signal,
    "webm",
    (stage) => stages.push(stage),
    720,
    new Blob(["source"]),
  );
  const sound = state.native.mock.calls[0][0].sound as LoadedMix | undefined;
  return { sound, stages };
}
/** Draws what the encoder would ask for. */
const drawFrameOf = () => {
  const [{ renderFrame }] = state.native.mock.lastCall!;
  renderFrame({}, {}, 1, 720, 1280);
};

describe("the sound of an export", () => {
  it("stays as recorded without looking at the video or any music", async () => {
    const { sound } = await run({});
    expect(sound).toBeUndefined();
    expect(state.listen).not.toHaveBeenCalled();
    expect(state.loadMusic).not.toHaveBeenCalled();
  });

  it("is as fast as its clip, and planned for the time that takes", async () => {
    const { sound } = await run(
      { evenLoudness: true, waveform: quietVoice },
      { clip: { speed: 2 } },
    );
    expect(state.native.mock.lastCall![0].speed).toBe(2);
    expect(sound!.mix.duration).toBe(5);
  });

  it("uses what is already known about the loudness", async () => {
    const { sound } = await run({ evenLoudness: true, waveform: quietVoice });
    expect(state.listen).not.toHaveBeenCalled();
    expect(sound!.mix.voice[250]).toBeCloseTo(10 ** (6 / 20), 2);
  });

  it("listens first when nobody did yet", async () => {
    const { sound, stages } = await run({ evenLoudness: true });
    expect(state.listen).toHaveBeenCalledOnce();
    expect(stages[0]).toBe("Listening to how loud this video is");
    expect(sound!.mix.voice[250]).toBeCloseTo(10 ** (6 / 20), 2);
  });

  it("listens for pauses where words without a time are left out", async () => {
    // The word is said after a pause that takes the first half of its caption.
    state.listen.mockResolvedValue({ ...quietVoice, quiet: [[2, 5]] });
    const settings = {
      ...({ bleep: "strong", bleepSound: "silence" } as const),
      cues: [{ id: "a", start: 2, end: 8, text: "fuck" }],
    };
    const { sound, stages } = await run(settings);
    expect(stages[0]).toBe("Listening for pauses in this video");
    expect(sound!.mix.hidden).toEqual([[4.8, 8.2]]);
    // There is nothing to find out where every word has its time.
    state.native.mockClear();
    state.listen.mockClear();
    const words = [{ text: "fuck", start: 6, end: 7 }];
    const exact = await run({ ...settings, words });
    expect(exact.sound!.mix.hidden).toEqual([[5.95, 7.05]]);
    expect(state.listen).not.toHaveBeenCalled();
  });

  it("says what to do when leveling is impossible", async () => {
    state.listen.mockRejectedValue(new Error("Unsupported"));
    await expect(run({ evenLoudness: true })).rejects.toThrow(
      "Turn off “Even out loudness”",
    );
    expect(state.native).not.toHaveBeenCalled();
  });

  it("has nothing to level in a silent video", async () => {
    state.listen.mockRejectedValue(new NoAudioError());
    const { sound } = await run({ evenLoudness: true, music: choice });
    expect(sound).toMatchObject({ music: song });
  });

  it("adds music even where the voice cannot be measured", async () => {
    state.listen.mockRejectedValue(new Error("Unsupported"));
    const { sound, stages } = await run({ music: choice });
    expect(state.loadMusic).toHaveBeenCalledExactlyOnceWith(choice);
    expect(stages).toContain("Loading your music");
    expect(sound!.music).toBe(song);
    expect(sound!.mix.music!.gains[250]).toBeGreaterThan(0);
  });

  it("never leaves out music without a word", async () => {
    state.loadMusic.mockRejectedValue(new Error("“Song” is not here."));
    await expect(run({ music: choice, waveform: quietVoice })).rejects.toThrow(
      "“Song” is not here.",
    );
    expect(state.native).not.toHaveBeenCalled();
  });

  it("has the sounds over its clip, as loud as fits this video", async () => {
    const loaded = new Map([["ding", { planes: [], lead: 0 }]]);
    state.loadSounds.mockResolvedValue(loaded);
    const sounds = [
      { id: "a", time: 2, sound: "ding" as const },
      { id: "b", time: 11, sound: "boom" as const },
    ];
    const { sound, stages } = await run({}, { clip: { sounds } });
    expect(stages[0]).toBe("Listening to how loud this video is");
    expect(sound!.sounds).toBe(loaded);
    // What is not heard is not needed.
    const [list] = state.loadSounds.mock.lastCall!;
    expect(list).toEqual(sound!.mix.sounds!.list);
    expect(list).toMatchObject([{ sound: "ding", time: 2 }]);

    state.loadSounds.mockRejectedValue(new Error("“Gong” is not here."));
    await expect(
      run({ waveform: quietVoice }, { clip: { sounds } }),
    ).rejects.toThrow("“Gong” is not here.");
    expect(state.native).toHaveBeenCalledOnce();
  });

  it("has the own sound of a video that is seen over the clip", async () => {
    const loaded = new Map([["film", { planes: [], lead: 0 }]]);
    state.loadSounds.mockResolvedValue(loaded);
    const { signal } = new AbortController();
    const broll = [
      {
        ...{ id: "film", start: 2, end: 6, prompt: "Bakery", own: true },
        film: { seconds: 9, volume: 50 },
      },
    ];
    const { sound } = await run({ waveform: quietVoice, broll }, { signal });
    expect(sound!.sounds).toBe(loaded);
    const [list, source] = state.loadSounds.mock.lastCall!;
    expect(list).toMatchObject([{ sound: { id: "film" }, time: 2 }]);
    // Its file is among those of the project, and reading it can be stopped.
    expect(source).toMatchObject({ projectId: expect.any(String) });
    expect(source.signal).toBeInstanceOf(AbortSignal);
  });

  it("measures the noise that it removes, and only that", async () => {
    const { sound } = await run({ noise: "remove" }, { clip: { start: 2 } });
    expect(sound).toEqual({
      mix: expect.objectContaining({ noise: "remove" }),
      noise,
    });
    const [source, clip, { duration }] = state.noiseOfClip.mock.lastCall!;
    expect(source).toBeInstanceOf(Blob);
    expect(clip.start).toBe(2);
    expect(duration).toBe(10);
    // Noise is nothing that has to be measured in all of the video.
    expect(state.listen).not.toHaveBeenCalled();

    vi.clearAllMocks();
    const own = { appearance: { noise: "keep" as const } };
    const kept = await run({ noise: "remove", volume: 50 }, { clip: own });
    expect(kept.sound!.mix.noise).toBeUndefined();
    expect(state.noiseOfClip).not.toHaveBeenCalled();
  });

  it("follows the clip's own settings before the project's", async () => {
    const { sound } = await run(
      { music: choice, volume: 50, waveform: quietVoice },
      { clip: { appearance: { music: null, volume: 80 } } },
    );
    expect(state.loadMusic).not.toHaveBeenCalled();
    expect(sound!.music).toBeUndefined();
    expect(sound!.mix.voice[10]).toBeCloseTo(0.8);
  });

  it("listens for a wave that moves with it", async () => {
    const heard = { ...quietVoice, levels: "8888" };
    state.listen.mockResolvedValue(heard);
    const { sound, stages } = await run({ waveStyle: "bars" });
    expect(stages).toContain("Listening to how loud this video is");
    // Its sound stays as recorded.
    expect(sound).toBeUndefined();
    drawFrameOf();
    expect(vi.mocked(drawFrame).mock.lastCall![2].waveform).toBe(heard);

    state.listen.mockClear();
    await run({ waveStyle: "bars", waveform: heard });
    await run({ waveStyle: "none", audioOnly: true });
    expect(state.listen).not.toHaveBeenCalled();
    const recording = await run({ audioOnly: true });
    expect(recording.stages).toContain("Listening to this recording");
  });

  it("does not export a wave that stands still", async () => {
    state.listen.mockRejectedValue(new Error("Unsupported"));
    await expect(run({ audioOnly: true })).rejects.toThrow(
      /Turn off “Sound wave” under Effects/,
    );
    expect(state.native).not.toHaveBeenCalled();
    // Without any sound, that is what it does.
    state.listen.mockRejectedValue(new NoAudioError());
    await run({ waveStyle: "bars" });
    expect(state.native).toHaveBeenCalledOnce();
  });

  it("stops listening when the export is cancelled", async () => {
    const controller = new AbortController();
    state.listen.mockImplementation(
      (_source: Blob, { signal }: { signal: AbortSignal }) =>
        new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason)),
        ),
    );
    const work = run({ evenLoudness: true }, { signal: controller.signal });
    await vi.waitFor(() => expect(state.listen).toHaveBeenCalled());
    controller.abort();
    await expect(work).rejects.toMatchObject({ name: "AbortError" });
    expect(state.native).not.toHaveBeenCalled();
  });
});
