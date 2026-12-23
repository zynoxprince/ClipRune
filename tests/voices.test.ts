import { describe, expect, it } from "vitest";
import { createPeople, describeVoice } from "@/lib/voices";
import { ANNA, BEN, CEM, conversation, type Person } from "./helpers/voices";

/** One of them, for some seconds, always with other words. */
const hear = (who: Person, seconds: number, seed: number) =>
  describeVoice(
    conversation(seconds, [{ who, start: 0, end: seconds }], seed),
    [{ start: 0, end: seconds }],
  );

describe("voices in one recording", () => {
  it("knows the same people again, whatever order they come in", () => {
    const { recognize } = createPeople();
    expect(recognize([hear(ANNA, 12, 1), hear(BEN, 5, 2)])).toEqual([0, 1]);
    expect(recognize([hear(BEN, 9, 3), hear(ANNA, 4, 4)])).toEqual([1, 0]);
    expect(recognize([hear(BEN, 20, 5)])).toEqual([1]);
    expect(recognize([hear(ANNA, 6, 6), hear(BEN, 6, 7)])).toEqual([0, 1]);
  });

  it("notices somebody new, and numbers people as they appear", () => {
    const { recognize } = createPeople();
    expect(recognize([hear(BEN, 10, 1)])).toEqual([0]);
    expect(recognize([hear(ANNA, 10, 2)])).toEqual([1]);
    expect(recognize([hear(CEM, 8, 3), hear(ANNA, 8, 4)])).toEqual([2, 1]);
    expect(recognize([hear(CEM, 8, 5), hear(BEN, 8, 6)])).toEqual([2, 0]);
  });

  it("never takes two voices of one piece for the same person", () => {
    const { recognize } = createPeople();
    expect(recognize([hear(ANNA, 8, 1), hear(ANNA, 8, 2)])).toEqual([0, 1]);
    const again = recognize([hear(ANNA, 8, 3), hear(ANNA, 8, 4)]);
    expect([...again].sort()).toEqual([0, 1]);
  });

  it("does not make somebody new of a few syllables, nor learn from them", () => {
    const { recognize } = createPeople();
    recognize([hear(ANNA, 12, 1), hear(BEN, 12, 2)]);
    // Far too short to tell, but Anna is talking already.
    expect(recognize([hear(ANNA, 10, 3), hear(CEM, 0.4, 4)])).toEqual([0, 1]);
    expect(recognize([hear(CEM, 10, 5), hear(BEN, 10, 6)])).toEqual([2, 1]);
  });

  it("learns who somebody is once they say more than a few syllables", () => {
    const { recognize } = createPeople();
    expect(recognize([hear(ANNA, 12, 1), hear(BEN, 0.5, 2)])).toEqual([0, 1]);
    expect(recognize([hear(BEN, 12, 3), hear(ANNA, 12, 4)])).toEqual([1, 0]);
    expect(recognize([hear(BEN, 12, 5)])).toEqual([1]);
  });

  it("goes on where there is nothing to hear", () => {
    const { recognize } = createPeople();
    const silence = describeVoice(new Float32Array(16_000), [
      { start: 0, end: 1 },
    ]);
    const nothing = describeVoice(new Float32Array(100), []);
    expect(nothing.looks).toBe(0);
    expect(recognize([silence, nothing])).toEqual([0, 1]);
    expect(recognize([nothing])).toHaveLength(1);
    expect(recognize([])).toEqual([]);
  });

  it("listens to no more than it needs", () => {
    const sound = conversation(90, [{ who: BEN, start: 0, end: 90 }]);
    const all = describeVoice(sound, [{ start: 0, end: 90 }]);
    // Half a minute, without its quieter part.
    expect(all.looks).toBeGreaterThan(1_000);
    expect(all.looks).toBeLessThanOrEqual(1_060);
    const { recognize } = createPeople();
    recognize([all, hear(ANNA, 9, 2)]);
    expect(recognize([hear(BEN, 9, 3)])).toEqual([0]);
  });
});
