import { describe, expect, it } from "vitest";
import { followFaces, median } from "../src/lib/face-tracks";
import { looksAt } from "./helpers/people";

describe("telling people in a shot apart", () => {
  it("knows who is who by where they are, in whatever order they are found", () => {
    const looks = looksAt(0, 4, (time) => {
      const both = [{ x: 300 }, { x: 900 + time * 20 }];
      return Math.round(time * 5) % 2 ? both.reverse() : both;
    });
    const people = followFaces(looks);
    expect(people).toHaveLength(2);
    const places = people.map(({ seen }) =>
      [...seen.values()].map(({ x, width }) => x + width / 2),
    );
    expect(places[0].every((x) => x === 300)).toBe(true);
    expect(places[1].every((x) => x >= 900 && x <= 980)).toBe(true);
    expect(people.map(({ width }) => width)).toEqual([120, 120]);
  });

  it("recognizes somebody who looked away for a moment", () => {
    const looks = looksAt(0, 4, (time) =>
      time > 1 && time < 2 ? [] : [{ x: 300 }],
    );
    const [person, ...others] = followFaces(looks);
    expect(others).toEqual([]);
    expect(person.seen.size).toBe(looks.length - 4);
  });

  it("does not take a lamp for a person that is there for two looks", () => {
    const looks = looksAt(0, 4, (time) =>
      time >= 2 && time < 2.3 ? [{ x: 300 }, { x: 1_500 }] : [{ x: 300 }],
    );
    expect(followFaces(looks)).toHaveLength(1);
  });

  it("only believes in people of whom both models see a face", () => {
    // The second one is asked once a second. It answers null where it sees none.
    const alone = (answer: (second: number) => number | null) =>
      followFaces(
        looksAt(0, 9, () => [{ x: 300 }]).map(({ time, faces }, look) => ({
          time,
          faces: faces.map((face) => ({
            ...face,
            mouth: look % 5 ? undefined : answer(look / 5),
          })),
        })),
      );
    expect(alone(() => 0.02)).toHaveLength(1);
    // A print on a shirt, about which the second model is wrong as well once.
    expect(alone((second) => (second === 4 ? 0.02 : null))).toHaveLength(0);
    // Somebody who mostly shows the side of their face.
    expect(alone((second) => (second % 5 ? null : 0.02))).toHaveLength(1);
  });

  it("finds nobody in nothing", () => {
    expect(followFaces([])).toEqual([]);
    expect(followFaces(looksAt(0, 2, () => []))).toEqual([]);
  });

  it("knows medians", () => {
    expect(median([5, 1, 9])).toBe(5);
    expect(median([4, 1, 9, 2])).toBe(3);
  });
});
