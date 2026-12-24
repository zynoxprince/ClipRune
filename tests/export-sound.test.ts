import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  openSound: vi.fn(),
  dispose: vi.fn(),
  listen: vi.fn(),
  loadMusic: vi.fn(),
  decodeAudio: vi.fn(),
  writeSound: vi.fn(),
  followBrollImages: vi.fn(),
}));
vi.mock("../src/lib/open-sound", async (original) => ({
  ...(await original<typeof import("../src/lib/open-sound")>()),
  openSound: state.openSound,
}));
vi.mock("../src/lib/listen", () => ({ listen: state.listen }));
vi.mock("../src/lib/music-store", () => ({ loadMusic: state.loadMusic }));
vi.mock("../src/lib/sound-file", () => ({ writeSound: state.writeSound }));
vi.mock("../src/lib/broll-store", () => ({
  followBrollImages: state.followBrollImages,
}));
vi.mock("../src/lib/decode-audio", async (original) => ({
  ...(await original<typeof import("../src/lib/decode-audio")>()),
  decodeAudio: state.decodeAudio,
}));

import { readerOf } from "../src/lib/audio-reader";
import { exportClip } from "../src/lib/export";
import { SOUND_MAX_OUTPUT_BYTES } from "../src/lib/export-budget";
import { NoAudioError } from "../src/lib/no-audio-error";
import { SoundUnsupportedError } from "../src/lib/open-sound";
import type { writeSound as WriteSound } from "../src/lib/sound-file";
import { createProject, type Clip, type Project } from "../src/lib/types";

const RATE = 48_000;
const SECONDS = 10;
/** Tells every moment by how loud it is. */
const recorded = Float32Array.from(
  { length: SECONDS * RATE },
  (_, at) => at / (SECONDS * RATE),
);
const steady = (level: number, seconds: number) =>
  new Float32Array(Math.round(seconds * RATE)).fill(level);
const file = new Blob(["finished"]);

/** What was written: every sample, and how. */
let written: {
  sides: Float32Array[];
  options: Parameters<typeof WriteSound>[1];
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  state.openSound.mockResolvedValue({
    ...{ kind: "generic", reader: readerOf([recorded], RATE) },
    dispose: state.dispose,
  });
  state.loadMusic.mockResolvedValue({
    ...{ planes: [steady(0.5, 60)], from: 0, to: 60 * RATE, gain: 1 },
  });
  state.writeSound.mockImplementation(
    async (...[sound, options]: Parameters<typeof WriteSound>) => {
      const pieces: Float32Array[][] = [];
      await sound.decode(({ planes }) => {
        for (const [side, plane] of planes.entries())
          (pieces[side] ??= []).push(plane.slice());
      });
      const sides = pieces.map((all) => {
        const whole = new Float32Array(
          all.reduce((sum, { length }) => sum + length, 0),
        );
        let at = 0;
        for (const piece of all) {
          whole.set(piece, at);
          at += piece.length;
        }
        return whole;
      });
      written = { sides, options };
      return file;
    },
  );
});

type Changes = Partial<Project> & { clip?: Partial<Clip> };
function run(
  { clip, ...changes }: Changes = {},
  {
    source = new Blob(["source"]),
    signal = new AbortController().signal,
    format = "mp3",
    maxOutputBytes,
  }: {
    source?: Blob | null;
    signal?: AbortSignal;
    format?: "mp3" | "m4a" | "wav";
    maxOutputBytes?: number;
  } = {},
) {
  const stages: string[] = [];
  const onProgress = vi.fn();
  const project = createProject("Talk", SECONDS, "talk.mp4", 320, 180);
  const result = exportClip(
    { ...project, ...changes },
    { id: "clip", title: "Clip", start: 0, end: SECONDS, ...clip },
    source ? "blob:source" : undefined,
    onProgress,
    signal,
    format,
    (stage) => stages.push(stage),
    720,
    source ?? undefined,
    "auto",
    { maxOutputBytes },
  );
  return result.then((done) => ({ ...done, stages, onProgress }));
}
const at = (seconds: number) => written.sides[0][Math.round(seconds * RATE)];

describe("only the sound of a clip", () => {
  it("is what is left of the recording, without anything from a picture", async () => {
    const { blob, extension, width, onProgress } = await run({
      clip: {
        ...{ start: 1, end: 9 },
        cuts: [{ kind: "pause", start: 3, end: 5 }],
      },
    });
    expect(blob).toBe(file);
    expect(extension).toBe("mp3");
    expect(width).toBeUndefined();
    expect(written.sides).toHaveLength(1);
    expect(written.sides[0]).toHaveLength(6 * RATE);
    expect(at(0.5)).toBeCloseTo(0.15, 4);
    expect(at(1.9)).toBeCloseTo(0.29, 4);
    expect(at(2.1)).toBeCloseTo(0.51, 4);
    expect(at(5.9)).toBeCloseTo(0.89, 4);
    expect(written.options).toMatchObject({
      ...{ seconds: 6, format: "mp3", maxBytes: SOUND_MAX_OUTPUT_BYTES },
      tags: { title: "Clip" },
    });
    expect(onProgress).toHaveBeenLastCalledWith(1);
    expect(state.dispose).toHaveBeenCalledOnce();
    // Pictures that nobody sees are not read from the disk.
    expect(state.followBrollImages).not.toHaveBeenCalled();
  });

  it("follows the clip's speed and its own settings", async () => {
    await run({
      volume: 100,
      clip: { start: 0, end: 8, speed: 2, appearance: { volume: 50 } },
    });
    expect(written.options.seconds).toBe(4);
    expect(written.sides[0]).toHaveLength(4 * RATE);
    // Half as loud as what was recorded in the middle of it.
    const loudest = written.sides[0]
      .subarray(2 * RATE, 2 * RATE + 2_000)
      .reduce((most, value) => Math.max(most, Math.abs(value)), 0);
    expect(loudest).toBeGreaterThan(0.15);
    expect(loudest).toBeLessThan(0.25);
  });

  it("never listens for a wave that nobody sees", async () => {
    await run({ waveStyle: "bars" });
    expect(state.listen).not.toHaveBeenCalled();
    expect(state.writeSound).toHaveBeenCalledOnce();
  });

  it("listens first if it has to be evened out", async () => {
    state.listen.mockResolvedValue({
      ...{ peaks: [1], duration: SECONDS, quiet: [] },
      loudness: new Array<number>(50).fill(20),
    });
    const { stages } = await run({ evenLoudness: true });
    expect(stages[0]).toBe("Listening to how loud this video is");
    expect(at(1)).toBeCloseTo(0.1 * 10 ** (6 / 20), 2);
  });

  it("can be music alone, where nothing else was recorded", async () => {
    const music = { id: "song", name: "Song" };
    state.openSound.mockRejectedValue(new NoAudioError());
    state.listen.mockRejectedValue(new NoAudioError());
    await run({ music, musicVolume: 100, clip: { start: 0, end: 4 } });
    expect(written.sides[0]).toHaveLength(4 * RATE);
    expect(Math.abs(at(2))).toBeGreaterThan(0.01);
    // The sample has no file at all.
    state.openSound.mockClear();
    await run({ music, demo: true }, { source: null });
    expect(state.openSound).not.toHaveBeenCalled();
    expect(written.sides[0]).toHaveLength(SECONDS * RATE);
  });

  it("says so if there is nothing to hear", async () => {
    state.openSound.mockRejectedValue(new NoAudioError());
    await expect(run()).rejects.toThrow(
      "There is nothing to hear in this clip. Add music or sounds first.",
    );
    await expect(run({ demo: true }, { source: null })).rejects.toThrow(
      "nothing to hear",
    );
    expect(state.writeSound).not.toHaveBeenCalled();
  });

  it("needs the recording, and something that is left of it", async () => {
    await expect(run({}, { source: null })).rejects.toThrow(
      "Reattach the source video before exporting.",
    );
    await expect(run({ audioOnly: true }, { source: null })).rejects.toThrow(
      "Reattach the recording before exporting.",
    );
    for (const clip of [
      { start: 4, end: 4 },
      { start: 4, end: SECONDS + 1 },
    ])
      await expect(run({ clip })).rejects.toThrow(
        "Choose a valid clip range before exporting.",
      );
    const cuts = [{ kind: "manual" as const, start: 0, end: SECONDS }];
    for (const clip of [{ cuts }, { start: 4, end: 4.1 }])
      await expect(run({ clip })).rejects.toThrow(
        "These cuts remove the whole clip.",
      );
    expect(state.openSound).not.toHaveBeenCalled();
  });

  it("can be longer than any video", async () => {
    const threeHours = 3 * 3600;
    state.writeSound.mockResolvedValue(file);
    await run({ duration: threeHours, clip: { start: 0, end: threeHours } });
    const [, { seconds }] = state.writeSound.mock.lastCall!;
    expect(seconds).toBe(threeHours);
  });

  it("is told who talks about what, with a cover", async () => {
    const jpeg = `data:image/jpeg;base64,${btoa("jpeg")}`;
    const about = async (changes: Changes) => {
      await run(changes);
      return written.options.tags;
    };
    const podcast = { audioOnly: true, artwork: jpeg, handle: " @owls " };
    const { cover, ...names } = await about({
      ...podcast,
      clip: { title: "Night\n people  talk" },
    });
    expect(names).toEqual({ title: "Night people talk", artist: "@owls" });
    expect(cover!.type).toBe("image/jpeg");
    expect(await cover!.text()).toBe("jpeg");
    // This clip was recorded with somebody else.
    const appearance = { handle: "@guest" };
    expect((await about({ ...podcast, clip: { appearance } })).artist).toBe(
      "@guest",
    );
    // The artwork is only seen where there is no picture of its own.
    expect((await about({ ...podcast, audioOnly: false })).cover).toBe(
      undefined,
    );
    const webp = `data:image/webp;base64,${btoa("webp")}`;
    expect(await about({ ...podcast, artwork: webp, handle: " " })).toEqual({
      ...{ title: "Clip", artist: undefined, cover: undefined },
    });
  });

  it("is told where its chapters begin", async () => {
    const chapters = [
      { id: "a", time: 0, title: "Hello" },
      { id: "b", time: 2, title: "Rent" },
      { id: "c", time: 8, title: "Damn goodbye" },
    ];
    await run({
      chapters,
      clip: {
        ...{ start: 1, end: 10, speed: 0.5 },
        // Of the second one, half a second is left out.
        cuts: [{ kind: "manual", start: 3, end: 3.5 }],
      },
      ...{ bleepList: ["damn"] },
    });
    // A single second of the first one is not worth a chapter.
    expect(written.options.chapters).toEqual([
      { time: 0, title: "Rent" },
      { time: 13, title: "**** goodbye" },
    ]);
    // What only one clip hides is hidden in its file, too.
    const appearance = { bleepList: ["rent"] };
    await run({ chapters, clip: { start: 0, end: 10, appearance } });
    expect(written.options.chapters?.map(({ title }) => title)).toEqual([
      ...["Hello", "****", "Damn goodbye"],
    ]);
    await run();
    expect(written.options.chapters).toEqual([]);
  });

  describe("where the browser cannot decode a part of a file", () => {
    beforeEach(() => {
      state.openSound.mockRejectedValue(new SoundUnsupportedError("No"));
      vi.stubGlobal("OfflineAudioContext", class {});
      state.decodeAudio.mockResolvedValue({
        numberOfChannels: 1,
        length: recorded.length,
        getChannelData: () => recorded,
      });
    });

    it("is read as a whole", async () => {
      await run({ clip: { start: 5, end: 9 } });
      expect(written.sides[0]).toHaveLength(4 * RATE);
      expect(at(1)).toBeCloseTo(0.6, 4);
    });

    it("says so if that is not possible either", async () => {
      const message = "This browser cannot read the sound of this file.";
      await expect(
        run({ duration: 3 * 3600, clip: { start: 0, end: 5 } }),
      ).rejects.toThrow(message);
      expect(state.decodeAudio).not.toHaveBeenCalled();
      vi.stubGlobal("OfflineAudioContext", undefined);
      await expect(run()).rejects.toThrow(message);
      expect(state.decodeAudio).not.toHaveBeenCalled();
      vi.stubGlobal("OfflineAudioContext", class {});
      state.decodeAudio.mockRejectedValue(new Error("Unknown format"));
      await expect(run()).rejects.toThrow(message);
    });

    it("does not try that if something else is wrong", async () => {
      const problem = new Error("The disk is gone");
      state.openSound.mockRejectedValue(problem);
      await expect(run()).rejects.toBe(problem);
      expect(state.decodeAudio).not.toHaveBeenCalled();
    });
  });

  it("lets go of the recording, whatever happens", async () => {
    const problem = new Error("No room");
    state.writeSound.mockRejectedValueOnce(problem);
    await expect(run()).rejects.toBe(problem);
    expect(state.dispose).toHaveBeenCalledOnce();
  });

  it("stops when somebody cancels it", async () => {
    const controller = new AbortController();
    const reason = new Error("Never mind");
    state.openSound.mockImplementation(async () => {
      controller.abort(reason);
      return { reader: readerOf([recorded], RATE), dispose: state.dispose };
    });
    await expect(run({}, { signal: controller.signal })).rejects.toBe(reason);
    expect(state.writeSound).not.toHaveBeenCalled();
    expect(state.dispose).toHaveBeenCalledOnce();
  });

  it("never gets larger than what is left of a batch", async () => {
    await run({}, { maxOutputBytes: 5_000, format: "wav" });
    expect(written.options).toMatchObject({ maxBytes: 5_000, format: "wav" });
    await expect(run({}, { maxOutputBytes: 0 })).rejects.toThrow(
      "positive whole byte count",
    );
  });
});
