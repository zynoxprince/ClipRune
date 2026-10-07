import { test } from "vitest";
import type { CropKeyframe } from "../src/lib/types";
import assert from "node:assert/strict";
import {
  simplifyFocusPoints as simplify,
  measureFocusErrorPx as measure,
} from "../src/lib/focus-simplification";
// The validation cases deliberately pass untyped boundary data.
const simplifyFocusPoints = (...args: unknown[]) =>
  simplify(...(args as Parameters<typeof simplify>));
const measureFocusErrorPx = (...args: unknown[]) =>
  measure(...(args as Parameters<typeof measure>));

const point = (time: number, x: number, y = 50) => ({ time, x, y });
const geometry = { travelX: 100, travelY: 100 };
const options = (tolerancePx: unknown, extra = {}) => ({
  ...geometry,
  tolerancePx,
  ...extra,
});

// Independent evaluator: interpolate the two full tracks directly, without
// constructing difference polynomials or using the implementation's helpers.
function atTime(points: readonly CropKeyframe[], time: number) {
  if (time <= points[0].time) return points[0];
  if (time >= points.at(-1)!.time) return points.at(-1)!;
  let right = 1;
  while (points[right].time < time) right++;
  const a = points[right - 1],
    b = points[right];
  const progress = (time - a.time) / (b.time - a.time);
  const eased = 3 * progress ** 2 - 2 * progress ** 3;
  return {
    x: a.x * (1 - eased) + b.x * eased,
    y: a.y * (1 - eased) + b.y * eased,
  };
}
function denseError(
  original: readonly CropKeyframe[],
  subset: readonly CropKeyframe[],
  travel: { travelX: number; travelY: number },
  samplesPerInterval = 400,
) {
  let x = 0,
    y = 0;
  for (let interval = 0; interval + 1 < original.length; interval++) {
    const start = original[interval].time,
      duration = original[interval + 1].time - start;
    for (let sample = 0; sample <= samplesPerInterval; sample++) {
      const time = start + (duration * sample) / samplesPerInterval;
      const before = atTime(original, time),
        after = atTime(subset, time);
      x = Math.max(x, (Math.abs(after.x - before.x) / 100) * travel.travelX);
      y = Math.max(y, (Math.abs(after.y - before.y) / 100) * travel.travelY);
    }
  }
  return { x, y, max: Math.max(x, y) };
}

test("empty and singleton tracks pass through without creating points", () => {
  assert.deepEqual(simplifyFocusPoints([], options(1)), []);
  const only = point(2, 10, 20);
  assert.strictEqual(simplifyFocusPoints([only], options(1))[0], only);
  assert.deepEqual(measureFocusErrorPx([], [], geometry), {
    x: 0,
    y: 0,
    max: 0,
  });
  assert.deepEqual(measureFocusErrorPx([only], [{ ...only }], geometry), {
    x: 0,
    y: 0,
    max: 0,
  });
});

test("straight motion reduces to endpoints within its continuous pixel budget", () => {
  const points = Object.freeze(
    [0, 25, 50, 75, 100].map((x, time) => Object.freeze(point(time, x))),
  );
  const result = simplifyFocusPoints(points, options(13));
  assert.deepEqual(result, [points[0], points[4]]);
  assert.strictEqual(result[0], points[0]);
  assert.strictEqual(result[1], points[4]);
  const bound = measureFocusErrorPx(points, result, geometry);
  assert.ok(Math.abs(bound.x - 12) < 1e-8);
  assert.equal(bound.y, 0);
  assert.ok(denseError(points, result, geometry).max <= bound.max);
});

test("continuous extrema catch error hidden between matching original timestamps", () => {
  const points = [point(0, 0), point(1, 50), point(2, 100)];
  const endpoints = [points[0], points[2]];
  for (const original of points)
    assert.equal(atTime(endpoints, original.time).x, original.x);
  const bound = measureFocusErrorPx(points, endpoints, geometry);
  assert.ok(Math.abs(bound.x - 100 / 9) < 1e-8);
  assert.deepEqual(simplifyFocusPoints(points, options(11)), points);
  assert.deepEqual(simplifyFocusPoints(points, options(11.2)), endpoints);
  assert.ok(
    Math.abs(atTime(endpoints, 2 / 3).x - atTime(points, 2 / 3).x) > 11,
  );
});

test("held regions preserve their first and last anchors even at huge tolerance", () => {
  const points = [10, 10, 10, 50, 70, 70, 70, 90].map((x, time) =>
    point(time, x),
  );
  const result = simplifyFocusPoints(points, options(100));
  assert.deepEqual(
    result.map((p) => p.time),
    [0, 2, 4, 6, 7],
  );
  for (const time of [0, 0.25, 1, 1.9, 2, 4, 4.4, 5.5, 6]) {
    assert.deepEqual(atTime(result, time), atTime(points, time));
  }
  const constant = [point(0, 25), point(1, 25), point(2, 25), point(3, 25)];
  assert.deepEqual(simplifyFocusPoints(constant, options(0)), [
    constant[0],
    constant[3],
  ]);
});

test("mandatory indices split the greedy search and cannot be skipped", () => {
  const points = [0, 20, 40, 60, 80, 100].map((x, time) => point(time, x));
  assert.deepEqual(
    simplifyFocusPoints(
      points,
      options(100, { mandatoryIndices: [3, 1, 3] }),
    ).map((p) => p.time),
    [0, 1, 3, 5],
  );
});

test("bends and corners remain when their source-pixel displacement exceeds budget", () => {
  const points = [point(0, 0, 0), point(1, 100, 0), point(2, 100, 100)];
  assert.deepEqual(simplifyFocusPoints(points, options(5)), points);
  const endpoints = [points[0], points[2]];
  const bound = measureFocusErrorPx(points, endpoints, geometry);
  assert.ok(bound.x >= 50 && bound.y >= 50);
  assert.deepEqual(simplifyFocusPoints(points, options(100)), endpoints);
});

test("zero tolerance preserves all nonconstant smoothstep joins", () => {
  const points = [point(0, 0), point(1, 50), point(2, 100)];
  assert.deepEqual(simplifyFocusPoints(points, options(0)), points);
  assert.deepEqual(measureFocusErrorPx(points, points, geometry), {
    x: 0,
    y: 0,
    max: 0,
  });
});

test("stationary active axis and inactive axes introduce no rendered error", () => {
  const points = [
    point(0, 0, 70),
    point(1, 80, 70),
    point(2, 20, 70),
    point(3, 100, 70),
  ];
  const inactiveX = { travelX: 0, travelY: 600, tolerancePx: 0 };
  assert.deepEqual(simplifyFocusPoints(points, inactiveX), [
    points[0],
    points[3],
  ]);
  assert.deepEqual(
    measureFocusErrorPx(points, [points[0], points[3]], inactiveX),
    { x: 0, y: 0, max: 0 },
  );
  assert.deepEqual(
    simplifyFocusPoints(points, {
      travelX: 0,
      travelY: 0,
      tolerancePx: 0,
      mandatoryIndices: [1],
    }),
    [points[0], points[1], points[3]],
  );
});

test("cover-crop dimensions match explicit source-pixel travel and ignore the filled axis", () => {
  const points = [point(0, 0, 0), point(1, 50, 100), point(2, 100, 0)];
  const dimensions = {
    sourceWidth: 1920,
    sourceHeight: 1080,
    outputWidth: 720,
    outputHeight: 1280,
    tolerancePx: 150,
  };
  const travel = { travelX: 1312.5, travelY: 0, tolerancePx: 150 };
  assert.deepEqual(
    simplifyFocusPoints(points, dimensions),
    simplifyFocusPoints(points, travel),
  );
  assert.deepEqual(
    measureFocusErrorPx(points, [points[0], points[2]], dimensions),
    measureFocusErrorPx(points, [points[0], points[2]], travel),
  );
  assert.equal(
    measureFocusErrorPx(points, [points[0], points[2]], dimensions).y,
    0,
  );
});

test("bounds scale separately with X/Y crop travel", () => {
  const points = [point(0, 0, 100), point(1, 50, 50), point(2, 100, 0)];
  const bound = measureFocusErrorPx(points, [points[0], points[2]], {
    travelX: 900,
    travelY: 450,
  });
  assert.ok(Math.abs(bound.x - 100) < 1e-8);
  assert.ok(Math.abs(bound.y - 50) < 1e-8);
  assert.deepEqual(
    simplifyFocusPoints(points, {
      travelX: 900,
      travelY: 450,
      tolerancePx: 99.9,
    }),
    points,
  );
});

test("analytic bounds agree with dense independent sampling on irregular two-axis motion", () => {
  const points = [
    point(0, 4, 91),
    point(0.07, 6, 84),
    point(0.9, 30, 50),
    point(1.1, 29, 42),
    point(2.7, 71, 55),
    point(2.74, 72, 54),
    point(4.2, 91, 13),
    point(7, 96, 5),
  ];
  const travel = { travelX: 840, travelY: 360 };
  for (const tolerancePx of [0, 4, 20, 100, 1000]) {
    const reduced = simplifyFocusPoints(points, { ...travel, tolerancePx });
    const bound = measureFocusErrorPx(points, reduced, travel);
    const sampled = denseError(points, reduced, travel, 1200);
    assert.ok(
      bound.max <= tolerancePx,
      `${bound.max} exceeds budget ${tolerancePx}`,
    );
    assert.ok(sampled.x <= bound.x + 1e-10);
    assert.ok(sampled.y <= bound.y + 1e-10);
    assert.ok(bound.x - sampled.x < 0.001);
    assert.ok(bound.y - sampled.y < 0.001);
    for (const p of reduced) assert.ok(points.includes(p));
  }
});

test("large common time offsets and scaled durations preserve choices", () => {
  const points = [
    point(0, 0),
    point(1, 20),
    point(3, 55),
    point(4, 80),
    point(8, 100),
  ];
  const originalIndices = simplifyFocusPoints(points, options(12)).map((p) =>
    points.indexOf(p),
  );
  for (const [offset, scale] of [
    [1e9, 1],
    [0, 1e-9],
    [1e9, 100],
  ]) {
    const shifted = points.map((p) => ({
      ...p,
      time: offset + p.time * scale,
    }));
    assert.deepEqual(
      simplifyFocusPoints(shifted, options(12)).map((p) => shifted.indexOf(p)),
      originalIndices,
    );
  }
});

test("invalid points, geometry, tolerances, and mandatory indices are rejected", () => {
  const valid = [point(0, 10), point(1, 20)];
  for (const points of [
    null,
    {},
    Array(201).fill(point(0, 1)),
    [null],
    [point(-1, 10)],
    [point(NaN, 10)],
    [point(Infinity, 10)],
    [point(1, 1), point(1, 2)],
    [point(2, 1), point(1, 2)],
    [point(0, -1)],
    [point(0, 101)],
    [point(0, 10, Infinity)],
  ]) {
    assert.throws(() => simplifyFocusPoints(points, options(1)));
  }
  for (const tolerancePx of [-1, Infinity, NaN, "1", undefined]) {
    assert.throws(() => simplifyFocusPoints(valid, options(tolerancePx)));
  }
  for (const invalid of [
    {},
    { travelX: 1 },
    { travelX: -1, travelY: 0 },
    { travelX: Infinity, travelY: 1 },
    { travelX: NaN, travelY: 1 },
    { sourceWidth: 1, sourceHeight: 0, outputWidth: 1, outputHeight: 1 },
    { sourceWidth: 1, sourceHeight: 1, outputWidth: Infinity, outputHeight: 1 },
    { sourceWidth: 1 },
    {
      travelX: 0,
      travelY: 0,
      sourceWidth: 1,
      sourceHeight: 1,
      outputWidth: 1,
      outputHeight: 1,
    },
  ]) {
    assert.throws(() =>
      simplifyFocusPoints(valid, { ...invalid, tolerancePx: 1 }),
    );
  }
  for (const mandatoryIndices of [null, "1", [-1], [2], [0.5], [NaN]]) {
    assert.throws(() =>
      simplifyFocusPoints(valid, options(1, { mandatoryIndices })),
    );
  }
  assert.throws(() =>
    simplifyFocusPoints([], options(1, { mandatoryIndices: [0] })),
  );
});

test("measurement rejects approximations that are not unchanged endpoint-preserving subsets", () => {
  const points = [point(0, 0), point(1, 50), point(2, 100)];
  for (const subset of [
    [],
    [points[1], points[2]],
    [points[0], points[1]],
    [points[0], point(0.5, 10), points[2]],
    [point(0, 1), points[2]],
  ]) {
    assert.throws(() => measureFocusErrorPx(points, subset, geometry));
  }
});
