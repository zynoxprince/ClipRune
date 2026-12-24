import { describe, expect, it, vi } from "vitest";
import { MIX_RATE } from "../src/lib/mix-audio";
import type { VoiceOver } from "../src/lib/overdub";
import { gainAt, soundMix } from "../src/lib/sound-mix";
import type { SoundPlayer } from "../src/lib/sound-player";
import type { StagedMix } from "../src/lib/sound-stage";
import { createProject, type Clip, type Project } from "../src/lib/types";
import {
  createVoicePlayer,
  stagedVoice,
  withVoice,
} from "../src/lib/voice-stage";
import { beginAt } from "../src/lib/voice-takes";
import { pitchAt, takeOf } from "./helpers/takes";

const CLIP: Clip = { id: "clip", title: "Clip", start: 10, end: 30 };
const project = (changes: Partial<Project> = {}): Project => ({
  ...createProject("Talk", 60, "talk.mp4", 1920, 1080),
  clips: [CLIP],
  ...changes,
});
const voiceOver = (changes: Partial<VoiceOver> = {}): VoiceOver => ({
  takes: [takeOf([[5, 8]])],
  volume: 100,
  own: "quieter",
  left: 20,
  ...changes,
});
/** The take is at −20 LUFS, and has to get to this. */
const upTo = (loudness: number) => 10 ** ((loudness + 20) / 20);
/** What else is heard in the clip, with nothing of it loaded. */
const stagedMix = (styled: Project): StagedMix => {
  const mix = soundMix(styled, styled.clips[0])!;
  expect(mix).toBeDefined();
  return { mix, sounds: new Map() };
};

describe("a voice over what is heard in a clip", () => {
  it("is heard by itself where nothing is mixed yet", () => {
    const { mix, sounds } = withVoice(
      undefined,
      stagedVoice(project(), CLIP, voiceOver()),
    );
    expect(mix.duration).toBe(20);
    expect(mix.limited).toBe(true);
    expect(gainAt(mix.voice, 2)).toBe(1);
    expect(gainAt(mix.voice, 6)).toBeCloseTo(0.2);
    expect(gainAt(mix.voice, 12)).toBeCloseTo(1);
    const { list, gains } = mix.sounds!;
    expect(new Set(gains)).toEqual(new Set([1]));
    expect(list).toHaveLength(1);
    const [voice] = list;
    // It comes with a moment of what was before it.
    expect(voice.time).toBeCloseTo(4.8);
    expect(voice.gain).toBeCloseTo(upTo(-14));
    const [plane] = [...sounds!.values()][0].planes;
    expect(plane.length / MIX_RATE).toBeCloseTo(3.4, 3);
    expect(pitchAt(plane, 1000, 0.3, 3.1)).toBeCloseTo(0.1, 3);
    expect(pitchAt(plane, 1000, 0, 0.19)).toBeLessThan(0.001);
  });

  it("is one of many things, in the order of the clip", () => {
    const styled = project({
      clips: [
        {
          ...CLIP,
          sounds: [
            { id: "a", time: 11, sound: "ding" },
            { id: "b", time: 20, sound: "pop" },
          ],
        },
      ],
      fadeOut: 2,
    });
    const [clip] = styled.clips;
    const before = stagedMix(styled);
    const staged = stagedVoice(styled, clip, voiceOver());
    const { mix, sounds } = withVoice(before, staged);
    expect(
      mix.sounds!.list.map(({ sound }) =>
        typeof sound === "string" ? sound : sound.name,
      ),
    ).toEqual(["ding", "take", "pop"]);
    // They share how loud everything is, so that it all fades out together.
    expect(mix.sounds!.gains).toBe(before.mix.sounds!.gains);
    expect(sounds!.size).toBe(1);
    // What was there before is still the same.
    expect(before.mix.sounds!.list).toHaveLength(2);
    expect(gainAt(before.mix.voice, 6)).toBe(1);
    // And it fades out just as well without them.
    const alone = withVoice(undefined, staged).mix.sounds!.gains;
    expect(gainAt(alone, 10)).toBe(1);
    expect(gainAt(alone, 19.9)).toBeLessThan(0.1);
  });

  it("silences words that nobody should hear, if it says something else", () => {
    const styled = project({
      bleeps: [
        { id: "a", start: 16.2, end: 16.6 },
        { id: "b", start: 25, end: 25.4 },
      ],
    });
    const { mix } = withVoice(
      stagedMix(styled),
      stagedVoice(styled, CLIP, voiceOver({ own: "keep" })),
    );
    expect(gainAt(mix.voice, 5.5)).toBe(1);
    expect(gainAt(mix.voice, 6.4)).toBe(0);
    // The other one is still bleeped the usual way.
    expect(gainAt(mix.voice, 15.2)).toBe(1);
    expect(mix.hidden).toHaveLength(2);
  });

  it("takes nothing away from what was there", () => {
    const styled = project({
      ...{ volume: 80, bleeps: [{ id: "a", start: 16.2, end: 16.6 }] },
      bleepSound: "silence",
    });
    const before = stagedMix(styled);
    expect(before.mix.limited).toBe(false);
    const ding = { planes: [new Float32Array(3)], lead: 0 };
    const staged = stagedVoice(styled, CLIP, voiceOver({ own: "keep" }));
    const { mix, sounds } = withVoice(
      { ...before, sounds: new Map([["ding", ding]]) },
      staged,
    );
    expect(sounds!.get("ding")).toBe(ding);
    expect(sounds!.size).toBe(2);
    // Two sounds can be too loud together, which one is not.
    expect(mix.limited).toBe(true);
    // The voice is the same in whatever it is heard over next.
    expect(gainAt(mix.voice, 6.4)).toBe(0);
    expect(gainAt(staged.own, 6.4)).toBeCloseTo(0.8);
  });

  it("is as loud as it will be in the video", () => {
    const level = (changes: Partial<Project>, wanted = voiceOver()) =>
      stagedVoice(project(changes), CLIP, wanted).sounds[0].gain;
    const quieter = voiceOver({ loudness: -18 });
    expect(level({}, quieter)).toBeCloseTo(upTo(-18));
    // Everything gets to the same level later.
    expect(level({ evenLoudness: true }, quieter)).toBeCloseTo(upTo(-14));
    expect(level({}, voiceOver({ volume: 50 }))).toBeCloseTo(upTo(-14) / 2);
    const quiet = stagedVoice(project({ volume: 50 }), CLIP, voiceOver());
    expect(quiet.sounds[0].gain).toBeCloseTo(upTo(-14));
    expect(gainAt(quiet.own, 2)).toBe(0.5);
    expect(gainAt(quiet.own, 6)).toBeCloseTo(0.1);
  });

  it("stays the same sound while somebody changes how it is heard", () => {
    const [take] = voiceOver().takes;
    const staged = (changes: Partial<VoiceOver>) => {
      const { sounds, loaded } = stagedVoice(
        project(),
        CLIP,
        voiceOver({ takes: [take], ...changes }),
      );
      return { ...sounds[0], loaded: [...loaded.values()][0] };
    };
    const before = staged({});
    const moved = staged({ takes: [beginAt(take, 9, 20)], volume: 40 });
    expect(moved.time).toBeCloseTo(8.8);
    expect(moved.sound).toEqual(before.sound);
    expect(moved.loaded).toBe(before.loaded);
    // Another recording, or less of the same one, is something else.
    const other = staged({ takes: [takeOf([[5, 8]])] });
    expect(other.sound.id).not.toBe(before.sound.id);
    const late = staged({ takes: [beginAt(take, 18, 20)] });
    expect(late.sound.id).not.toBe(before.sound.id);
    expect(late.loaded.planes[0].length / MIX_RATE).toBeCloseTo(2.2, 3);
  });
});

describe("the player for all of that", () => {
  const fakePlayer = () =>
    ({
      ...{ play: vi.fn(), follow: vi.fn(), pause: vi.fn(), set: vi.fn() },
      ...{ mute: vi.fn(), hear: vi.fn(), close: vi.fn() },
    }) satisfies SoundPlayer;

  it("adds the voice to whatever is heard, in any order", () => {
    const inner = fakePlayer();
    const { player, setVoice } = createVoicePlayer(inner);
    const styled = project({ volume: 50 });
    const mix = stagedMix(styled);
    const voice = stagedVoice(styled, CLIP, voiceOver());
    const names = () =>
      (inner.set.mock.lastCall![0] as StagedMix).mix.sounds?.list.length;
    player.set(mix);
    expect(inner.set).toHaveBeenLastCalledWith(mix);
    setVoice(voice);
    expect(names()).toBe(1);
    // The same again is no news.
    setVoice(voice);
    expect(inner.set).toHaveBeenCalledTimes(2);
    player.set(undefined);
    expect(names()).toBe(1);
    setVoice(undefined);
    expect(inner.set).toHaveBeenLastCalledWith(undefined);
    // Everything else is up to the player.
    player.mute(true);
    expect(inner.mute).toHaveBeenCalledWith(true);
  });

  it("tells which moment of the clip is seen", () => {
    const inner = fakePlayer();
    const { player, watch } = createVoicePlayer(inner);
    const seen: number[] = [];
    player.follow(undefined, 1, 1);
    watch((time) => seen.push(time));
    player.follow(undefined, 2, 1);
    // Past the end of the clip, there is nothing to talk about.
    player.follow(undefined, undefined, 1);
    watch(undefined);
    player.follow(undefined, 3, 1);
    expect(seen).toEqual([2]);
    expect(inner.follow).toHaveBeenCalledTimes(4);
  });
});
