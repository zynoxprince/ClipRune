import { describe, expect, it } from "vitest";
import type { VoiceOver } from "../src/lib/overdub";
import { projectSchema } from "../src/lib/project-schema";
import { wordedParts } from "../src/lib/said";
import {
  alsoIn,
  besidesVoice,
  captionsBehind,
  heardOver,
  overdubbed,
  overdubOver,
  talkedOver,
} from "../src/lib/talked-over";
import { createProject, type Clip, type Project } from "../src/lib/types";
import { pitchAt, takeOf } from "./helpers/takes";

const CLIP: Clip = { id: "clip", title: "Clip", start: 10, end: 30 };
/** One caption of one word for every second of a minute. */
function talk(changes: Partial<Project> = {}): Project {
  const words = Array.from({ length: 60 }, (_, second) => ({
    text: `word${second}`,
    start: second + 0.1,
    end: second + 0.9,
  }));
  return {
    ...createProject("Talk", 60, "talk.mp4", 1920, 1080),
    updatedAt: 0,
    words,
    cues: words.map((word) => ({ id: word.text, ...word })),
    clips: [CLIP],
    ...changes,
  };
}
const voiceOver = (
  /** When somebody speaks, in seconds of the clip. */
  speech: [number, number][],
  changes: Partial<VoiceOver> = {},
): VoiceOver => ({
  takes: [takeOf(speech)],
  volume: 100,
  own: "quieter",
  left: 20,
  ...changes,
});
/** Which seconds have no captions anymore. */
const goneFrom = (before: Project, after: Project) =>
  before.cues.filter((cue) => !after.cues.includes(cue)).map(({ id }) => id);

describe("a voice over a clip", () => {
  const over = voiceOver([[5, 8]]);

  it("takes the place of what nobody can follow anymore", () => {
    const before = talk({
      bleeps: [
        { id: "a", start: 16.1, end: 16.4 },
        { id: "b", start: 20.1, end: 20.4 },
      ],
    });
    const after = talkedOver(before, CLIP, over);
    // The video only gets louder again when it is quiet for a moment.
    const gone = ["word15", "word16", "word17", "word18"];
    expect(goneFrom(before, after)).toEqual(gone);
    expect(captionsBehind(before, CLIP, over)).toBe(4);
    const texts = after.words!.map(({ text }) => text);
    expect(texts).toHaveLength(56);
    expect(texts).not.toContain("word16");
    expect(after.bleeps).toEqual([before.bleeps![1]]);
    // A moment around it helps whoever writes it down.
    expect(after.unwritten).toEqual([{ start: 14.8, end: 18.2 }]);
    // Nothing else is any different.
    const same = ["name", "duration", "fileName", "width", "clips"] as const;
    for (const key of same) expect(after[key]).toBe(before[key]);
    expect(after.updatedAt).toBeGreaterThan(0);
  });

  it("leaves everything that is still easy to follow", () => {
    const before = talk({ bleeps: [{ id: "a", start: 16.1, end: 16.4 }] });
    for (const own of [
      { ...over, own: "keep" },
      { ...over, left: 60 },
    ] as const) {
      const after = talkedOver(before, CLIP, own);
      expect(after.cues).toBe(before.cues);
      expect(after.words).toBe(before.words);
      expect(after.bleeps).toBe(before.bleeps);
      expect(after.unwritten).toEqual([{ start: 14.8, end: 18.2 }]);
      expect(captionsBehind(before, CLIP, own)).toBe(0);
    }
  });

  it("can be all that is heard in the whole clip", () => {
    const before = talk({ bleeps: [{ id: "a", start: 16.1, end: 16.4 }] });
    const after = talkedOver(before, CLIP, { ...over, own: "off" });
    expect(after.cues.map(({ id }) => id)).toEqual(
      before.cues.filter((_, at) => at < 10 || at >= 30).map(({ id }) => id),
    );
    expect(after.words).toHaveLength(40);
    expect(after.bleeps).toBeUndefined();
    expect(captionsBehind(before, CLIP, { ...over, own: "off" })).toBe(20);
  });

  it("is where the clip is, whatever that leaves out and however fast it is", () => {
    const clip: Clip = {
      ...CLIP,
      // Only 10–12 and 20–30 are seen, twice as fast.
      cuts: [{ kind: "manual", start: 12, end: 20 }],
      speed: 2,
    };
    const before = talk({ clips: [clip] });
    // From half a second before the cut to one second after it.
    const across = voiceOver([[0.5, 2]]);
    const after = talkedOver(before, clip, across);
    expect(after.unwritten).toEqual([
      { start: 10.6, end: 12 },
      { start: 20, end: 22.4 },
    ]);
    // What is cut out of the clip has the sound that it always had.
    expect(goneFrom(before, after)).toEqual([
      ...["word11", "word20", "word21", "word22"],
    ]);
  });

  it("only takes the place of what is said at the same time", () => {
    // With so much time between them, everything else is heard as before.
    const twice = voiceOver([
      [2, 3],
      [12, 13],
    ]);
    const before = talk();
    expect(goneFrom(before, talkedOver(before, CLIP, twice))).toEqual([
      ...["word12", "word13", "word22", "word23"],
    ]);
  });

  it("knows its times to a millisecond, with nothing of it missing", () => {
    const odd = voiceOver([[5.00049, 8.00051]]);
    expect(talkedOver(talk(), CLIP, odd).unwritten).toEqual([
      { start: 14.8, end: 18.201 },
    ]);
  });

  it("only waits for captions if there are others", () => {
    const nothing = talk({ cues: [], words: undefined });
    const after = talkedOver(nothing, CLIP, over);
    expect(after.unwritten).toBeUndefined();
    expect(after.words).toBeUndefined();
    // It may have replaced all of them.
    const only = talk({ cues: talk().cues.slice(15, 18) });
    expect(talkedOver(only, CLIP, over)).toMatchObject({
      cues: [],
      unwritten: undefined,
    });
  });

  it("joins those that nobody has written down before", () => {
    const before = talk({
      unwritten: [
        { start: 2, end: 3 },
        { start: 13, end: 15 },
        { start: 40, end: 41 },
      ],
    });
    const after = talkedOver(before, CLIP, over);
    expect(after.unwritten).toEqual([
      { start: 2, end: 3 },
      { start: 13, end: 18.2 },
      { start: 40, end: 41 },
    ]);
    // Words are known on both sides of it, as before.
    expect(
      wordedParts(after).map(({ start, hasWords }) => [start, hasWords]),
    ).toEqual([
      [0, true],
      [2, false],
      [3, true],
      [13, false],
      [18.2, true],
      [40, false],
      [41, true],
    ]);
    // And what was there before is still the same.
    expect(before.unwritten![1]).toEqual({ start: 13, end: 15 });
    // One that is longer stays as long as it is.
    const long = talk({ unwritten: [{ start: 12, end: 25 }] });
    expect(talkedOver(long, CLIP, over).unwritten).toEqual([
      { start: 12, end: 25 },
    ]);
  });

  it("is heard in a video in which nobody has said a word", () => {
    const part = (name: string, start: number) => ({
      ...{ name, start },
      speechless: true as const,
    });
    const parts = [part("a.mp4", 0), part("b.mp4", 20), part("c.mp4", 40)];
    // From 25 s to 28 s, which is in the second one.
    const after = talkedOver(talk({ parts }), CLIP, voiceOver([[15, 18]]));
    expect(after.parts).toEqual([
      parts[0],
      { name: "b.mp4", start: 20 },
      parts[2],
    ]);
  });

  it("does not make anything quieter twice", () => {
    const other = { ...CLIP, id: "other" };
    const before = talk({ volume: 50, clips: [CLIP, other] });
    const after = talkedOver(before, CLIP, over);
    expect(after.clips).toEqual([
      { ...CLIP, appearance: { volume: 100 } },
      other,
    ]);
    expect(after.volume).toBe(50);
    const own = { ...CLIP, appearance: { volume: 30, evenLoudness: true } };
    expect(talkedOver(talk({ clips: [own] }), own, over).clips).toEqual([
      { ...own, appearance: { volume: 100, evenLoudness: true } },
    ]);
    // Somebody who wants all of it louder still does.
    const loud = talk({ volume: 150 });
    expect(talkedOver(loud, CLIP, over).clips).toBe(loud.clips);
  });

  it("is in a file of its own", () => {
    const media = { type: "video/mp4", size: 5000 };
    const after = overdubbed(talk(), CLIP, over, media);
    expect(after).toMatchObject({
      fileName: "talk with voice-over.mp4",
      voiceOver: { bytes: 5000 },
      unwritten: [{ start: 14.8, end: 18.2 }],
    });
    expect(after.cues).toHaveLength(56);
    // The next one goes on top of it.
    const again = overdubbed(after, CLIP, over, { ...media, size: 6000 });
    expect(again).toMatchObject({
      fileName: "talk with voice-over.mp4",
      voiceOver: { bytes: 6000 },
    });
  });

  it("can be stored, and is the same after that", () => {
    const media = { type: "video/mp4", size: 5000 };
    const after = overdubbed(talk(), CLIP, over, media);
    const stored = JSON.parse(JSON.stringify(after));
    expect(projectSchema.parse(stored)).toEqual(stored);
    expect(stored).toMatchObject({
      voiceOver: { bytes: 5000 },
      unwritten: [{ start: 14.8, end: 18.2 }],
    });
    for (const wrong of [
      { voiceOver: true },
      { voiceOver: { bytes: 0 } },
      { unwritten: [{ start: 3, end: 3 }] },
      { unwritten: [{ start: -1, end: 3 }] },
    ])
      expect(projectSchema.safeParse({ ...stored, ...wrong }).success).toBe(
        false,
      );
  });

  it("can be in other clips as well", () => {
    const clips: Clip[] = [
      CLIP,
      { ...CLIP, id: "before", start: 5, end: 15 },
      { ...CLIP, id: "inside", start: 16, end: 17 },
      {
        ...CLIP,
        id: "cut",
        cuts: [{ kind: "manual", start: 14, end: 19 }],
      },
      { ...CLIP, id: "after", start: 18, end: 40 },
    ];
    expect(alsoIn({ clips }, CLIP, over).map(({ id }) => id)).toEqual([
      "inside",
    ]);
  });
});

describe("what else a voice changes", () => {
  const said = (
    speech: [number, number][],
    clips: Clip[] = [CLIP],
    changes: Partial<VoiceOver> = {},
  ) => besidesVoice(talk({ clips }), CLIP, voiceOver(speech, changes));
  const other = (id: string): Clip => ({ ...CLIP, id, title: `Clip ${id}` });

  it("is said before somebody adds it", () => {
    expect(said([[5, 8]])).toBe(
      "What was said there can hardly be heard anymore, so its 4 captions go.",
    );
    expect(said([[5.1, 5.2]])).toBe(
      "What was said there can hardly be heard anymore, so its caption goes.",
    );
    expect(said([[5, 8]], [CLIP, other("two")], { own: "keep" })).toBe(
      "“Clip two” shows some of these moments, too, so your voice is heard there as well.",
    );
    expect(said([[5, 8]], [CLIP, other("two"), other("three")])).toBe(
      "What was said there can hardly be heard anymore, so its 4 captions go. 2 other clips show some of these moments, too, so your voice is heard there as well.",
    );
  });
  it("is nothing to talk about if it is only a voice", () => {
    expect(said([[5, 8]], [CLIP], { own: "keep" })).toBe("");
  });
});

describe("listening to it before it is in the video", () => {
  const waveform = {
    peaks: [0.1, 0.5],
    duration: 60,
    quiet: [
      [0, 1],
      [14, 17],
      [16.5, 30],
    ] as [number, number][],
    loudness: [-20],
  };

  it("fills the pauses in which somebody talks now", () => {
    const over = voiceOver([[5, 8]]);
    const heard = heardOver(talk({ waveform }), CLIP, over);
    expect(heard.waveform).toEqual({
      ...waveform,
      quiet: [
        [0, 1],
        [14, 15],
        [18, 30],
      ],
    });
    expect(heard.cues).toHaveLength(56);
    // It is written into the video with a sound that nobody knows yet.
    expect(talkedOver(talk({ waveform }), CLIP, over).waveform).toBeUndefined();
    expect(heardOver(talk(), CLIP, over).waveform).toBeUndefined();
  });

  it("splits a long pause around it", () => {
    const quiet: [number, number][] = [[12, 28]];
    const over = voiceOver([[5, 8]]);
    expect(
      heardOver(talk({ waveform: { ...waveform, quiet } }), CLIP, over)
        .waveform!.quiet,
    ).toEqual([
      [12, 15],
      [18, 28],
    ]);
  });
});

describe("the voice for the video", () => {
  const over = voiceOver([[5, 8]]);
  /** How loud the voice is in the middle of what is said, as an amplitude. */
  const level = async (project: Project, wanted = over) => {
    const { voice } = await overdubOver(project, project.clips[0], wanted);
    return pitchAt(voice, 1000, 6, 7);
  };

  it("is as loud as what else is said there", async () => {
    // The take has 0.1 at −20 LUFS, and voices are at −14 LUFS usually.
    expect(await level(talk())).toBeCloseTo(0.1 * 10 ** (6 / 20), 3);
    const quiet = await level(talk(), { ...over, loudness: -18 });
    expect(quiet).toBeCloseTo(0.1 * 10 ** (2 / 20), 3);
  });

  it("follows its own volume, and not that of the clip", async () => {
    const usual = await level(talk());
    expect(await level(talk(), { ...over, volume: 50 })).toBeCloseTo(
      usual / 2,
      4,
    );
    expect(await level(talk({ volume: 40 }))).toBeCloseTo(usual, 4);
    // Everything gets louder later, and the voice with it.
    expect(await level(talk({ volume: 200 }))).toBeCloseTo(usual / 2, 4);
  });

  it("keeps what was bleeped in what is left of the video", async () => {
    const project = talk({ bleeps: [{ id: "a", start: 16.2, end: 16.6 }] });
    const { own } = await overdubOver(project, CLIP, { ...over, own: "keep" });
    const gain = (time: number) => own[Math.round(time / 0.02)];
    expect(gain(5.5)).toBe(1);
    expect(gain(6.4)).toBe(0);
    expect(gain(7.5)).toBe(1);
  });
});
