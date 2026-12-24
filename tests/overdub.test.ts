import { describe, expect, it } from "vitest";
import type { AudioReader } from "../src/lib/audio-reader";
import { keptRanges, outputDuration, type ClipRange } from "../src/lib/cuts";
import { amplitude } from "../src/lib/loudness";
import { MIX_RATE } from "../src/lib/mix-audio";
import {
  besideVolume,
  inSourceOf,
  meanwhile,
  overdubFor,
  ownGains,
  readerOfSilence,
  talkOver,
  type VoiceOver,
} from "../src/lib/overdub";
import { gainAt } from "../src/lib/sound-mix";
import { spliceAudio } from "../src/lib/splice";
import { stretchAudio } from "../src/lib/stretch";
import { pitchAt, takeOf } from "./helpers/takes";

/** A video of 440 Hz that is as loud all the time. */
function video(
  seconds: number,
  { level = 0.1, channels = 1, pitch = 440, piece = 1000 } = {},
): AudioReader & { samples: Float32Array } {
  const samples = Float32Array.from(
    { length: seconds * MIX_RATE },
    (_, index) => level * Math.sin((2 * Math.PI * pitch * index) / MIX_RATE),
  );
  return {
    samples,
    metadata: { sampleRate: MIX_RATE, numberOfChannels: channels },
    async decode(consume, options) {
      // Files come in pieces of odd sizes.
      for (let at = 0; at < samples.length;) {
        const plane = samples.slice(at, at + piece + (at % 777));
        await consume({
          startFrame: at,
          sampleRate: MIX_RATE,
          numberOfChannels: channels,
          numberOfFrames: plane.length,
          planes: Array.from({ length: channels }, () => plane.slice()),
        });
        at += plane.length;
        options?.onProgress?.({
          ...{ sourceFrame: at, decodedSamples: at },
          sampleRate: MIX_RATE,
        });
      }
    },
  };
}
async function render(reader: AudioReader): Promise<Float32Array[]> {
  const planes = Array.from(
    { length: reader.metadata.numberOfChannels },
    () => [] as number[],
  );
  let next = 0;
  await reader.decode((chunk) => {
    // Nothing is missing, and nothing comes twice.
    expect(chunk.startFrame).toBe(next);
    expect(chunk.numberOfFrames).toBeGreaterThan(0);
    next += chunk.numberOfFrames;
    chunk.planes.forEach((plane, side) => {
      expect(plane).toHaveLength(chunk.numberOfFrames);
      for (const value of plane) planes[side].push(value);
    });
  });
  return planes.map((plane) => Float32Array.from(plane));
}
/** So that it can be read again. */
const held = (samples: Float32Array): AudioReader => ({
  metadata: { sampleRate: MIX_RATE, numberOfChannels: 1 },
  async decode(consume, { endTime = Infinity } = {}) {
    const end = Math.min(samples.length, endTime * MIX_RATE + 4096);
    for (let at = 0; at < end; at += 4096) {
      const plane = samples.slice(at, Math.min(end, at + 4096));
      await consume({
        startFrame: at,
        sampleRate: MIX_RATE,
        numberOfChannels: 1,
        numberOfFrames: plane.length,
        planes: [plane],
      });
    }
  },
});
const frame = (seconds: number) => Math.round(seconds * MIX_RATE);
const voiceOver = (changes: Partial<VoiceOver> = {}): VoiceOver => ({
  takes: [],
  volume: 100,
  own: "quieter",
  left: 20,
  loudness: -20,
  ...changes,
});

describe("the video's own sound", () => {
  it("makes room while somebody talks", () => {
    const gains = ownGains(
      { own: "quieter", left: 20 },
      [
        [4, 5],
        [6, 7],
        [12, 13],
      ],
      20,
    );
    const at = (time: number) => gainAt(gains, time);
    expect(at(3.6)).toBe(1);
    expect(at(4)).toBeCloseTo(0.2);
    // It only comes back where there is time for it.
    expect(at(5.5)).toBeCloseTo(0.2);
    expect(at(7.3)).toBeCloseTo(0.2);
    expect(at(8.3)).toBeCloseTo(1);
    expect(at(12.5)).toBeCloseTo(0.2);
    expect(at(20)).toBe(1);
    expect(gains).toHaveLength(1001);
  });
  it("stays as it is, or goes completely", () => {
    const talk = [[4, 5]] as const;
    expect(
      new Set(ownGains({ own: "keep", left: 20 }, talk, 10)),
    ).toStrictEqual(new Set([1]));
    expect(new Set(ownGains({ own: "off", left: 20 }, talk, 10))).toStrictEqual(
      new Set([0]),
    );
  });
});

describe("the volume of a clip", () => {
  it("does not change how loud a voice over it is", () => {
    // Quieter becomes a part of the video, louder comes on top of it later.
    expect(besideVolume({})).toEqual({ own: 1, voice: 1 });
    expect(besideVolume({ volume: 40 })).toEqual({ own: 0.4, voice: 1 });
    expect(besideVolume({ volume: 0 })).toEqual({ own: 0, voice: 1 });
    expect(besideVolume({ volume: 160 })).toEqual({ own: 1, voice: 0.625 });
  });
});

describe("moments of a clip in its video", () => {
  const clip: ClipRange = {
    start: 10,
    end: 20,
    cuts: [{ kind: "manual", start: 12, end: 15 }],
  };
  it("are found on both sides of a cut", () => {
    expect(inSourceOf(clip, [[1, 3]])).toEqual([
      [11, 12],
      [15, 16],
    ]);
    expect(
      inSourceOf(clip, [
        [0, 1],
        [6, 9],
      ]),
    ).toEqual([
      [10, 11],
      [19, 20],
    ]);
    expect(inSourceOf(clip, [])).toEqual([]);
  });
  it("take longer in a clip that plays faster", () => {
    expect(inSourceOf({ ...clip, speed: 2 }, [[0.5, 1.5]])).toEqual([
      [11, 12],
      [15, 16],
    ]);
  });
});

describe("talking over a video", () => {
  it("puts the voice where it was said, and leaves the rest alone", async () => {
    const source = video(20);
    const clip = { start: 5, end: 15 };
    const takes = [takeOf([[0.5, 2]], { begins: 3 })];
    const overdub = await overdubFor(clip, voiceOver({ takes }));
    const [sound] = await render(talkOver(source, overdub));
    expect(sound).toHaveLength(source.samples.length);
    // Said 3.5 seconds after the clip began, so at 8.5 seconds of the video.
    expect(pitchAt(sound, 1000, 8.6, 9.9)).toBeCloseTo(0.1, 3);
    expect(pitchAt(sound, 1000, 7, 8.4)).toBeLessThan(2e-4);
    expect(pitchAt(sound, 1000, 10.1, 11)).toBeLessThan(2e-4);
    expect(pitchAt(sound, 440, 8.6, 9.9)).toBeCloseTo(0.02, 3);
    // Everything outside of it is what it was, to the last bit.
    for (const [from, to] of [
      [0, 8.13],
      [11.22, 20],
    ])
      expect(
        sound
          .subarray(frame(from), frame(to))
          .every((value, at) => value === source.samples[frame(from) + at]),
      ).toBe(true);
  });
  it("fills both sides of a stereo sound", async () => {
    const overdub = await overdubFor(
      { start: 0, end: 5 },
      voiceOver({ takes: [takeOf([[1, 2]])], own: "off" }),
    );
    const [left, right] = await render(
      talkOver(video(5, { channels: 2 }), overdub),
    );
    expect(pitchAt(left, 1000, 1.1, 1.9)).toBeCloseTo(0.1, 3);
    expect(right).toEqual(left);
    // It is the same however small the pieces are that a file is read in.
    const [again] = await render(
      talkOver(video(5, { channels: 2, piece: 50 }), overdub),
    );
    expect(again).toEqual(left);
    // Nothing else is heard in the clip then.
    expect(pitchAt(left, 440, 2.5, 4.9)).toBeLessThan(1e-5);
  });
  it("is one voice in a clip with cuts, before and after they are made", async () => {
    const clip: ClipRange = {
      start: 2,
      end: 12,
      cuts: [
        { kind: "manual", start: 4.0001, end: 4.31 },
        { kind: "filler", start: 5, end: 7.5 },
      ],
    };
    const source = video(15, { level: 0 });
    const take = takeOf([[0, 7]], { loudness: -20 });
    const overdub = await overdubFor(clip, voiceOver({ takes: [take] }));
    const [sound] = await render(talkOver(source, overdub));
    const [heard] = await render(spliceAudio(held(sound), keptRanges(clip)));
    // Not even a joint changes how loud it is.
    let furthest = 0;
    for (let at = frame(0.05); at < frame(6.95); at++)
      furthest = Math.max(furthest, Math.abs(heard[at] - take.samples[at]));
    expect(furthest).toBeLessThan(0.0135);
    let squares = 0;
    for (let at = frame(0.05); at < frame(6.95); at++)
      squares += (heard[at] - take.samples[at]) ** 2;
    expect(Math.sqrt(squares / frame(6.9))).toBeLessThan(0.0005);
    // What is cut out has nothing of it, except right next to it.
    expect(pitchAt(sound, 1000, 5.02, 7.48)).toBeLessThan(1e-5);
    expect(pitchAt(sound, 1000, 4.02, 4.29)).toBeLessThan(1e-5);
  });
  it("keeps the sound of what is cut out", async () => {
    const clip: ClipRange = {
      start: 0,
      end: 10,
      cuts: [{ kind: "pause", start: 4, end: 6 }],
    };
    const source = video(10);
    const overdub = await overdubFor(
      clip,
      voiceOver({ takes: [takeOf([[1, 7]])] }),
    );
    const [sound] = await render(talkOver(source, overdub));
    expect(pitchAt(sound, 440, 4.1, 5.9)).toBeCloseTo(0.1, 3);
    expect(pitchAt(sound, 440, 3, 3.99)).toBeCloseTo(0.02, 3);
    expect(pitchAt(sound, 440, 6.01, 7)).toBeCloseTo(0.02, 3);
  });
  it("never clicks, neither in the clip nor in what it leaves out", async () => {
    /** A room that hums so low that every other step could be heard. */
    const constant = (seconds: number, level: number) =>
      new Float32Array(seconds * MIX_RATE).fill(level);
    const steepest = (sound: Float32Array) =>
      sound.reduce(
        (most, value, at) =>
          at ? Math.max(most, Math.abs(value - sound[at - 1])) : 0,
        0,
      );
    const clip: ClipRange = {
      start: 2,
      end: 9,
      cuts: [
        { kind: "manual", start: 4, end: 5 },
        // The shortest one that there is
        { kind: "filler", start: 7, end: 7.08 },
      ],
    };
    const take = takeOf([[0.5, 5.5]], { loudness: -20 });
    take.samples.fill(0.05);
    const wanted = voiceOver({ takes: [take], left: 0 });
    const overdub = await overdubFor(clip, wanted);
    const voice = constant(12, 0);
    const [said] = await render(talkOver(held(voice), overdub));
    expect(steepest(said)).toBeLessThan(0.0005);
    // It is as loud on both sides of a cut, and never twice as loud in it.
    expect(said.every((value) => value < 0.0501)).toBe(true);
    const [heard] = await render(spliceAudio(held(said), keptRanges(clip)));
    for (let at = frame(1); at < frame(5); at += 7)
      expect(Math.abs(heard[at] - 0.05)).toBeLessThan(0.0005);
    // The video goes, and comes back in the same way.
    const silent = { ...overdub, voice: new Float32Array(0) };
    const [left] = await render(talkOver(held(constant(12, 0.1)), silent));
    expect(steepest(left)).toBeLessThan(0.0001);
    expect(Math.min(...left.subarray(frame(3), frame(4)))).toBe(0);
    expect(left[frame(4.5)]).toBeCloseTo(0.1, 6);
    // A clip can begin just before something that was cut out of it.
    const short: ClipRange = {
      start: 2,
      end: 5,
      cuts: [{ kind: "manual", start: 2.004, end: 3 }],
    };
    const everywhere = {
      ...{ kept: keptRanges(short), speed: 1 },
      voice: constant(2.004, 0.05),
      own: new Float32Array(200).fill(1),
    };
    const [talk] = await render(talkOver(held(voice), everywhere));
    const [whole] = await render(spliceAudio(held(talk), everywhere.kept));
    expect(whole).toHaveLength(frame(2.004));
    for (const value of whole)
      expect(Math.abs(value - 0.05)).toBeLessThan(0.0005);
  });
  it("has nothing left of the video where two parts of a clip meet", async () => {
    const clip: ClipRange = {
      start: 1,
      end: 9,
      cuts: [{ kind: "manual", start: 4, end: 6 }],
    };
    const overdub = await overdubFor(
      clip,
      voiceOver({ takes: [takeOf([[0.5, 1]])], own: "off" }),
    );
    const [sound] = await render(talkOver(video(10), overdub));
    const [heard] = await render(spliceAudio(held(sound), keptRanges(clip)));
    const joint = heard.subarray(frame(2.5), frame(3.5));
    expect(Math.max(...joint.map(Math.abs))).toBe(0);
  });
  it("makes room at the right time in a clip that plays faster", async () => {
    const clip: ClipRange = {
      start: 2,
      end: 14,
      speed: 2,
      cuts: [{ kind: "manual", start: 5, end: 6 }],
    };
    // Said from 3 to 4 of 5.5 seconds, which are 9 to 11 in the video.
    const overdub = await overdubFor(
      clip,
      voiceOver({ takes: [takeOf([[3, 4]])] }),
    );
    const [sound] = await render(talkOver(video(16), overdub));
    expect(pitchAt(sound, 440, 9.1, 10.9)).toBeCloseTo(0.02, 3);
    expect(pitchAt(sound, 440, 6.5, 7.5)).toBeCloseTo(0.1, 3);
    expect(pitchAt(sound, 440, 13.5, 14)).toBeCloseTo(0.1, 3);
  });
  it("sounds natural in a clip that plays at another speed", async () => {
    for (const speed of [0.75, 1.5]) {
      const clip: ClipRange = {
        start: 1,
        end: 13,
        speed,
        cuts: [{ kind: "manual", start: 4, end: 6 }],
      };
      const take = takeOf([[1, 5]], { loudness: -20 });
      const overdub = await overdubFor(clip, voiceOver({ takes: [take] }));
      const source = video(15, { level: 0 });
      const [sound] = await render(talkOver(source, overdub));
      const [heard] = await render(
        stretchAudio(spliceAudio(held(sound), keptRanges(clip)), speed),
      );
      expect(heard.length / MIX_RATE).toBeCloseTo(outputDuration(clip), 2);
      const power = (from: number, to: number) => {
        const part = heard.subarray(frame(from), frame(to));
        return Math.sqrt(
          part.reduce((sum, value) => sum + value ** 2, 0) / part.length,
        );
      };
      // As high as before, and at its time.
      expect(power(1.1, 4.9)).toBeCloseTo(0.0707, 2);
      expect(pitchAt(heard, 1000, 2, 2.05)).toBeGreaterThan(0.06);
      expect(power(0, 0.9)).toBeLessThan(0.002);
      expect(power(5.1, 6)).toBeLessThan(0.002);
    }
  });
  it("never gets too loud for a file, without changing anything else", async () => {
    const source = video(30, { level: 0.95 });
    const overdub = await overdubFor(
      { start: 10, end: 20 },
      voiceOver({ takes: [takeOf([[4, 6]], { level: 0.9 })], own: "keep" }),
    );
    const [sound] = await render(talkOver(source, overdub));
    const peak = (from: number, to: number) =>
      sound
        .subarray(frame(from), frame(to))
        .reduce((most, value) => Math.max(most, Math.abs(value)), 0);
    expect(peak(14, 16)).toBeLessThanOrEqual(amplitude(-1.5) + 1e-3);
    expect(peak(0, 9)).toBeCloseTo(0.95, 3);
    expect(peak(21, 30)).toBeCloseTo(0.95, 3);
  });
  it("is as loud as asked for, whatever a microphone made of it", async () => {
    const source = video(10, { level: 0 });
    const level = async (volume: number, loudness: number) => {
      const takes = [takeOf([[1, 3]], { level: 0.05, loudness: -26 })];
      const overdub = await overdubFor(
        { start: 0, end: 10 },
        voiceOver({ takes, volume, loudness }),
      );
      const [sound] = await render(talkOver(source, overdub));
      return pitchAt(sound, 1000, 1.1, 2.9);
    };
    expect(await level(100, -20)).toBeCloseTo(0.05 * amplitude(6), 3);
    expect(await level(50, -20)).toBeCloseTo(0.025 * amplitude(6), 3);
    expect(await level(100, -26)).toBeCloseTo(0.05, 3);
  });
  it("leaves the video as loud as its clip has it", async () => {
    const source = video(10);
    const overdub = await overdubFor(
      { start: 2, end: 8 },
      voiceOver({ takes: [takeOf([[2, 4]])], left: 50 }),
      { levels: { own: 0.4, voice: 0.5 } },
    );
    const [sound] = await render(talkOver(source, overdub));
    expect(pitchAt(sound, 440, 2.5, 3)).toBeCloseTo(0.04, 3);
    expect(pitchAt(sound, 440, 4.5, 5.5)).toBeCloseTo(0.02, 3);
    expect(pitchAt(sound, 1000, 4.5, 5.5)).toBeCloseTo(0.05, 3);
    // Other clips show the rest, and have a volume of their own.
    expect(sound.slice(0, frame(1.9))).toEqual(
      source.samples.slice(0, frame(1.9)),
    );
  });
  it("can be the only sound of a silent video", async () => {
    const overdub = await overdubFor(
      { start: 1, end: 4 },
      voiceOver({ takes: [takeOf([[1, 2]])] }),
    );
    const [sound] = await render(talkOver(readerOfSilence(5.01), overdub));
    expect(sound).toHaveLength(frame(5.01));
    expect(pitchAt(sound, 1000, 2.1, 2.9)).toBeCloseTo(0.1, 3);
    for (const [from, to] of [
      [0, 1.99],
      [3.01, 5],
    ])
      expect(Math.max(...sound.slice(frame(from), frame(to)))).toBe(0);
  });
  it("does not bring back what nobody should hear", async () => {
    const source = video(20);
    const overdub = await overdubFor(
      { start: 5, end: 20 },
      voiceOver({ takes: [takeOf([[2, 4]])], own: "quieter", left: 50 }),
      {
        hidden: [
          [3, 3.4],
          [10, 10.5],
        ],
      },
    );
    const [sound] = await render(talkOver(source, overdub));
    expect(pitchAt(sound, 440, 8, 8.4)).toBeLessThan(1e-4);
    expect(pitchAt(sound, 440, 7.5, 7.9)).toBeCloseTo(0.05, 3);
    // Where nobody talks over it, its clip still hides it.
    expect(pitchAt(sound, 440, 15, 15.5)).toBeCloseTo(0.1, 3);
    expect(
      meanwhile(
        [
          [3, 3.4],
          [10, 10.5],
        ],
        [[2, 4]],
      ),
    ).toEqual([[3, 3.4]]);
    // The video does not come back in a short break of whoever talks.
    expect(
      meanwhile(
        [
          [5, 5.3],
          [9, 9.5],
        ],
        [
          [2, 4.5],
          [6, 7],
        ],
      ),
    ).toEqual([[5, 5.3]]);
  });
  it("says how far it is, and can be read more than once", async () => {
    const overdub = await overdubFor(
      { start: 0, end: 2 },
      voiceOver({ takes: [takeOf([[0.5, 1]])] }),
    );
    const reader = talkOver(video(3), overdub);
    const [first] = await render(reader);
    const [second] = await render(reader);
    expect(second).toEqual(first);
    const seen: number[] = [];
    await reader.decode(() => {}, {
      onProgress: ({ sourceFrame }) => seen.push(sourceFrame),
    });
    expect(seen.at(-1)).toBe(3 * MIX_RATE);
  });
});
