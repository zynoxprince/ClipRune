import { afterEach, describe, expect, it, vi } from "vitest";
import type { AudioReader } from "../src/lib/audio-reader";
import type { Overdub, VoiceOver } from "../src/lib/overdub";
import { overdubSource } from "../src/lib/overdub-source";
import { createProject } from "../src/lib/types";

const { withOtherSound, talkOver, overdubOver } = vi.hoisted(() => ({
  withOtherSound: vi.fn(),
  talkOver: vi.fn(),
  overdubOver: vi.fn(),
}));
vi.mock("../src/lib/other-sound", () => ({ withOtherSound }));
vi.mock("../src/lib/overdub", () => ({ talkOver }));
vi.mock("../src/lib/talked-over", () => ({ overdubOver }));

const PROJECT = createProject("Talk", 60, "talk.mp4", 1920, 1080);
const CLIP = { id: "a", title: "One", start: 0, end: 20 };
const VOICE = { volume: 100 } as VoiceOver;
const MEDIA = new Blob(["before"]);
const work = (controller = new AbortController()) => {
  const options = { signal: controller.signal, onProgress: vi.fn() };
  const done = overdubSource(PROJECT, CLIP, VOICE, MEDIA, options);
  return { options, done };
};
afterEach(() => void vi.resetAllMocks());

describe("a video with a voice over it", () => {
  it("has the voice in its sound", async () => {
    const overdub = { speed: 1 } as Overdub;
    overdubOver.mockResolvedValue(overdub);
    const written = new Blob(["with a voice"]);
    withOtherSound.mockResolvedValue(written);
    const { options, done } = work();
    expect(await done).toBe(written);
    expect(overdubOver).toHaveBeenCalledWith(PROJECT, CLIP, VOICE);
    const [project, media, { prepare, ...others }] =
      withOtherSound.mock.lastCall!;
    expect([project, media]).toEqual([PROJECT, MEDIA]);
    expect(others).toEqual({ ...options, what: "your voice" });
    const [sound, mixed] = [{}, {}] as AudioReader[];
    talkOver.mockReturnValue(mixed);
    expect((await prepare())(sound, 60)).toBe(mixed);
    expect(talkOver).toHaveBeenCalledWith(sound, overdub);
  });

  it("is not written if nobody wants it anymore", async () => {
    const controller = new AbortController();
    overdubOver.mockImplementationOnce(async () => controller.abort());
    await expect(work(controller).done).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(withOtherSound).not.toHaveBeenCalled();
  });
});
