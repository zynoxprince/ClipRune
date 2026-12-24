import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AudioReader } from "../src/lib/audio-reader";
import { startsToPlay } from "../src/lib/audio-session";
import { MIX_RATE } from "../src/lib/mix-audio";
import { NoAudioError } from "../src/lib/no-audio-error";
import { createSeparatePreview } from "../src/lib/separate-preview";
import type { SeparateFile } from "../src/lib/separate-source";
import type { Stream } from "../src/lib/stream-player";
import { wavOf } from "./helpers/wav";

const { player, created, silent, disposed } = vi.hoisted(() => {
  const names = ["cue", "set", "follow", "pause", "mute", "close"] as const;
  return {
    player: Object.fromEntries(names.map((name) => [name, vi.fn()])),
    ...{ created: vi.fn(), silent: new Blob(["pictures"]) },
    disposed: vi.fn<(media: Blob) => void>(),
  };
});
vi.mock("../src/lib/open-sound", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../src/lib/open-sound")>();
  const openSound: typeof original.openSound = async (media, options) => {
    if (media === silent) throw new NoAudioError();
    const { dispose, ...sound } = await original.openSound(media, options);
    return {
      ...sound,
      dispose() {
        disposed(media);
        dispose();
      },
    };
  };
  return { ...original, openSound };
});
vi.mock("../src/lib/audio-session");
vi.mock("../src/lib/stream-player", () => ({
  createStreamPlayer: (...args: unknown[]) => {
    created(...args);
    return player;
  },
}));

const contexts: {
  sampleRate: number;
  resume: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}[] = [];
beforeEach(() => {
  vi.clearAllMocks();
  contexts.length = 0;
  vi.stubGlobal(
    "AudioContext",
    vi.fn(function ({ sampleRate }: { sampleRate: number }) {
      const resume = vi.fn(async () => {});
      const context = { sampleRate, resume, close: vi.fn() };
      contexts.push(context);
      return context;
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const SECONDS = 3;
const steady = (seconds: number, value: number) =>
  new Float32Array(seconds * MIX_RATE).fill(value);
const video = wavOf([steady(SECONDS, 0.1)], MIX_RATE);
const recorder = (gain = 1): SeparateFile => ({
  media: recording,
  ...{ duration: 5, isMono: false, gain },
  fits: [{ start: 1, end: 2, from: 3, pace: 1 }],
});
const recording = wavOf([steady(5, 0.4)], MIX_RATE);

const open = (media: Blob = video) => {
  const failed = vi.fn();
  const preview = createSeparatePreview({ media, seconds: SECONDS }, failed);
  return { preview, failed };
};
/** What the player got last, and what is heard of it at some moments. */
async function heard(...moments: number[]) {
  await vi.waitFor(() => expect(player.set).toHaveBeenCalled());
  const [{ sound, seconds }] = player.set.mock.lastCall as [Stream];
  expect(seconds).toBe(SECONDS);
  return levels(sound, moments);
}
async function levels(sound: AudioReader, moments: number[]) {
  const all = new Float32Array(SECONDS * MIX_RATE);
  await sound.decode(({ startFrame, planes: [plane] }) =>
    all.set(plane, startFrame),
  );
  return moments.map((time) => Math.round(all[time * MIX_RATE] * 1000) / 1000);
}

describe("listening to recordings before they are in a video", () => {
  it("plays what would be written, at the rate of its files", async () => {
    const { preview, failed } = open();
    expect(contexts).toMatchObject([{ sampleRate: MIX_RATE }]);
    expect(created).toHaveBeenCalledExactlyOnceWith(contexts[0], failed);
    expect(startsToPlay).toHaveBeenCalledOnce();
    expect(await preview.set([recorder()], 0.5)).toBe(true);
    expect(await heard(0.5, 1.5, 2.5)).toEqual([0.1, 0.45, 0.1]);
    // Everything else is up to the player.
    for (const name of ["cue", "follow", "pause", "mute"] as const)
      expect(preview[name]).toBe(player[name]);
    await preview.awaken();
    expect(contexts[0].resume).toHaveBeenCalledOnce();
    // Some wait for that until nobody needs it anymore.
    contexts[0].resume.mockRejectedValueOnce(new Error("Closed"));
    await preview.awaken();
    expect(failed).not.toHaveBeenCalled();
  });

  it("plays a video of any rate", async () => {
    const slow = wavOf([new Float32Array(SECONDS * 24_000).fill(0.1)], 24_000);
    const { preview } = open(slow);
    await preview.set([recorder()], 0.5);
    expect(await heard(0.5, 1.5, 2.5)).toEqual([0.1, 0.45, 0.1]);
  });

  it("only plays what somebody wanted last", async () => {
    const { preview } = open();
    const isPlayed = await Promise.all([
      preview.set([recorder(0.25)], 0),
      preview.set([recorder(0.5)], 0),
    ]);
    expect(isPlayed).toEqual([false, true]);
    expect(player.set).toHaveBeenCalledOnce();
    expect(await heard(1.5)).toEqual([0.2]);
  });

  it("works for a video that has no sound", async () => {
    const { preview, failed } = open(silent);
    await preview.set([recorder()], 0.5);
    expect(failed).not.toHaveBeenCalled();
    expect(await heard(0.5, 1.5)).toEqual([0, 0.4]);
  });

  it("says why nothing can be heard, unless nobody waits for it", async () => {
    const broken = open(new Blob(["?"]));
    expect(await broken.preview.set([recorder()], 0)).toBe(false);
    expect(broken.failed).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: "SoundUnsupportedError" }),
    );
    const { preview, failed } = open();
    const file = { ...recorder(), media: new Blob(["?"]) };
    const waiting = preview.set([file], 0);
    preview.close();
    expect(await waiting).toBe(false);
    expect(failed).not.toHaveBeenCalled();
    // The same goes for whatever would work, and for what nobody asks for.
    const other = open();
    const late = other.preview.set([recorder()], 0);
    other.preview.close();
    expect(await late).toBe(false);
    const unused = open(new Blob(["?"]));
    await new Promise((resolve) => setTimeout(resolve, 20));
    unused.preview.close();
    expect(unused.failed).not.toHaveBeenCalled();
    expect(player.set).not.toHaveBeenCalled();
  });

  it("lets go of everything in the end", async () => {
    const { preview } = open();
    await preview.set([recorder()], 0);
    const [{ sound }] = player.set.mock.lastCall as [Stream];
    expect(disposed).not.toHaveBeenCalled();
    preview.close();
    expect(player.close).toHaveBeenCalledOnce();
    expect(contexts[0].close).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(disposed).toHaveBeenCalledTimes(2));
    for (const media of [video, recording])
      expect(disposed).toHaveBeenCalledWith(media);
    await expect(levels(sound, [1])).rejects.toThrow();
  });
});
