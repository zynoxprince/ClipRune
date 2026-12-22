import { describe, expect, it } from "vitest";
import { cameraPath, type Aim } from "../src/lib/camera-path";
import { positionAt } from "../src/lib/crop-motion";

const reach = { x: 80, y: 100 };
const aims = (
  seconds: number,
  place: (time: number) => { x: number; y?: number },
): Aim[] =>
  Array.from({ length: seconds * 5 + 1 }, (_, index) => {
    const time = index / 5;
    const { x, y = 400 } = place(time);
    return { time, x, y };
  });
/** How far the camera is off, and how fast it moves, at every picture. */
function ride(path: readonly Aim[], where: readonly Aim[]) {
  const at = (time: number) => positionAt(path, time);
  let fastest = 0;
  let furthest = 0;
  for (const { time, x, y } of where) {
    const shown = at(time);
    furthest = Math.max(
      furthest,
      Math.abs(shown.x - x) / reach.x,
      Math.abs(shown.y - y) / reach.y,
    );
  }
  const end = where[where.length - 1].time;
  for (let time = 0; time < end; time += 1 / 30)
    fastest = Math.max(
      fastest,
      Math.abs(at(time + 1 / 30).x - at(time).x) * 30,
    );
  return { fastest, furthest };
}

describe("the way of the camera", () => {
  it("stands still for somebody who nods and gestures", () => {
    const path = cameraPath(
      aims(20, (time) => ({
        x: 600 + 30 * Math.sin(time * 3),
        y: 400 + 25 * Math.cos(time * 5),
      })),
      reach,
    );
    expect(path).toHaveLength(2);
    expect(path[0]).toMatchObject({ x: path[1].x, y: path[1].y });
    expect(Math.abs(path[0].x - 600)).toBeLessThan(10);
  });

  it("does not follow a face that was somewhere else for one look", () => {
    const path = cameraPath(
      aims(10, (time) => ({ x: time === 5 ? 1_400 : 600 })),
      reach,
    );
    expect(path.every(({ x }) => x === 600)).toBe(true);
  });

  it("follows somebody who walks, and rests before and after", () => {
    const where = aims(12, (time) => ({
      x: 400 + 200 * Math.max(0, Math.min(4, time - 4)),
    }));
    const path = cameraPath(where, reach);
    const { fastest, furthest } = ride(path, where);
    expect(furthest).toBeLessThan(1);
    expect(fastest).toBeLessThan(400);
    for (const time of [0, 1, 2, 3])
      expect(positionAt(path, time).x).toBeCloseTo(400, 0);
    for (const time of [9, 10, 11, 12])
      expect(positionAt(path, time).x).toBeCloseTo(1_200, 0);
    // One glide, and not a stop at every point.
    for (let time = 5; time < 7; time += 0.1)
      expect(
        positionAt(path, time + 0.1).x - positionAt(path, time).x,
      ).toBeGreaterThan(5);
  });

  it("keeps somebody in view who never stands still", () => {
    const where = aims(30, (time) => ({
      x: 900 + 500 * Math.sin(time * 0.6),
      y: 400 + 60 * Math.sin(time * 0.4),
    }));
    const path = cameraPath(where, reach);
    expect(ride(path, where).furthest).toBeLessThan(1);
    expect(path.length).toBeLessThan(where.length / 2);
  });

  it("knows what to do with very little", () => {
    const [only] = aims(0, () => ({ x: 600 }));
    expect(cameraPath([only], reach)).toEqual([only]);
    const quick = aims(1, (time) => ({ x: 600 + time * 600 }));
    const path = cameraPath(quick, reach);
    expect(path[0]).toMatchObject({ time: 0, x: 600 });
    expect(path[path.length - 1]).toMatchObject({ time: 1, x: 1_200 });
  });
});
