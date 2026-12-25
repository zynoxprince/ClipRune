import { beforeEach, describe, expect, it, vi } from "vitest";
import type { decodeFile as Decode } from "../src/lib/decode-audio";
import { measureLoudness } from "../src/lib/loudness";
import { MIX_RATE } from "../src/lib/mix-audio";
import { readTake, readVoiceFile } from "../src/lib/take-sound";
import { difference, level, mixed, noise, voice } from "./fixtures/noisy-voice";

/** What the browser finds in the file that is read. */
let channels: Float32Array[] = [];
let seconds = 0;
const { decodeAudio } = vi.hoisted(() => ({ decodeAudio: vi.fn() }));
const decodeFile = vi.hoisted(() => vi.fn<typeof Decode>());
vi.mock("../src/lib/decode-audio", async (original) => ({
  ...(await original<object>()),
  decodeAudio,
  decodeFile,
}));
beforeEach(() => {
  seconds = 8;
  decodeAudio.mockReset().mockImplementation(async () => ({
    numberOfChannels: channels.length,
    getChannelData: (index: number) => channels[index],
  }));
  decodeFile.mockReset().mockImplementation(async (media, { as, check }) => {
    check(seconds);
    return { media, buffer: await decodeAudio(media, as) };
  });
});

/** Somebody who talks from 1 to 3 and from 4 to 7 seconds. */
const talk = voice(8, {
  rests: [
    [0, 1],
    [3, 4],
    [7, 8],
  ],
});
const room = noise(8, 0.004);
const recording = new Blob(["a voice"]);
const wanted = {
  ...{ id: "one", name: "Take 1", begins: 5 },
  at: (time: number) => 5 + time,
};
/** A key that is pressed, or a button that is clicked. */
const pressed = (time: number) =>
  Float32Array.from({ length: talk.length }, (_, index) => {
    const since = index / MIX_RATE - time;
    return since < 0 ? 0 : 0.4 * Math.exp(-since * 60) * Math.sin(index);
  });

describe("a recording of a voice", () => {
  it("begins with its first word, at the moment that it was said for", async () => {
    channels = [mixed(talk, room)];
    const take = await readTake(recording, wanted);
    expect(take).toMatchObject({ id: "one", name: "Take 1" });
    expect(take.speech).toHaveLength(2);
    for (const [index, time] of [1, 3, 4, 7].entries())
      expect(take.speech.flat()[index]).toBeCloseTo(time, 0);
    const [phrase, ...others] = take.phrases;
    expect(others).toEqual([]);
    expect(phrase.at).toBeCloseTo(5 + take.speech[0][0]);
    expect(take.loudness).toBe(measureLoudness(channels, MIX_RATE));
    expect(decodeAudio).toHaveBeenCalledWith(recording, "a voice");
  });
  it("can be heard with less of the noise behind it", async () => {
    channels = [mixed(talk, room)];
    const { recorded, quieted } = await readTake(recording, wanted);
    expect(recorded).toEqual(channels[0]);
    expect(quieted).toHaveLength(recorded.length);
    const quieter = level(recorded, 3.2, 3.9) - level(quieted, 3.2, 3.9);
    expect(quieter).toBeGreaterThan(9);
    // The voice is where it was, and as loud as it was.
    expect(level(quieted, 4.2, 6.8)).toBeCloseTo(level(recorded, 4.2, 6.8), 0);
    expect(level(difference(quieted, talk), 4.2, 6.8)).toBeLessThan(
      level(talk, 4.2, 6.8) - 20,
    );
  });
  it("is left alone where nothing is heard behind it", async () => {
    // A microphone that leaves out pauses, and a voice that never was in a room.
    for (const behind of [0, 0.0001]) {
      channels = [mixed(talk, noise(8, behind))];
      const { recorded, quieted } = await readTake(recording, wanted);
      expect(quieted).toBe(recorded);
    }
    // Nobody can tell where there is no pause at all.
    channels = [mixed(voice(8), room)];
    const { recorded, quieted } = await readTake(recording, wanted);
    expect(quieted).not.toEqual(recorded);
  });
  it("does not begin or end with a button", async () => {
    channels = [mixed(talk, room, pressed(0.02), pressed(7.9))];
    const { speech, phrases } = await readTake(recording, wanted);
    expect(speech).toHaveLength(2);
    expect(phrases[0].from).toBeGreaterThan(0.8);
    expect(phrases.at(-1)!.to).toBeLessThan(7.2);
  });
  it("is kept if there is nothing but a short word", async () => {
    channels = [talk.map((value, at) => (at > 1.2 * MIX_RATE ? 0 : value))];
    channels[0] = channels[0].slice(0.95 * MIX_RATE, 1.5 * MIX_RATE);
    const { speech } = await readTake(recording, wanted);
    expect(speech).toHaveLength(1);
  });
  it("is one voice, from however many channels", async () => {
    channels = [talk, talk.map((value) => value / 2)];
    const { recorded } = await readTake(recording, wanted);
    expect(level(recorded, 1, 3)).toBeCloseTo(
      level(talk, 1, 3) + 20 * Math.log10(0.75),
      3,
    );
  });
  it("can be a quiet one", async () => {
    channels = [talk.map((value) => value * 0.05)];
    const { loudness, speech } = await readTake(recording, wanted);
    expect(loudness).toBeLessThan(-40);
    expect(speech).toHaveLength(2);
  });
  it("does not begin before the clip does", async () => {
    channels = [talk];
    // Somebody talked while the clip was still getting ready.
    const { phrases } = await readTake(recording, {
      ...wanted,
      at: (time) => 3 + time,
    });
    expect(phrases[0].at).toBe(5);
  });
  it("knows a pause in which only a word fades away", async () => {
    const fading = talk.map((value, index) => {
      const since = index / MIX_RATE - 3;
      return since < 0 || since > 1
        ? value
        : 0.002 * Math.exp(-since * 25) * Math.sin(index / 8);
    });
    channels = [fading];
    const { recorded, quieted } = await readTake(recording, wanted);
    expect(quieted).toBe(recorded);
  });
  it("leaves time for the page while it is made ready", async () => {
    channels = [mixed(talk, room)];
    let now = 0;
    const clock = vi
      .spyOn(performance, "now")
      .mockImplementation(() => (now += 25));
    let turns = 0;
    const page = setInterval(() => turns++, 0);
    await readTake(recording, wanted);
    clearInterval(page);
    clock.mockRestore();
    expect(turns).toBeGreaterThan(10);
  });
  it("says so if nobody was heard", async () => {
    channels = [new Float32Array(5 * MIX_RATE)];
    const problem = "Nothing was heard. Check the microphone, then try again.";
    await expect(readTake(recording, wanted)).rejects.toThrow(problem);
    // The noise of a room is nobody, either.
    channels = [noise(5, 0.001)];
    await expect(readTake(recording, wanted)).rejects.toThrow(problem);
    channels = [talk.slice(0, 100)];
    await expect(readTake(recording, wanted)).rejects.toThrow(problem);
  });
});

describe("a file with a voice", () => {
  const file = (name: string) => new File(["a voice"], name);

  it("begins where somebody wants it to", async () => {
    // A word right at the beginning, as in files that are cut already.
    const word = voice(8, {
      rests: [
        [0.3, 1],
        [3, 8],
      ],
    });
    channels = [word];
    const take = await readVoiceFile(file("My intro.final.mp3"), {
      ...{ id: "file", begins: 2.5 },
    });
    expect(take).toMatchObject({ id: "file", name: "My intro.final" });
    expect(take.speech[0][0]).toBe(0);
    expect(take.phrases).toHaveLength(1);
    expect(take.phrases[0]).toMatchObject({ from: 0, at: 2.5 });
  });
  it("is converted if this browser cannot read it", async () => {
    channels = [talk];
    const memo = file("Memo.amr");
    const { signal } = new AbortController();
    const converting = { signal, onProgress: vi.fn() };
    await readVoiceFile(memo, { id: "a", begins: 0, converting });
    expect(decodeFile).toHaveBeenCalledExactlyOnceWith(
      memo,
      expect.objectContaining({ as: "a voice", converting }),
    );
  });
  it("has a name in any case", async () => {
    channels = [talk];
    const { name } = await readVoiceFile(file(".mp3"), { id: "a", begins: 0 });
    expect(name).toBe("Your file");
  });
  it("must have something to hear, and fit over a clip", async () => {
    channels = [new Float32Array(MIX_RATE)];
    const chosen = { id: "a", begins: 0 };
    await expect(readVoiceFile(file("a.wav"), chosen)).rejects.toThrow(
      "This file is silent. Choose another one.",
    );
    seconds = 1801;
    decodeAudio.mockClear();
    await expect(readVoiceFile(file("a.wav"), chosen)).rejects.toThrow(
      "Choose a file of up to 30 minutes.",
    );
    // Reading all of it could take more memory than there is.
    expect(decodeAudio).not.toHaveBeenCalled();
  });
});
