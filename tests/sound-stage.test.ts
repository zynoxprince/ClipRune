import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HeardSound } from "@/lib/clip-sounds";
import { soundKey } from "@/lib/effect-sounds";
import type { DecodedMusic } from "@/lib/music-store";
import { GAIN_STEP, type SoundMix } from "@/lib/sound-mix";
import { createSoundPlayer } from "@/lib/sound-player";
import { createSoundStage, type StagedMix } from "@/lib/sound-stage";
import {
  FakeAudioContext,
  FakeNode,
  FakeWorkletNode,
  type FakeTrack,
} from "./fixtures/fake-audio";

const DURATION = 20;
const gains = (value: (time: number) => number) =>
  Float32Array.from({ length: DURATION / GAIN_STEP + 1 }, (_, index) =>
    value(index * GAIN_STEP),
  );
const mixOf = (changes: Partial<SoundMix> = {}): SoundMix => ({
  duration: DURATION,
  voice: gains(() => 0.5),
  mono: false,
  limited: false,
  ...changes,
});
/** Eight seconds of music that are audible from 1 to 7. */
const song: DecodedMusic = {
  id: "song",
  buffer: {} as AudioBuffer,
  planes: [],
  from: 48_000,
  to: 7 * 48_000,
  gain: 2,
};
const withMusic = (start = 0): StagedMix => ({
  mix: mixOf({
    limited: true,
    music: {
      choice: { id: "song", name: "Song" },
      start,
      gains: gains((time) => (time < 5 ? 0.8 : 0.2)),
    },
  }),
  music: song,
});

function stageFor(source = new FakeNode("source")) {
  const context = new FakeAudioContext();
  const output = new FakeNode("output");
  const stage = createSoundStage(
    context as unknown as AudioContext,
    output as unknown as AudioNode,
    source as unknown as AudioNode,
  );
  const [gate, voice, bed, over] = context.gains;
  const playing = () => context.tracks.filter((track) => track.plays);
  /** Playback that reports its place 50 times a second. */
  const play = (from: number, to: number, speed = 1) => {
    for (let time = from; time < to; time += 0.02 * speed) {
      stage.follow(time, speed);
      context.currentTime += 0.02;
    }
  };
  return {
    ...{ context, output, source, stage, playing, play },
    ...{ gate, voice, bed, over },
  };
}

describe("playing a mix", () => {
  it("passes a video through unchanged without a mix", () => {
    const { source, output, voice, stage, playing } = stageFor();
    stage.cue(0);
    stage.follow(3);
    expect(source.reaches(output)).toBe(true);
    expect([...voice.targets]).toEqual([output]);
    expect(voice.gain.value).toBe(1);
    expect(voice.gain.glides).toEqual([]);
    expect(playing()).toEqual([]);
  });

  it("starts at the right level and glides to the next one", () => {
    const { stage, voice } = stageFor();
    stage.set({ mix: mixOf({ voice: gains((time) => (time < 1 ? 0.5 : 1)) }) });
    stage.cue(0.5);
    expect(voice.gain.value).toBe(0.5);
    expect(voice.gain.glides).toEqual([]);
    stage.follow(0.6);
    expect(voice.gain.glides).toEqual([]);
    stage.follow(2);
    expect(voice.gain.glides).toEqual([1]);
    // Outside of the clip a video sounds as recorded.
    stage.cue(undefined);
    stage.follow(undefined);
    expect(voice.gain.value).toBe(1);
  });

  it("catches peaks only where the mix may be too loud", () => {
    const { stage, voice } = stageFor();
    const kinds = () => [...voice.targets].map(({ kind }) => kind);
    expect(kinds()).toEqual(["output"]);
    stage.set({ mix: mixOf({ limited: true, mono: true }) });
    expect(kinds()).toEqual(["limiter"]);
    expect(voice).toMatchObject({
      channelCount: 1,
      channelCountMode: "explicit",
    });
    stage.set({ mix: mixOf() });
    expect(kinds()).toEqual(["output"]);
    expect(voice).toMatchObject({ channelCount: 2, channelCountMode: "max" });
  });

  it("plays one stretch of music under a clip, quieter where asked", () => {
    const { stage, bed, output, playing, play, context } = stageFor();
    stage.set(withMusic(2));
    stage.cue(0);
    expect(bed.gain.value).toBeCloseTo(0.8);
    play(0, 10);
    expect(context.tracks).toHaveLength(1);
    const [track] = playing();
    // Two seconds after the first audible one, and around in circles.
    expect(track).toMatchObject({
      startedAt: 3,
      loop: true,
      loopStart: 1,
      loopEnd: 7,
    });
    expect(track.reaches(output)).toBe(true);
    expect(bed.gain.value).toBeCloseTo(0.2);
    stage.pause();
    expect(playing()).toEqual([]);
  });

  it("follows somebody who jumps, but not a cut or a slow start", () => {
    const { stage, playing, play, context } = stageFor();
    stage.set(withMusic());
    stage.cue(0);
    play(0, 2);
    // Jumping over a cut held the picture up for half a second.
    context.currentTime += 0.5;
    play(2, 4);
    expect(context.tracks).toHaveLength(1);
    play(12, 13);
    expect(context.tracks).toHaveLength(2);
    // Twelve seconds in, a six second track is back at its beginning.
    expect(playing()[0].startedAt).toBeCloseTo(1, 5);
    // The clip repeats.
    play(0, 1);
    expect(context.tracks).toHaveLength(3);
    expect(playing()).toHaveLength(1);
  });

  it("starts over when the music gets too far ahead", () => {
    const { stage, play, context } = stageFor();
    stage.set(withMusic());
    stage.cue(0);
    play(0, 1);
    context.currentTime += 3;
    play(1, 2);
    expect(context.tracks).toHaveLength(2);
  });

  it("keeps the tempo of music while somebody watches at double speed", () => {
    const { stage, play, context } = stageFor();
    stage.set(withMusic());
    stage.cue(0);
    play(0, 16, 2);
    expect(context.tracks).toHaveLength(1);
  });

  it("changes tracks while playing, and stops with the clip", () => {
    const { stage, play, playing, context } = stageFor();
    stage.set(withMusic());
    stage.cue(0);
    play(0, 1);
    stage.set(withMusic(4));
    play(1, 2);
    expect(context.tracks).toHaveLength(2);
    // Moving a slider for the volume must not interrupt the music.
    const quieter = withMusic(4);
    quieter.mix.music!.gains = gains(() => 0.1);
    stage.set(quieter);
    play(2, 3);
    expect(context.tracks).toHaveLength(2);
    stage.set({ mix: mixOf() });
    stage.follow(3);
    expect(playing()).toEqual([]);
  });

  it("lets go of its source", () => {
    const { stage, source, output } = stageFor();
    stage.close();
    expect(source.reaches(output)).toBe(false);
  });
});

/** Half a second long, with its peak after a tenth of a second. */
const swish = {
  planes: [new Float32Array(24_000).fill(0.5), new Float32Array(24_000)],
  lead: 0.1,
};
const swishes = (...times: number[]): StagedMix => ({
  mix: mixOf({
    limited: true,
    sounds: {
      list: times.map((time) => ({ sound: "swish", time, gain: 0.8 })),
      gains: gains((time) => (time < 15 ? 0.4 : 0.2)),
    },
  }),
  sounds: new Map([["swish", swish]]),
});

/** How loud something is that has begun. */
const gainOf = (track: FakeTrack) =>
  ([...track.targets][0] as FakeAudioContext["gains"][0]).gain;

describe("playing sounds over a clip", () => {
  it("has the peak of each at its moment, and each of them once", () => {
    const { stage, play, over, output, context } = stageFor();
    stage.set(swishes(1, 3));
    stage.cue(0);
    expect(over.gain.value).toBeCloseTo(0.4);
    play(0, 5);
    expect(context.tracks).toHaveLength(2);
    const [first, second] = context.tracks;
    expect(first.begins).toBeCloseTo(0.9, 5);
    expect(second.begins).toBeCloseTo(2.9, 5);
    expect(first).toMatchObject({ startedAt: 0, loop: false });
    expect(first.reaches(output)).toBe(true);
    const buffer = first.buffer as AudioBuffer;
    expect(buffer.length).toBe(24_000);
    expect(buffer.getChannelData(0)[7]).toBe(0.5);
    // Nobody copies the same sound twice.
    expect(second.buffer).toBe(buffer);
    // It begins as loud as it is, or its first moment would be missing.
    expect(gainOf(first)).toMatchObject({ value: 0.8, glides: [] });
    // Once it is over, nothing is left of it.
    first.onended!();
    expect(first.reaches(output)).toBe(false);
  });

  it("begins in the middle where playback does", () => {
    const { stage, play, context } = stageFor();
    stage.set(swishes(2, 1));
    stage.cue(2.1);
    play(2.1, 2.5);
    // The other one is over already.
    expect(context.tracks).toHaveLength(1);
    expect(context.tracks[0].begins).toBeCloseTo(0, 5);
    expect(context.tracks[0].startedAt).toBeCloseTo(0.2, 5);
    // From its middle on, it comes without a click.
    expect(gainOf(context.tracks[0])).toMatchObject({ glides: [0.8] });
  });

  it("gets quieter where all of them do", () => {
    const { stage, play, over } = stageFor();
    stage.set(swishes(1));
    stage.cue(14);
    expect(over.gain.value).toBeCloseTo(0.4);
    play(14, 16);
    expect(over.gain.value).toBeCloseTo(0.2);
    expect(over.gain.glides.length).toBeGreaterThan(0);
  });

  it("stops with playback, and starts again from there", () => {
    const { stage, play, playing, context } = stageFor();
    stage.set(swishes(1));
    stage.cue(0.5);
    play(0.5, 1.1);
    expect(playing()).toHaveLength(1);
    stage.pause();
    expect(playing()).toEqual([]);
    stage.cue(1.1);
    play(1.1, 1.2);
    expect(context.tracks).toHaveLength(2);
    expect(context.tracks[1].startedAt).toBeCloseTo(0.2, 5);
  });

  it("follows somebody who jumps, but not a cut", () => {
    const { stage, play, playing, context } = stageFor();
    stage.set(swishes(1, 10));
    stage.cue(0);
    play(0, 1);
    // Jumping over a cut holds the picture up, and the sound goes on.
    context.currentTime += 0.4;
    play(1, 1.3);
    expect(playing()).toHaveLength(1);
    play(9.95, 10.1);
    expect(playing()).toHaveLength(1);
    expect(playing()[0].startedAt).toBeCloseTo(0.05, 5);
    // The clip repeats, and so do they.
    play(0.8, 1);
    expect(context.tracks).toHaveLength(3);
    expect(playing()).toHaveLength(1);
  });

  it("keeps its own tempo while somebody watches at double speed", () => {
    const { stage, play, context } = stageFor();
    stage.set(swishes(2));
    stage.cue(0);
    play(0, 4, 2);
    expect(context.tracks).toHaveLength(1);
    expect(context.tracks[0].begins).toBeCloseTo(0.9, 5);
  });

  it("changes while it plays", () => {
    const { stage, play, playing, context } = stageFor();
    stage.set(swishes(1));
    stage.cue(0);
    play(0, 1);
    // The same sound at the same time goes on, maybe louder.
    const louder = swishes(1, 5);
    louder.mix.sounds!.list = louder.mix.sounds!.list.map((sound) => ({
      ...sound,
      gain: 1.5,
    }));
    stage.set(louder);
    play(1, 1.1);
    expect(context.tracks).toHaveLength(1);
    expect(gainOf(context.tracks[0]).value).toBe(1.5);
    // One that is gone is not heard any longer.
    stage.set(swishes(5));
    play(1.1, 1.2);
    expect(playing()).toEqual([]);
    // Taking that back brings it back, too.
    stage.set(louder);
    play(1.2, 1.3);
    expect(playing()).toHaveLength(1);
    expect(playing()[0].startedAt).toBeCloseTo(0.3, 5);
    stage.follow(undefined);
    stage.set(undefined);
    expect(context.tracks).toHaveLength(2);
  });

  describe("that belong to a picture", () => {
    /** The own sound of a video that is seen for three seconds. */
    const bakery = {
      ...{ id: "film", name: "Bakery" },
      film: { from: 0, until: 12, seconds: 3 },
    };
    const film = { planes: [new Float32Array(144_000).fill(0.3)], lead: 0 };
    const seenAt = (
      time: number,
      gain = 0.6,
      others: HeardSound[] = [],
    ): StagedMix => ({
      mix: mixOf({
        limited: true,
        sounds: {
          list: [{ sound: bakery, time, gain }, ...others],
          gains: gains(() => 1),
        },
      }),
      sounds: new Map([
        [soundKey(bakery), film],
        ["ding", film],
      ]),
    });

    it("begin with it, and in the middle where playback does", () => {
      const { stage, play, context } = stageFor();
      stage.set(seenAt(2));
      stage.cue(1);
      play(1, 3);
      expect(context.tracks).toHaveLength(1);
      expect(context.tracks[0].begins).toBeCloseTo(1, 5);
      expect(context.tracks[0]).toMatchObject({ startedAt: 0 });
      expect(gainOf(context.tracks[0]).value).toBe(0.6);
      stage.pause();
      stage.cue(3.5);
      play(3.5, 3.6);
      expect(context.tracks).toHaveLength(2);
      expect(context.tracks[1].startedAt).toBeCloseTo(1.5, 5);
    });

    it("go by as fast as it does", () => {
      const { stage, play, playing, context } = stageFor();
      stage.set(seenAt(2));
      stage.cue(0);
      play(0, 3, 2);
      expect(context.tracks).toHaveLength(1);
      const [track] = context.tracks;
      expect(track.playbackRate.value).toBe(2);
      // Two seconds of the clip are over after one.
      expect(track.begins).toBeCloseTo(1, 5);
      // Somebody changes that while it plays.
      const seen = context.currentTime;
      play(3, 3.5, 0.5);
      expect(playing()).toHaveLength(1);
      expect(playing()[0]).not.toBe(track);
      expect(playing()[0].playbackRate.value).toBe(0.5);
      expect(playing()[0].startedAt).toBeCloseTo(1, 1);
      expect(playing()[0].begins).toBeCloseTo(seen, 5);
      // Its pitch changes at once, long before it would be too far away.
      stage.cue(1.9);
      play(1.9, 2.1);
      play(2.1, 2.14, 1.25);
      expect(playing().map((node) => node.playbackRate.value)).toEqual([1.25]);
      // It is over where it is over, however long that takes.
      stage.cue(4.9);
      play(4.9, 5.2, 0.5);
      expect(playing()).toHaveLength(1);
      stage.cue(5.01);
      play(5.01, 5.2, 0.5);
      expect(playing()).toHaveLength(0);
    });

    it("wait where it does, and go on from there", () => {
      const { stage, play, playing, context } = stageFor();
      stage.set(seenAt(1));
      stage.cue(1);
      play(1, 2);
      expect(playing()).toHaveLength(1);
      /** The clip stands still while its video is on its way somewhere. */
      const wait = (time: number, seconds: number) => {
        for (let passed = 0; passed < seconds; passed += 0.02) {
          stage.follow(time);
          context.currentTime += 0.02;
        }
      };
      // Nobody notices a moment.
      wait(2, 0.1);
      play(2, 2.2);
      expect(context.tracks).toHaveLength(1);
      wait(2.2, 0.5);
      expect(playing()).toEqual([]);
      expect(context.tracks).toHaveLength(1);
      play(2.2, 3);
      expect(context.tracks).toHaveLength(2);
      expect(playing()[0].startedAt).toBeCloseTo(1.22, 5);
      // The clip repeats, and it begins once that is seen.
      wait(1, 0.4);
      expect(playing()).toEqual([]);
      play(1, 1.5);
      expect(context.tracks).toHaveLength(3);
      expect(playing()[0].startedAt).toBeCloseTo(0.02, 5);
    });

    it("get back in time behind a jump that nobody has heard", () => {
      const { stage, play, playing, context } = stageFor();
      stage.set(seenAt(1, 0.6, [{ sound: "ding", time: 1.4, gain: 1 }]));
      stage.cue(1);
      play(1, 1.5);
      expect(playing()).toHaveLength(2);
      // A bit is missing now, but it is less than anybody would interrupt.
      play(1.56, 1.6);
      expect(context.tracks).toHaveLength(2);
      stage.landed();
      play(1.6, 1.8);
      expect(context.tracks).toHaveLength(3);
      expect(playing()).toHaveLength(2);
      expect(playing()[1].startedAt).toBeCloseTo(0.6, 5);
      // There may be none yet, or none at all.
      stage.set(undefined);
      stage.landed();
      play(2, 2.1);
      expect(playing()).toEqual([]);
    });

    it("get louder without beginning anew, and move with their video", () => {
      const { stage, play, playing, context } = stageFor();
      stage.set(seenAt(1));
      stage.cue(1);
      play(1, 1.5);
      stage.set(seenAt(1, 0.9));
      play(1.5, 1.6);
      expect(context.tracks).toHaveLength(1);
      expect(gainOf(context.tracks[0]).value).toBe(0.9);
      stage.set(seenAt(0.5));
      play(1.6, 1.7);
      expect(playing()).toHaveLength(1);
      expect(playing()[0].startedAt).toBeCloseTo(1.1, 5);
    });
  });

  it("is silent about sounds that are not loaded yet", () => {
    const { stage, play, context } = stageFor();
    const loading = { ...swishes(1), sounds: undefined };
    stage.set(loading);
    stage.cue(0);
    play(0, 1);
    expect(context.tracks).toEqual([]);
    stage.set(swishes(1));
    play(1, 1.1);
    expect(context.tracks).toHaveLength(1);
  });
});

describe("a voice that nobody gets to hear for a while", () => {
  const hidden = [
    [1, 1.4],
    [3, 3.5],
  ] as const;
  const hiding = (): StagedMix => ({
    // Every edit makes a new mix, with the same times in it.
    mix: mixOf({ hidden: hidden.map((range) => [...range] as const) }),
  });
  type Stage = ReturnType<typeof stageFor>;
  /** How much of the voice is heard at every hundredth of a second. */
  function listen(
    { stage, gate, context }: Stage,
    /** Whenever playback tells where it is, and when that is. */
    reports: readonly (readonly [at: number, time: number])[],
    until: number,
    speed = 1,
  ) {
    const heard = new Map<number, number>();
    const left = [...reports];
    for (let step = 0; step <= Math.round(until * 100); step++) {
      context.currentTime = step / 100;
      while (left.length && left[0][0] <= context.currentTime + 1e-9)
        stage.follow(left.shift()![1], speed);
      heard.set(step, gate.gain.heard());
    }
    return (at: number) => heard.get(Math.round(at * 100))!;
  }
  const every = (seconds: number, until: number, place = (at: number) => at) =>
    Array.from({ length: Math.ceil(until / seconds) }, (_, index) => {
      const at = index * seconds;
      return [at, place(at)] as const;
    });
  const silent = (value: number) => expect(value).toBeLessThan(0.01);
  const audible = (value: number) => expect(value).toBeGreaterThan(0.98);

  it("leaves before the first of them, and comes back after the last", () => {
    const player = stageFor();
    player.stage.set(hiding());
    player.stage.cue(0);
    const heard = listen(player, every(0.02, 5), 5);
    for (const at of [0, 0.5, 0.97, 1.5, 2.5, 2.97, 3.6, 5]) audible(heard(at));
    for (const at of [1, 1.2, 1.4, 3, 3.25, 3.5]) silent(heard(at));
    // Nobody hears a click either.
    expect(player.gate.gain.glides.length).toBeGreaterThan(0);
  });

  it("does so in time however rarely a slow computer looks", () => {
    for (const seconds of [0.1, 0.35, 0.7]) {
      const player = stageFor();
      player.stage.set(hiding());
      player.stage.cue(0);
      const heard = listen(player, every(seconds, 5), 5);
      for (const [start, end] of hidden)
        for (let at = start; at <= end; at += 0.05) silent(heard(at));
      audible(heard(0.95));
      audible(heard(2.95));
      // It never comes back before playback has really passed them.
      audible(heard(1.4 + seconds + 0.1));
    }
  });

  it("waits with a video that stands still for a moment", () => {
    const player = stageFor();
    player.stage.set(hiding());
    player.stage.cue(0);
    /** From 0.9 on, it takes half a second until playback goes on. */
    const place = (at: number) => (at < 0.9 ? at : Math.max(0.9, at - 0.5));
    const heard = listen(player, every(0.02, 4, place), 4);
    // The end of the wait is known only once it is over.
    audible(heard(1.38));
    for (const at of [1.5, 1.7, 1.9]) silent(heard(at));
    audible(heard(2));
    audible(heard(3.4));
    silent(heard(3.5));
  });

  it("follows somebody who watches faster, or jumps", () => {
    const player = stageFor();
    player.stage.set(hiding());
    player.stage.cue(0);
    const fast = listen(
      player,
      every(0.02, 2, (at) => at * 2),
      2,
      2,
    );
    audible(fast(0.47));
    for (const at of [0.5, 0.6, 0.7]) silent(fast(at));
    audible(fast(0.8));
    const jumping = stageFor();
    jumping.stage.set(hiding());
    jumping.stage.cue(0);
    const place = (at: number) => (at < 0.3 ? at : at + 2.8);
    const heard = listen(jumping, every(0.02, 1, place), 1);
    audible(heard(0.29));
    silent(heard(0.36));
    audible(heard(0.8));
  });

  it("leaves sooner when somebody makes it faster just before", () => {
    const { stage, gate, context } = stageFor();
    stage.set(hiding());
    stage.cue(0);
    const seen = (at: number, time: number, speed: number) => {
      context.currentTime = at;
      stage.follow(time, speed);
    };
    seen(0.6, 0.6, 1);
    seen(0.65, 0.65, 2);
    context.currentTime = 0.82;
    audible(gate.gain.heard(0.8));
    silent(gate.gain.heard(0.83));
  });

  it("is silent from the beginning where playback begins in one", () => {
    const { stage, gate } = stageFor();
    stage.set(hiding());
    stage.cue(1.1);
    expect(gate.gain.heard()).toBe(0);
    expect(gate.gain.glides).toEqual([]);
    stage.follow(1.12);
    expect(gate.gain.heard()).toBe(0);
    // Whoever stops there hears nothing of it while the sound fades.
    stage.pause();
    expect(gate.gain.heard()).toBe(0);
    stage.cue(1.45);
    expect(gate.gain.heard()).toBe(1);
  });

  it("comes back when nothing is hidden there anymore", () => {
    const { stage, gate, context } = stageFor();
    const opens = (act: () => void) => {
      stage.set(hiding());
      stage.cue(1.1);
      act();
      context.currentTime += 0.2;
      return gate.gain.heard();
    };
    audible(
      opens(() => {
        stage.set({ mix: mixOf() });
        stage.follow(1.12);
      }),
    );
    audible(opens(() => stage.follow(undefined)));
    audible(
      opens(() => {
        stage.set(undefined);
        stage.follow(1.12);
      }),
    );
    // Changing something else does not let a part of it through.
    silent(
      opens(() => {
        stage.set(hiding());
        stage.follow(1.12);
      }),
    );
  });

  it("is silent before noise is removed, which takes a moment", async () => {
    vi.stubGlobal("AudioWorkletNode", FakeWorkletNode);
    const { stage, gate, source, voice } = stageFor();
    const noise = { sampleRate: 48_000, powers: new Float32Array(9) };
    stage.set({ mix: { ...hiding().mix, noise: "remove" }, noise });
    await settled();
    expect([...source.targets]).toEqual([gate]);
    expect(gate.targets.has(voice)).toBe(false);
    expect(gate.reaches(voice)).toBe(true);
    vi.unstubAllGlobals();
  });
});

const settled = () => new Promise((resolve) => setTimeout(resolve));

describe("removing noise while it plays", () => {
  const noise = { sampleRate: 48_000, powers: new Float32Array(9) };
  const removing = (kind: SoundMix["noise"]): StagedMix => ({
    mix: mixOf({ noise: kind }),
    noise,
  });
  const names = (node: FakeNode) => [...node.targets].map(({ kind }) => kind);
  beforeEach(() => {
    FakeWorkletNode.created = [];
    vi.stubGlobal("AudioWorkletNode", FakeWorkletNode);
  });
  afterEach(() => {
    FakeAudioContext.modules = async () => {};
    vi.unstubAllGlobals();
  });

  it("leads a video through the remover once that is there", async () => {
    const { stage, source, gate, voice, output } = stageFor();
    stage.set(removing("remove"));
    // Nobody has to wait for it in silence.
    expect([...gate.targets]).toEqual([voice]);
    await settled();
    expect(names(gate)).toEqual(["noise-remover"]);
    const [remover] = FakeWorkletNode.created;
    expect([...remover.targets]).toEqual([voice]);
    expect(remover.options.processorOptions).toEqual({ least: 0.06, noise });
    expect(source.reaches(output)).toBe(true);
  });

  it("changes its settings without an interruption", async () => {
    const { stage, gate } = stageFor();
    stage.set(removing("remove"));
    await settled();
    stage.set(removing("reduce"));
    // The volume has nothing to do with it.
    stage.set({ mix: mixOf({ noise: "reduce", mono: true }), noise });
    expect(FakeWorkletNode.created).toHaveLength(1);
    const [remover] = FakeWorkletNode.created;
    expect(remover.messages).toEqual([{ least: 0.25, noise }]);
    expect(names(gate)).toEqual(["noise-remover"]);
  });

  it("plays past it when the noise may stay, and ends it", async () => {
    const { stage, gate, voice } = stageFor();
    stage.set(removing("reduce"));
    await settled();
    stage.set({ mix: mixOf() });
    expect([...gate.targets]).toEqual([voice]);
    const [remover] = FakeWorkletNode.created;
    expect(remover.targets.size).toBe(0);
    expect(remover.messages).toEqual([null]);
    // It is there right away the second time.
    stage.set(removing("reduce"));
    expect(names(gate)).toEqual(["noise-remover"]);
  });

  it("does not begin when nobody wants it any more", async () => {
    const { stage, gate, voice } = stageFor();
    stage.set(removing("remove"));
    stage.set(undefined);
    await settled();
    expect([...gate.targets]).toEqual([voice]);
    const closed = stageFor();
    closed.stage.set(removing("remove"));
    closed.stage.close();
    await settled();
    expect(closed.source.targets.size).toBe(0);
    expect(FakeWorkletNode.created).toHaveLength(0);
  });

  it("keeps a video audible in a browser that cannot do it", async () => {
    FakeAudioContext.modules = async () => {
      throw new Error("Unsupported");
    };
    const { stage, source, output } = stageFor();
    stage.set(removing("remove"));
    await settled();
    expect(names(source)).toEqual(["gain"]);
    expect(source.reaches(output)).toBe(true);
  });

  it("lets go of its source", async () => {
    const { stage, source } = stageFor();
    stage.set(removing("remove"));
    await settled();
    stage.close();
    expect(source.targets.size).toBe(0);
    expect(FakeWorkletNode.created[0].messages).toEqual([null]);
  });
});

describe("the preview's sound", () => {
  const video = () => ({}) as HTMLVideoElement;
  const context = () => FakeAudioContext.created[0];
  beforeEach(() => {
    FakeAudioContext.created = [];
    FakeAudioContext.allowed = true;
    vi.stubGlobal("AudioContext", FakeAudioContext);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("leaves a video alone until there is something to change", async () => {
    const player = createSoundPlayer();
    const element = video();
    player.play(element, 0);
    player.follow(element, 1, 1);
    await settled();
    expect(FakeAudioContext.created).toHaveLength(0);
    // A setting that changes while the clip plays is heard right away.
    player.set({ mix: mixOf() });
    player.follow(element, 2, 1);
    await settled();
    expect(context().elements.has(element)).toBe(true);
    expect(context().state).toBe("running");
  });

  it("keeps a video audible where the browser does not allow a mix", async () => {
    FakeAudioContext.allowed = false;
    const player = createSoundPlayer();
    const element = video();
    player.set({ mix: mixOf() });
    player.play(element, 0);
    await settled();
    expect(context().elements.size).toBe(0);
    // The next click may be allowed to start sound.
    FakeAudioContext.allowed = true;
    player.play(element, 0);
    await settled();
    expect(context().elements.size).toBe(1);
    expect(FakeAudioContext.created).toHaveLength(1);
  });

  it("connects every video once, and only the one that plays", async () => {
    const player = createSoundPlayer();
    const [first, second] = [video(), video()];
    player.set({ mix: mixOf() });
    for (const element of [first, second, first]) {
      player.play(element, 0);
      await settled();
    }
    const heard = (element: object) =>
      context().elements.get(element)!.reaches(context().destination);
    expect(context().elements.size).toBe(2);
    expect(heard(first)).toBe(true);
    expect(heard(second)).toBe(false);
  });

  it("mutes music as well, before and while it plays", async () => {
    const player = createSoundPlayer();
    player.mute(true);
    player.set(withMusic());
    // The animated sample has no video.
    player.play(undefined, 0);
    await settled();
    player.follow(undefined, 0, 1);
    const [track] = context().tracks;
    expect(track.plays).toBe(true);
    const output = context().gains.find(({ targets }) =>
      targets.has(context().destination),
    )!;
    expect(output.gain.value).toBe(0);
    player.mute(false);
    expect(output.gain.value).toBe(1);
    player.pause();
    expect(track.plays).toBe(false);
  });

  it("lets somebody hear a sound by itself, also where it is muted", async () => {
    const player = createSoundPlayer();
    player.mute(true);
    const { promise, resolve: load } = Promise.withResolvers<typeof swish>();
    void player.hear(promise, 0.3);
    // It is ready for sound while somebody clicks, which is what counts.
    expect(context().state).toBe("running");
    load(swish);
    await settled();
    const [first] = context().tracks;
    expect(first.plays).toBe(true);
    expect(first.reaches(context().destination)).toBe(true);
    expect(context().gains.at(-1)!.gain.value).toBe(0.3);
    // The next one ends it at once.
    const next = player.hear(Promise.resolve(swish), 0.3);
    expect(first.plays).toBe(false);
    await next;
    expect(context().tracks).toHaveLength(2);
    expect(context().elements.size).toBe(0);
  });

  it("does not surprise anybody with a sound that had to wait", async () => {
    vi.useFakeTimers();
    try {
      const player = createSoundPlayer();
      const { promise, resolve: allow } = Promise.withResolvers<void>();
      const resume = vi
        .spyOn(FakeAudioContext.prototype, "resume")
        .mockReturnValue(promise);
      const heard = player.hear(Promise.resolve(swish), 1);
      await vi.advanceTimersByTimeAsync(1000);
      await heard;
      resume.mockRestore();
      // The next click starts what was waiting, but not that sound.
      allow();
      await player.hear(Promise.resolve(swish), 1);
      expect(context().tracks).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("only plays the last of several sounds that take a moment", async () => {
    const player = createSoundPlayer();
    const { promise, resolve: load } = Promise.withResolvers<typeof swish>();
    void player.hear(promise, 1);
    await player.hear(Promise.resolve(swish), 0.5);
    load(swish);
    await settled();
    expect(context().tracks).toHaveLength(1);
    // Nor does one come after somebody has left.
    void player.hear(Promise.resolve(swish), 1);
    player.close();
    await settled();
    expect(context().tracks).toHaveLength(1);
    await expect(
      player.hear(Promise.reject(new Error("Not there")), 1),
    ).rejects.toThrow("Not there");
  });

  it("closes what it opened and can start again", async () => {
    const player = createSoundPlayer();
    const element = video();
    player.set({ mix: mixOf() });
    player.play(element, 0);
    await settled();
    player.close();
    expect(context().state).toBe("closed");
    player.play(element, 0);
    await settled();
    expect(FakeAudioContext.created).toHaveLength(2);
    expect(FakeAudioContext.created[1].elements.size).toBe(1);
  });
});
