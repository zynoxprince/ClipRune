import { describe, expect, it } from "vitest";
import {
  GAIN_STEP,
  gainAt,
  hasSounds,
  loudnessBeside,
  needsLoudness,
  soundLevel,
  soundMix,
  speechTimes,
  TARGET_LOUDNESS,
  voiceLevels,
} from "@/lib/sound-mix";
import type { Project, SoundSettings, Word } from "@/lib/types";
import type { Waveform } from "@/lib/waveform";

const db = (gain: number) => 20 * Math.log10(gain);
const music = { id: "song", name: "Song.mp3" };
type Heard = Pick<
  Project,
  "words" | "waveform" | "cues" | "parts" | "bleeps" | "broll"
>;
const project = (settings: SoundSettings & Partial<Heard>) => ({
  cues: [],
  ...settings,
});
const clip = (start: number, end: number, cuts: [number, number][] = []) => ({
  start,
  end,
  cuts: cuts.map(([start, end]) => ({ start, end, kind: "manual" as const })),
});
const word = (start: number, end: number): Word => ({
  text: "word",
  start,
  end,
});
/** A waveform with the given loudness for every 0.2 seconds. */
function heard(
  parts: [seconds: number, loudness: number][],
  quiet?: [number, number][],
): Waveform {
  const loudness = parts.flatMap(([seconds, level]) =>
    new Array<number>(Math.round(seconds / 0.2)).fill(-level),
  );
  return { peaks: [1], duration: loudness.length * 0.2, loudness, quiet };
}

describe("how a clip sounds", () => {
  it("leaves sound alone that nobody changed", () => {
    expect(soundMix(project({}), clip(0, 10))).toBeUndefined();
    expect(
      soundMix(
        project({
          volume: 100,
          evenLoudness: false,
          mono: false,
          fadeIn: 0,
          fadeOut: 0,
          music: null,
          musicVolume: 80,
          musicStart: 12,
        }),
        clip(0, 10),
      ),
    ).toBeUndefined();
  });

  it("removes noise from sound that is otherwise as recorded", () => {
    expect(soundMix(project({ noise: "keep" }), clip(0, 10))).toBeUndefined();
    const mix = soundMix(project({ noise: "reduce" }), clip(0, 10))!;
    expect(mix).toMatchObject({ noise: "reduce", mono: false, limited: false });
    expect(mix.voice.every((gain) => gain === 1)).toBe(true);
    // A clip may keep the noise that its project removes.
    expect(
      soundMix(project({ noise: "keep", volume: 50 }), clip(0, 10))!.noise,
    ).toBeUndefined();
  });

  it("follows the volume and fades in and out", () => {
    const mix = soundMix(
      project({ volume: 50, fadeIn: 1, fadeOut: 2 }),
      clip(100, 110),
    )!;
    expect(mix.duration).toBeCloseTo(10);
    expect(mix.limited).toBe(false);
    expect(gainAt(mix.voice, 0)).toBe(0);
    expect(gainAt(mix.voice, 0.5)).toBeCloseTo(0.25, 2);
    expect(gainAt(mix.voice, 1)).toBeCloseTo(0.5);
    expect(gainAt(mix.voice, 7.9)).toBeCloseTo(0.5);
    expect(gainAt(mix.voice, 9)).toBeCloseTo(0.25, 2);
    expect(gainAt(mix.voice, 10)).toBeCloseTo(0, 5);
    // Louder than recorded may be too loud for a file.
    expect(soundMix(project({ volume: 150 }), clip(0, 10))!.limited).toBe(true);
  });

  it("shares a clip between fades that are longer than it", () => {
    const { voice } = soundMix(project({ fadeIn: 5, fadeOut: 5 }), clip(0, 2))!;
    expect(gainAt(voice, 1)).toBeCloseTo(1, 2);
    expect(gainAt(voice, 0.5)).toBeCloseTo(0.5, 2);
  });

  it("fades at the ends of the finished clip, not of the source", () => {
    const { voice, duration } = soundMix(
      project({ fadeOut: 1 }),
      clip(0, 10, [[2, 6]]),
    )!;
    expect(duration).toBeCloseTo(6);
    expect(gainAt(voice, 4.9)).toBeCloseTo(1, 2);
    expect(gainAt(voice, 5.5)).toBeCloseTo(0.5, 2);
  });

  it("knows gains between its steps and beyond its ends", () => {
    const gains = Float32Array.from([0, 1, 0.5]);
    expect(gainAt(gains, GAIN_STEP / 2)).toBeCloseTo(0.5);
    expect(gainAt(gains, GAIN_STEP * 1.5)).toBeCloseTo(0.75);
    expect(gainAt(gains, -1)).toBe(0);
    expect(gainAt(gains, 99)).toBe(0.5);
  });
});

describe("music", () => {
  const words = [word(12, 13), word(13.8, 15), word(20, 22)];
  const mix = (settings: SoundSettings & Partial<Heard>, cuts = clip(10, 30)) =>
    soundMix(project({ music, ...settings }), cuts)!;

  it("makes room before somebody speaks and returns in longer breaks", () => {
    const { gains } = mix({ words }).music!;
    const at = (time: number) => db(gainAt(gains, time));
    // Half volume is 12 decibels, and speech takes about 10 more.
    expect(at(1)).toBeCloseTo(-12, 0);
    expect(at(1.9)).toBeLessThan(-19);
    expect(at(2)).toBeCloseTo(-22.5, 0);
    // The short breath between two words is not worth coming back for.
    expect(at(3.4)).toBeCloseTo(-22.5, 0);
    expect(at(5.2)).toBeCloseTo(-22.5, 0);
    expect(at(7)).toBeCloseTo(-12, 0);
    expect(at(11)).toBeCloseTo(-22.5, 0);
    expect(at(14)).toBeCloseTo(-12, 0);
  });

  it("ends softly, and can stay equally loud", () => {
    const { gains, start } = mix({
      words,
      musicDucking: 0,
      musicVolume: 100,
      musicStart: 30,
    }).music!;
    expect(start).toBe(30);
    expect(gainAt(gains, 3)).toBeCloseTo(1);
    expect(gainAt(gains, 18.4)).toBeCloseTo(1, 2);
    expect(gainAt(gains, 19.25)).toBeCloseTo(0.5, 1);
    expect(gainAt(gains, 20)).toBeCloseTo(0, 5);
    expect(gainAt(gains, 0)).toBe(0);
  });

  it("follows how loud the recording is", () => {
    const level = (loudness: number, evenLoudness = false) =>
      db(
        gainAt(
          mix({
            waveform: heard([[40, loudness]], []),
            evenLoudness,
            musicDucking: 0,
          }).music!.gains,
          5,
        ),
      );
    expect(level(-14)).toBeCloseTo(-12, 0);
    expect(level(-24)).toBeCloseTo(-22, 0);
    // Nobody would hear anything of music that follows into silence.
    expect(level(-60)).toBeGreaterThan(-27);
    // Once speech is brought to the usual loudness, music is as well.
    expect(level(-24, true)).toBeCloseTo(-12, 0);
  });

  it("is missing from a clip that wants none", () => {
    expect(
      soundMix(project({ music: null, volume: 50 }), clip(0, 5))!.music,
    ).toBeUndefined();
  });
});

describe("another voice for a clip", () => {
  const beside = (...levels: [seconds: number, loudness: number][]) =>
    loudnessBeside({ waveform: heard(levels) }, clip(0, 20));
  it("is as loud as what else is said there, within limits", () => {
    expect(beside([20, -14])).toBeCloseTo(-14, 1);
    expect(beside([20, -17])).toBeCloseTo(-17, 1);
    // Nobody should have to turn it up, or down, for another voice.
    expect(beside([20, -31])).toBeCloseTo(-20, 5);
    expect(beside([20, -6])).toBeCloseTo(-12, 5);
    // What is outside of the clip does not matter.
    expect(beside([20, -17], [20, -6])).toBeCloseTo(-17, 1);
  });
  it("is as loud as usual where nothing is known, or nothing is heard", () => {
    expect(loudnessBeside({}, clip(0, 20))).toBe(TARGET_LOUDNESS);
    expect(beside([20, -100])).toBe(TARGET_LOUDNESS);
  });
});

describe("when somebody speaks", () => {
  const kept = [
    [10, 20],
    [30, 40],
  ] as const;
  it("follows cuts to the finished clip", () => {
    const words = [
      word(5, 11),
      word(18, 21),
      word(25, 26),
      word(31, 32),
      word(50, 51),
    ];
    expect(speechTimes(project({ words }), kept)).toEqual([
      [0, 1],
      [8, 12],
    ]);
  });
  it("listens for silence when words are not known", () => {
    const waveform = heard(
      [[60, -20]],
      [
        [0, 12],
        [15, 32],
      ],
    );
    expect(speechTimes(project({ waveform }), kept)).toEqual([
      [2, 5],
      [12, 20],
    ]);
  });
  it("falls back to the captions", () => {
    const cues = [
      { id: "a", start: 12, end: 14, text: "Hello" },
      { id: "b", start: 35, end: 45, text: "again" },
    ];
    expect(speechTimes(project({ cues }), kept)).toEqual([
      [2, 4],
      [15, 20],
    ]);
  });
  it("asks each video what it knows", () => {
    const parts = [0, 20, 40].map((start) => ({ name: `${start}.mp4`, start }));
    const words = [word(12, 14)];
    const cues = [
      { id: "a", start: 12, end: 14, text: "Hello" },
      { id: "b", start: 35, end: 38, text: "again" },
    ];
    // The second one has captions only, and nobody knows about the third one.
    expect(speechTimes(project({ parts, words, cues }), kept)).toEqual([
      [2, 4],
      [15, 18],
    ]);
    const waveform = heard(
      [[60, -20]],
      [
        [0, 33],
        [36, 60],
      ],
    );
    const known = project({ parts, words, cues, waveform });
    expect(speechTimes(known, kept)).toEqual([
      [2, 4],
      [13, 16],
    ]);
  });
  it("is quick for long clips with many cuts", () => {
    const words = Array.from({ length: 60_000 }, (_, index) =>
      word(index * 0.25, index * 0.25 + 0.2),
    );
    const many = Array.from(
      { length: 2_000 },
      (_, index) => [index * 7, index * 7 + 6] as const,
    );
    const started = performance.now();
    expect(speechTimes(project({ words }), many)).toHaveLength(1);
    expect(performance.now() - started).toBeLessThan(300);
  });
});

describe("even loudness", () => {
  const levelsOf = (
    waveform: Waveform,
    kept: [number, number][] = [[0, waveform.duration]],
  ) => {
    const steps = voiceLevels(waveform, kept)!;
    return (time: number) => gainAt(steps, time);
  };

  it("brings a clip to the loudness of other posts", () => {
    const at = levelsOf(heard([[20, -27]], []));
    expect(at(1)).toBeCloseTo(13, 1);
    expect(at(19)).toBeCloseTo(13, 1);
    expect(levelsOf(heard([[20, -8]], []))(10)).toBeCloseTo(-6, 1);
  });

  it("brings two voices together, changing over while nobody speaks", () => {
    const at = levelsOf(
      heard(
        [
          [10, -18],
          [1, -70],
          [10, -30],
        ],
        [[10, 11]],
      ),
    );
    const loud = -18 + at(5);
    const soft = -30 + at(16);
    expect(loud - soft).toBeLessThan(3.5);
    expect(loud).toBeLessThan(TARGET_LOUDNESS + 2.5);
    expect(soft).toBeGreaterThan(TARGET_LOUDNESS - 3);
    // Both keep their level to the first and last word.
    expect(at(9.8)).toBeCloseTo(at(5), 0);
    expect(at(11.2)).toBeCloseTo(at(16), 0);
  });

  it("moves without a jump where a cut joins two voices", () => {
    const waveform = heard(
      [
        [10, -18],
        [1, -70],
        [10, -30],
      ],
      [[10, 11]],
    );
    const at = levelsOf(waveform, [
      [0, 10],
      [11, 21],
    ]);
    let largest = 0;
    for (let time = 9; time < 11; time += GAIN_STEP)
      largest = Math.max(largest, Math.abs(at(time + GAIN_STEP) - at(time)));
    expect(largest).toBeLessThan(1.2);
    expect(at(9) - at(11)).toBeLessThan(-7);
  });

  it("does not treat a cough like a quiet voice", () => {
    const at = levelsOf(
      heard(
        [
          [10, -20],
          [1, -70],
          [0.4, -40],
          [1, -70],
          [10, -20],
        ],
        [
          [10, 11],
          [11.4, 12.4],
        ],
      ),
    );
    // A voice this quiet would be raised by 10.
    expect(at(11.2) - at(5)).toBeLessThan(5);
  });

  it("neither blows up noise nor breaks on silence", () => {
    expect(levelsOf(heard([[20, -55]], []))(10)).toBeLessThanOrEqual(24);
    const silent = heard([[20, -100]], [[0, 20]]);
    expect(voiceLevels(silent, [[0, 20]])).toBeUndefined();
    const { voice } = soundMix(
      project({ evenLoudness: true, waveform: silent }),
      clip(0, 20),
    )!;
    expect(gainAt(voice, 10)).toBe(1);
  });

  it("measures only what is left after the cuts", () => {
    const waveform = heard(
      [
        [10, -20],
        [10, -35],
      ],
      [],
    );
    expect(levelsOf(waveform, [[0, 9]])(4)).toBeCloseTo(6, 0);
  });

  it("needs to have listened first", () => {
    expect(voiceLevels(undefined, [[0, 5]])).toBeUndefined();
    expect(
      voiceLevels({ peaks: [1], duration: 9, quiet: [] }, [[0, 5]]),
    ).toBeUndefined();
  });
});

describe("sounds over a clip", () => {
  const sounds = [
    { id: "a", time: 2, sound: "ding" as const },
    { id: "b", time: 15, sound: "boom" as const, volume: 50 },
  ];
  const withSounds = { ...clip(0, 20, [[5, 10]]), sounds };
  const level = (settings: Parameters<typeof project>[0], time = 2) => {
    const { list, gains } = soundMix(project(settings), withSounds)!.sounds!;
    return list[0].gain * gainAt(gains, time);
  };

  it("are a part of the mix, and leave the voice alone", () => {
    const mix = soundMix(project({}), withSounds)!;
    const gain = soundLevel(project({}), withSounds);
    expect(mix.sounds!.list).toEqual([
      { sound: "ding", time: 2, gain },
      { sound: "boom", time: 10, gain: gain / 2 },
    ]);
    expect(mix.voice.every((gain) => gain === 1)).toBe(true);
    expect(mix.duration).toBe(15);
    // They can be louder together than a file can hold.
    expect(mix.limited).toBe(true);
    const none = { ...withSounds, sounds: [{ ...sounds[0], time: 7 }] };
    expect(soundMix(project({}), none)).toBeUndefined();
  });

  it("are quieter than voices, and as loud as somebody likes", () => {
    expect(db(level({}))).toBeCloseTo(-8, 0);
    expect(level({ soundVolume: 100 })).toBeCloseTo(4 * level({}), 5);
    expect(level({ soundVolume: 0 })).toBe(0);
    // Whatever happens to the video's own sound.
    expect(level({ volume: 0 })).toBe(level({}));
  });

  it("can be heard by themselves as loud as in the clip", () => {
    const waveform = heard([[20, -24]]);
    for (const settings of [{}, { waveform }, { waveform, soundVolume: 80 }])
      expect(soundLevel(project(settings), withSounds)).toBeCloseTo(
        level(settings),
        5,
      );
    // A clip that has everything cut out still has sounds to choose from.
    const none = clip(0, 20, [[0, 20]]);
    expect(soundLevel(project({}), none)).toBeCloseTo(level({}), 5);
  });

  it("fit a quiet recording, and one that is made louder", () => {
    const waveform = heard([[20, -24]]);
    expect(db(level({ waveform }) / level({}))).toBeCloseTo(-10, 0);
    expect(level({ waveform, evenLoudness: true })).toBeCloseTo(level({}), 5);
  });

  it("come and go with the clip", () => {
    expect(level({}, 0)).toBeCloseTo(level({}), 5);
    expect(level({}, 14.86)).toBeCloseTo(level({}), 5);
    expect(level({}, 14.94) / level({})).toBeCloseTo(0.5, 1);
    expect(level({}, 15)).toBeCloseTo(0, 5);
    const faded = level({ fadeIn: 2, fadeOut: 4 }, 1);
    expect(faded / level({})).toBeCloseTo(0.5, 2);
    expect(level({ fadeOut: 4 }, 13) / level({})).toBeCloseTo(0.5, 2);
  });

  it("make it matter how loud a recording is", () => {
    const quiet = { ...clip(0, 20), sounds: [] };
    expect(needsLoudness(project({}), withSounds)).toBe(true);
    expect(needsLoudness(project({}), quiet)).toBe(false);
    expect(needsLoudness(project({}))).toBe(false);
    expect(needsLoudness(project({ music }))).toBe(true);
    expect(needsLoudness(project({ evenLoudness: true }), quiet)).toBe(true);
    const cuts = clip(0, 20, [[5, 10]]);
    expect(needsLoudness(project({ soundFor: ["jumps"] }), cuts)).toBe(true);
    expect(needsLoudness(project({ soundFor: ["jumps"] }), quiet)).toBe(false);
    expect(hasSounds(project({ soundFor: ["jumps"] }), cuts)).toBe(true);
    expect(hasSounds(project({ music, evenLoudness: true }), quiet)).toBe(
      false,
    );
  });
});

describe("the own sound of a video over a clip", () => {
  const film = (volume?: number) => ({
    broll: [
      {
        ...{ id: "film", start: 4, end: 9, prompt: "Bakery" },
        film: { seconds: 12, volume },
      },
    ],
  });
  const range = clip(0, 20, [[2, 3]]);

  it("is a part of the mix, as loud beside the voice as somebody likes", () => {
    expect(soundMix(project(film()), range)).toBeUndefined();
    const waveform = heard([[20, -24]]);
    const mixed = (volume: number) =>
      soundMix(project({ waveform, ...film(volume) }), range)!;
    const { sounds, voice, limited } = mixed(100);
    // As loud as this quiet recording, which stays as it is.
    expect(sounds!.list).toHaveLength(1);
    expect(sounds!.list[0]).toMatchObject({
      sound: { id: "film", film: { seconds: 5 } },
      time: 3,
    });
    expect(db(sounds!.list[0].gain)).toBeCloseTo(-10, 0);
    expect(voice.every((gain) => gain === 1)).toBe(true);
    expect(limited).toBe(true);
    const half = mixed(50).sounds!.list[0].gain;
    expect(db(half / sounds!.list[0].gain)).toBeCloseTo(-12, 1);
  });

  it("does not follow the volume of the sounds that are added", () => {
    const sounds = [{ id: "a", time: 4, sound: "ding" as const }];
    const list = (soundVolume: number) =>
      soundMix(project({ soundVolume, ...film(80) }), { ...range, sounds })!
        .sounds!.list;
    expect(list(10)[0].gain).toBeLessThan(list(100)[0].gain);
    expect(list(10)[1].gain).toBe(list(100)[1].gain);
    expect(list(0)[1].sound).toMatchObject({ id: "film" });
  });

  it("makes it matter how loud a recording is", () => {
    expect(hasSounds(project(film(20)), range)).toBe(true);
    expect(needsLoudness(project(film(20)), range)).toBe(true);
    expect(hasSounds(project(film()), range)).toBe(false);
    // Another clip does not show it.
    expect(needsLoudness(project(film(20)), clip(10, 20))).toBe(false);
  });
});

describe("words that nobody gets to hear", () => {
  const bleeps = [
    { id: "a", start: 2, end: 2.5, of: [2, 2.5] as [number, number] },
    { id: "b", start: 12, end: 13, of: [12, 13] as [number, number] },
  ];
  const cut = clip(0, 20, [[5, 10]]);
  const mixed = (
    settings: Parameters<typeof project>[0],
    of: Parameters<typeof soundMix>[1] = cut,
  ) => soundMix(project({ bleeps, ...settings }), of)!;
  const sound = "beep";

  it("are a part of the mix, with a beep for each of them", () => {
    const mix = mixed({});
    expect(mix.hidden).toEqual([
      [2, 2.5],
      [7, 8],
    ]);
    const gain = expect.closeTo(0.1);
    expect(mix.sounds!.list).toEqual([
      { sound, time: 2, seconds: 0.5, gain },
      { sound, time: 7, seconds: 1, gain },
    ]);
    // The voice comes back as loud as it was, and nothing is louder than it.
    expect(mix.voice.every((gain) => gain === 1)).toBe(true);
    expect(mix.limited).toBe(false);
    expect(soundMix(project({ bleeps }), clip(14, 20))).toBeUndefined();
  });

  it("can be silent instead", () => {
    const mix = mixed({ bleepSound: "silence" });
    expect(mix.hidden).toHaveLength(2);
    expect(mix.sounds).toBeUndefined();
    expect(hasSounds(project({ bleeps }), cut)).toBe(true);
    expect(hasSounds(project({ bleeps, bleepSound: "silence" }), cut)).toBe(
      false,
    );
    expect(hasSounds(project({ bleeps }), clip(14, 20))).toBe(false);
    // A beep fits the recording, so it matters how loud that is.
    expect(needsLoudness(project({ bleeps }), cut)).toBe(true);
    expect(needsLoudness(project({ bleeps, bleepSound: "silence" }), cut)).toBe(
      false,
    );
  });

  it("beep as loud as the voice that they are heard instead of", () => {
    const beep = (settings: Parameters<typeof project>[0]) =>
      mixed(settings).sounds!.list[0].gain;
    expect(beep({ volume: 50 })).toBeCloseTo(0.05);
    // Nothing is heard of either of them.
    expect(mixed({ volume: 0 }).sounds).toBeUndefined();
    const waveform = heard([[20, -24]]);
    expect(db(beep({ waveform }) / 0.1)).toBeCloseTo(-10, 0);
    expect(beep({ waveform, evenLoudness: true })).toBeCloseTo(0.1);
    // How loud somebody wants effects to be is another matter.
    expect(beep({ soundVolume: 0 })).toBeCloseTo(0.1);
  });

  it("are heard in one order with all other sounds", () => {
    const sounds = [
      { id: "x", time: 1, sound: "ding" as const },
      { id: "y", time: 11, sound: "pop" as const },
    ];
    const { list } = mixed({}, { ...cut, sounds }).sounds!;
    expect(list.map(({ sound }) => sound)).toEqual([
      ...["ding", "beep", "pop", "beep"],
    ]);
  });
});

describe("a clip that plays faster", () => {
  it("is mixed for the time that it takes", () => {
    const faded = project({ fadeIn: 1, fadeOut: 2 });
    const mix = soundMix(faded, { ...clip(0, 20, [[5, 10]]), speed: 1.5 })!;
    expect(mix.duration).toBe(10);
    expect(mix.voice).toHaveLength(501);
    // Fades take as long as they were asked to.
    expect(gainAt(mix.voice, 0.5)).toBeCloseTo(0.5, 2);
    expect(gainAt(mix.voice, 1.02)).toBe(1);
    expect(gainAt(mix.voice, 7.98)).toBe(1);
    expect(gainAt(mix.voice, 9)).toBeCloseTo(0.5, 2);
  });
  it("evens out the moment that is heard", () => {
    const waveform = heard([
      [10, -30],
      [10, -16],
    ]);
    const usual = voiceLevels(waveform, [[0, 20]])!;
    const fast = voiceLevels(waveform, [[0, 20]], 2)!;
    expect(fast).toHaveLength(501);
    for (const time of [1, 4, 6, 9])
      expect(gainAt(fast, time)).toBeCloseTo(gainAt(usual, time * 2), 3);
  });
  it("makes room for speech, and lets music return in real breaks only", () => {
    const words = [word(1, 3), word(5, 7), word(12, 13)];
    const kept = [[0, 20]] as const;
    expect(speechTimes(project({ words }), kept)).toHaveLength(3);
    // At this speed the first break lasts just one second.
    expect(speechTimes(project({ words }), kept, 2)).toEqual([
      [0.5, 3.5],
      [6, 6.5],
    ]);
    const mix = soundMix(project({ words, music }), {
      ...clip(0, 20),
      speed: 2,
    })!;
    const under = (time: number) => gainAt(mix.music!.gains, time);
    expect(under(2)).toBeCloseTo(under(1), 5);
    expect(under(5.2)).toBeGreaterThan(under(2) * 2);
  });
});
