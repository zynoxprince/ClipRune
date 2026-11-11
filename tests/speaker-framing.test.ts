import { describe, expect, it } from "vitest";
import {
  assignSpeakers,
  buildTracks,
  distinctSpeakers,
  planSpeakerFraming,
  speakerSegmentsFromWords,
  type SpeakerSegment,
} from "@/lib/speaker-framing";
import {
  buildFaceFramingResult,
  faceBoxFocus,
  faceSampleTimes,
  type FaceBox,
  type FaceSample,
} from "@/lib/face-framing";
import type { FaceFramingInput } from "@/lib/face-framing-protocol";

const W = 1920;
const H = 1080;
const box = (cx: number, motion?: number): FaceBox => ({
  x: cx - 90,
  y: 300,
  width: 180,
  height: 220,
  confidence: 0.95,
  ...(motion === undefined ? {} : { motion }),
});
const LEFT = 480;
const RIGHT = 1440;

/** Two seated people; the one whose voice is heard moves their mouth. */
function conversation(
  start: number,
  end: number,
  segments: SpeakerSegment[],
  options: { motion?: boolean; mapping?: [number, number] } = {},
): FaceSample[] {
  const [leftVoice, rightVoice] = options.mapping ?? [0, 1];
  return faceSampleTimes(start, end).map((time, index) => {
    const talking = segments.find((s) => time >= s.start && time <= s.end);
    const moving = (voice: number) => talking?.speaker === voice;
    const motion = (voice: number) =>
      options.motion === false
        ? undefined
        : index === 0
          ? undefined
          : moving(voice)
            ? 0.09 + 0.01 * ((index * 7) % 3)
            : 0.008;
    return {
      time,
      faces: [box(LEFT, motion(leftVoice)), box(RIGHT, motion(rightVoice))],
    };
  });
}
const segments: SpeakerSegment[] = [
  { speaker: 0, start: 0, end: 6 },
  { speaker: 1, start: 7, end: 13 },
  { speaker: 0, start: 14, end: 19 },
  { speaker: 1, start: 20, end: 26 },
];
const input = (speakers?: SpeakerSegment[]): FaceFramingInput => ({
  sourceBlob: new Blob([new Uint8Array(8)]),
  start: 0,
  end: 27,
  sourceDuration: 60,
  sourceWidth: W,
  sourceHeight: H,
  aspect: "9:16",
  currentFocus: { x: 50, y: 50 },
  ...(speakers ? { speakers } : {}),
});

describe("speaker turns", () => {
  it("groups diarized words into turns inside the clip", () => {
    const words = [
      { text: "a", start: 0, end: 0.4, speaker: 0 },
      { text: "b", start: 0.5, end: 0.9, speaker: 0 },
      { text: "c", start: 3, end: 3.4, speaker: 0 },
      { text: "d", start: 3.5, end: 4, speaker: 1 },
      { text: "e", start: 99, end: 100, speaker: 1 },
      { text: "f", start: 5, end: 5.4 },
    ];
    expect(speakerSegmentsFromWords(words, 0.2, 10)).toEqual([
      { speaker: 0, start: 0.2, end: 0.9 },
      { speaker: 0, start: 3, end: 3.4 },
      { speaker: 1, start: 3.5, end: 4 },
    ]);
    expect(distinctSpeakers(speakerSegmentsFromWords(words, 0, 10))).toBe(2);
    expect(speakerSegmentsFromWords(undefined, 0, 1)).toEqual([]);
  });
});

describe("tracks and voice-to-face matching", () => {
  it("keeps two seated people as two tracks across samples", () => {
    const samples = conversation(0, 27, segments);
    const tracks = buildTracks(
      samples.map((s) => s.faces),
      W,
    );
    expect(tracks).toHaveLength(2);
    expect(tracks.every((t) => t.obs.size === samples.length)).toBe(true);
  });

  it("matches each voice to the face whose mouth moves with it", () => {
    for (const mapping of [
      [0, 1],
      [1, 0],
    ] as Array<[number, number]>) {
      const samples = conversation(0, 27, segments, { mapping });
      const tracks = buildTracks(
        samples.map((s) => s.faces),
        W,
      );
      const found = assignSpeakers(
        tracks,
        samples.map((s) => s.time),
        segments,
      );
      expect(found).toHaveLength(2);
      const leftTrack = tracks.find((t) => t.obs.get(0)!.box.x < W / 2)!.id;
      const rightTrack = tracks.find((t) => t.obs.get(0)!.box.x > W / 2)!.id;
      expect(found.find((a) => a.speaker === mapping[0])!.track).toBe(
        leftTrack,
      );
      expect(found.find((a) => a.speaker === mapping[1])!.track).toBe(
        rightTrack,
      );
      expect(found.every((a) => a.confident)).toBe(true);
    }
  });

  it("assigns nothing when there is no motion evidence", () => {
    const samples = conversation(0, 27, segments, { motion: false });
    const tracks = buildTracks(
      samples.map((s) => s.faces),
      W,
    );
    expect(
      assignSpeakers(
        tracks,
        samples.map((s) => s.time),
        segments,
      ),
    ).toEqual([]);
  });
});

describe("speaker-following crop", () => {
  const plan = (samples: FaceSample[], turns = segments) =>
    planSpeakerFraming({
      samples,
      validBoxes: (s) => s.faces,
      segments: turns,
      start: 0,
      end: 27,
      sourceWidth: W,
      focusOf: (b) => faceBoxFocus(b, input()),
      initialFocus: { x: 50, y: 50 },
    });

  it("cuts to the speaker at each turn and holds between", () => {
    const result = plan(conversation(0, 27, segments))!;
    expect(result.speakers).toBe(2);
    expect(result.turns).toBe(4);
    const left = faceBoxFocus(box(LEFT), input()).x;
    const right = faceBoxFocus(box(RIGHT), input()).x;
    expect(left).toBeLessThan(right);
    const at = (time: number) => {
      const later = result.points.findIndex((p) => p.time > time);
      return result.points[(later < 0 ? result.points.length : later) - 1];
    };
    expect(at(3).x).toBeCloseTo(left, 0);
    expect(at(10).x).toBeCloseTo(right, 0);
    expect(at(16).x).toBeCloseTo(left, 0);
    expect(at(23).x).toBeCloseTo(right, 0);
    // Hold on the last speaker through the silence before the next turn.
    expect(at(6.8).x).toBeCloseTo(left, 0);
    // Cuts land just before the new voice starts.
    const cut = result.points.find((p) => Math.abs(p.x - right) < 0.5)!;
    expect(cut.time).toBeGreaterThan(6.7);
    expect(cut.time).toBeLessThan(7.0);
    // Strictly increasing, inside the clip, ends at the clip end.
    expect(result.points[0].time).toBe(0);
    expect(result.points.at(-1)!.time).toBe(27);
    for (let i = 1; i < result.points.length; i++)
      expect(result.points[i].time).toBeGreaterThan(result.points[i - 1].time);
  });

  it("works when the voices sit the other way round", () => {
    const result = plan(conversation(0, 27, segments, { mapping: [1, 0] }))!;
    const right = faceBoxFocus(box(RIGHT), input()).x;
    expect(result.points.find((p) => p.time >= 1)!.x).toBeCloseTo(right, 0);
  });

  it("ignores a one-word interjection instead of ping-ponging", () => {
    const blip: SpeakerSegment[] = [
      { speaker: 0, start: 0, end: 9 },
      { speaker: 1, start: 9.4, end: 9.9 },
      { speaker: 0, start: 10.2, end: 20 },
      { speaker: 1, start: 21, end: 26 },
    ];
    const result = plan(conversation(0, 27, blip), blip)!;
    const right = faceBoxFocus(box(RIGHT), input()).x;
    expect(
      result.points
        .filter((p) => p.time > 9 && p.time < 11)
        .every((p) => Math.abs(p.x - right) > 5),
    ).toBe(true);
  });

  it("does not apply with one voice or without motion", () => {
    expect(plan(conversation(0, 27, segments), [segments[0]])).toBeNull();
    expect(plan(conversation(0, 27, segments, { motion: false }))).toBeNull();
  });

  it("feeds the standard result with a speaker summary", () => {
    const samples = conversation(0, 27, segments);
    const result = buildFaceFramingResult(samples, input(segments));
    expect(result.status).toBe("proposal");
    expect(result.warnings.join(" ")).toMatch(/Following 2 speakers/);
    expect(result.points[0].time).toBe(0);
    expect(result.points.at(-1)!.time).toBe(27);
    const xs = new Set(result.points.map((p) => Math.round(p.x)));
    expect(xs.size).toBeGreaterThanOrEqual(2);
    // Without voices it behaves as before: one continuous face follow.
    const plain = buildFaceFramingResult(samples, input());
    expect(plain.warnings.join(" ")).toMatch(/Multiple faces/);
  });
});
