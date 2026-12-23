import { describe, expect, it } from "vitest";
import { createPeople, describeVoice } from "@/lib/voices";
import {
  ANNA,
  BEN,
  CEM,
  conversation,
  dice,
  type Person,
} from "./helpers/voices";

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

  it("knows people who have a number already", () => {
    const { recognize } = createPeople(
      new Map([
        [4, hear(ANNA, 12, 1)],
        [1, hear(BEN, 12, 2)],
      ]),
    );
    expect(recognize([hear(BEN, 9, 3), hear(CEM, 9, 4)])).toEqual([1, 0]);
    expect(recognize([hear(ANNA, 9, 5), hear(CEM, 9, 6)])).toEqual([4, 0]);
  });

  it("gives nobody the number of somebody who has hardly said anything", () => {
    const { recognize } = createPeople(
      new Map([
        [0, hear(ANNA, 0.4, 1)],
        [2, hear(BEN, 12, 2)],
      ]),
    );
    const next = [hear(CEM, 9, 3), hear(ANNA, 9, 4), hear(BEN, 9, 5)];
    expect(recognize(next)).toEqual([1, 3, 2]);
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

  it("does not take somebody for a mixture of all who only said a word", () => {
    const { recognize } = createPeople();
    recognize([hear(ANNA, 12, 1), hear(BEN, 6, 2)]);
    for (let piece = 0; piece < 12; piece++)
      expect(
        recognize([hear(ANNA, 6, 10 + piece), hear(CEM, 1.2, 30 + piece)]),
      ).toEqual([0, 1]);
    expect(recognize([hear(CEM, 10, 50), hear(BEN, 10, 51)])).toEqual([2, 1]);
  });

  it("learns who somebody is once they say more than a few syllables", () => {
    const { recognize } = createPeople();
    expect(recognize([hear(ANNA, 12, 1), hear(BEN, 0.5, 2)])).toEqual([0, 1]);
    expect(recognize([hear(BEN, 12, 3), hear(ANNA, 12, 4)])).toEqual([1, 0]);
    expect(recognize([hear(BEN, 12, 5)])).toEqual([1]);
    // As long as nobody knows what the first one sounds like, it can be anybody.
    const others = createPeople();
    expect(others.recognize([hear(BEN, 0.5, 6)])).toEqual([0]);
    expect(others.recognize([hear(BEN, 12, 7)])).toEqual([0]);
    expect(others.recognize([hear(ANNA, 12, 8)])).toEqual([1]);
  });

  it("listens to voices, and not to the room between their words", () => {
    const { recognize } = createPeople();
    const people = [ANNA, BEN, CEM];
    recognize(people.map((who, index) => hear(who, 9, index)));
    // Then a quarter of the time nobody says anything, and a fan is heard.
    const heard = people.map((who) => {
      const talk = conversation(16, [{ who, start: 0, end: 12 }]);
      const random = dice(9);
      let hum = 0;
      for (let at = 12 * 16_000; at < talk.length; at++) {
        hum = 0.95 * hum + 0.002 * (random() - 0.5);
        talk[at] = hum;
      }
      return describeVoice(talk, [{ start: 0, end: 16 }]);
    });
    expect(heard.flatMap((voice) => recognize([voice]))).toEqual([0, 1, 2]);
  });

  it("goes on where there is nothing to hear", () => {
    const { recognize } = createPeople();
    const silence = describeVoice(new Float32Array(16_000), [
      { start: 0, end: 1 },
    ]);
    const nothing = describeVoice(new Float32Array(100), []);
    expect(nothing.looks).toBe(0);
    expect(recognize([silence, nothing])).toEqual([0, 1]);
    // One of those who are there already is more likely than one more person.
    expect(recognize([nothing])[0]).toBeLessThan(2);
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
