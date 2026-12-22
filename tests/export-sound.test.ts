import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  native: vi.fn(),
  listen: vi.fn(),
  loadMusic: vi.fn(),
}));
vi.mock("../src/lib/export-webcodecs", () => ({
  exportWithWebCodecs: state.native,
  WEBCODECS_MAX_OUTPUT_BYTES: 100 * 1024 * 1024,
}));
vi.mock("../src/lib/listen", () => ({ listen: state.listen }));
vi.mock("../src/lib/music-store", () => ({ loadMusic: state.loadMusic }));
vi.mock("../src/lib/render", () => ({ drawFrame: vi.fn() }));

import { exportClip } from "../src/lib/export";
import type { LoadedMix } from "../src/lib/mix-audio";
import { NoAudioError } from "../src/lib/no-audio-error";
import {
  createProject,
  type Clip,
  type Project,
  type SoundSettings,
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

beforeEach(() => {
  vi.clearAllMocks();
  state.native.mockResolvedValue({
    blob: new Blob(["video"]),
    extension: "webm",
    width: 720,
    height: 1280,
    requiresAudioConversion: false,
  });
  state.listen.mockResolvedValue(quietVoice);
  state.loadMusic.mockResolvedValue(song);
});

async function run(
  settings: SoundSettings & Pick<Project, "waveform">,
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

describe("the sound of an export", () => {
  it("stays as recorded without looking at the video or any music", async () => {
    const { sound } = await run({});
    expect(sound).toBeUndefined();
    expect(state.listen).not.toHaveBeenCalled();
    expect(state.loadMusic).not.toHaveBeenCalled();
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

  it("follows the clip's own settings before the project's", async () => {
    const { sound } = await run(
      { music: choice, volume: 50, waveform: quietVoice },
      { clip: { appearance: { music: null, volume: 80 } } },
    );
    expect(state.loadMusic).not.toHaveBeenCalled();
    expect(sound!.music).toBeUndefined();
    expect(sound!.mix.voice[10]).toBeCloseTo(0.8);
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
