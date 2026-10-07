import { test } from "vitest";
import assert from "node:assert/strict";
import { resizePresentedRgba as resize } from "../src/lib/face-framing-pixels";
// Boundary-validation cases intentionally exercise malformed runtime inputs.
const resizePresentedRgba = (...args: unknown[]) =>
  resize(...(args as Parameters<typeof resize>));

const colors: Record<string, number[]> = {
  R: [255, 0, 0, 255],
  G: [0, 255, 0, 255],
  B: [0, 0, 255, 255],
  Y: [255, 255, 0, 255],
  C: [0, 255, 255, 255],
  M: [255, 0, 255, 255],
};
function rgba(rows: string[]) {
  return new Uint8ClampedArray(
    rows.flatMap((row) => [...row].flatMap((c) => colors[c])),
  );
}

const quadrants = rgba(["RRGG", "RRGG", "BBYY", "BBYY"]);
const quadrantTransforms: [number, boolean, string[]][] = [
  [0, false, ["RRGG", "RRGG", "BBYY", "BBYY"]],
  [90, false, ["BBRR", "BBRR", "YYGG", "YYGG"]],
  [180, false, ["YYBB", "YYBB", "GGRR", "GGRR"]],
  [270, false, ["GGYY", "GGYY", "RRBB", "RRBB"]],
  [0, true, ["GGRR", "GGRR", "YYBB", "YYBB"]],
  [90, true, ["RRBB", "RRBB", "GGYY", "GGYY"]],
  [180, true, ["BBYY", "BBYY", "RRGG", "RRGG"]],
  [270, true, ["YYGG", "YYGG", "BBRR", "BBRR"]],
];
for (const [rotation, flip, rows] of quadrantTransforms) {
  test(`exact quadrants: rotation ${rotation}, flip ${flip}`, () => {
    const destination = new Uint8ClampedArray(4 * 4 * 4);
    assert.strictEqual(
      resizePresentedRgba(quadrants, 4, 4, destination, 4, 4, {
        rotation,
        flip,
      }),
      destination,
    );
    assert.deepEqual(destination, rgba(rows));
  });
}

test("identity preserves arbitrary RGBA and does not mutate the source", () => {
  const source = new Uint8Array([
    13, 27, 89, 0, 41, 53, 67, 101, 79, 83, 97, 255, 103, 107, 109, 31, 113,
    127, 131, 59, 137, 139, 149, 211,
  ]);
  const before = source.slice();
  const destination = new Uint8ClampedArray(source.length);
  resizePresentedRgba(source, 3, 2, destination, 3, 2);
  assert.deepEqual([...destination], [...source]);
  assert.deepEqual(source, before);
});

test("bilinear 2 by 2 to 1 by 1 averages all four RGBA channels", () => {
  const source = new Uint8Array([
    0, 20, 40, 60, 40, 60, 80, 100, 80, 100, 120, 140, 120, 140, 160, 180,
  ]);
  const destination = new Uint8ClampedArray(4);
  resizePresentedRgba(source, 2, 2, destination, 1, 1);
  assert.deepEqual([...destination], [60, 80, 100, 120]);
});

test("pixel-center upscale interpolates interior pixels and clamps edges", () => {
  const source = new Uint8Array([0, 0, 0, 255, 100, 200, 240, 255]);
  const destination = new Uint8ClampedArray(4 * 4);
  resizePresentedRgba(source, 2, 1, destination, 4, 1);
  assert.deepEqual(
    [...destination],
    [0, 0, 0, 255, 25, 50, 60, 255, 75, 150, 180, 255, 100, 200, 240, 255],
  );
});

test("rectangular source rotates before presentation-space horizontal flip", () => {
  const source = rgba(["RGB", "YCM"]);
  const destination = new Uint8ClampedArray(source.length);
  resizePresentedRgba(source, 3, 2, destination, 2, 3, {
    rotation: 90,
    flip: false,
  });
  assert.deepEqual(destination, rgba(["YR", "CG", "MB"]));
  resizePresentedRgba(source, 3, 2, destination, 2, 3, {
    rotation: 90,
    flip: true,
  });
  assert.deepEqual(destination, rgba(["RY", "GC", "BM"]));
  resizePresentedRgba(source, 3, 2, destination, 2, 3, {
    rotation: 270,
    flip: false,
  });
  assert.deepEqual(destination, rgba(["BM", "GC", "RY"]));
});

test("provided output dimensions apply non-square-pixel stretch after rotation", () => {
  // A 2 by 1 coded image with 2:1 pixel aspect has 4 by 1 presentation size.
  // Its clockwise-rotated presentation is therefore 1 by 4.
  const source = new Uint8Array([0, 0, 0, 255, 100, 200, 240, 255]);
  const destination = new Uint8ClampedArray(4 * 4);
  resizePresentedRgba(source, 2, 1, destination, 1, 4, { rotation: 90 });
  assert.deepEqual(
    [...destination],
    [0, 0, 0, 255, 25, 50, 60, 255, 75, 150, 180, 255, 100, 200, 240, 255],
  );
});

test("single source pixel safely expands along both axes", () => {
  const source = new Uint8ClampedArray([11, 29, 47, 61]);
  const destination = new Uint8ClampedArray(3 * 2 * 4);
  resizePresentedRgba(source, 1, 1, destination, 3, 2, {
    rotation: 270,
    flip: true,
  });
  assert.deepEqual(
    [...destination],
    Array(6)
      .fill([...source])
      .flat(),
  );
});

test("strict dimension, storage, and transform validation leaves output untouched", () => {
  const source = new Uint8Array(4);
  const destination = new Uint8ClampedArray([19, 23, 29, 31]);
  const invalidDimensions = [0, -1, 1.5, NaN, Infinity, -Infinity, 8193, "1"];
  for (const invalid of invalidDimensions) {
    for (const index of [1, 2, 4, 5]) {
      const args: unknown[] = [source, 1, 1, destination, 1, 1];
      args[index] = invalid;
      assert.throws(() => resizePresentedRgba(...args), RangeError);
    }
  }
  for (const wrongSource of [
    [],
    new Uint16Array(4),
    new DataView(new ArrayBuffer(4)),
  ]) {
    assert.throws(
      () => resizePresentedRgba(wrongSource, 1, 1, destination, 1, 1),
      TypeError,
    );
  }
  assert.throws(
    () => resizePresentedRgba(source, 1, 1, new Uint8Array(4), 1, 1),
    TypeError,
  );
  for (const length of [0, 3, 5]) {
    assert.throws(
      () =>
        resizePresentedRgba(new Uint8Array(length), 1, 1, destination, 1, 1),
      RangeError,
    );
    assert.throws(
      () =>
        resizePresentedRgba(source, 1, 1, new Uint8ClampedArray(length), 1, 1),
      RangeError,
    );
  }
  for (const rotation of [-90, 45, 360, NaN, Infinity, "90", null]) {
    assert.throws(
      () => resizePresentedRgba(source, 1, 1, destination, 1, 1, { rotation }),
      RangeError,
    );
  }
  for (const flip of [0, 1, "true", null]) {
    assert.throws(
      () => resizePresentedRgba(source, 1, 1, destination, 1, 1, { flip }),
      TypeError,
    );
  }
  assert.deepEqual([...destination], [19, 23, 29, 31]);
});

test("overlapping views are rejected; adjacent views of one buffer are allowed", () => {
  const storage = new ArrayBuffer(12);
  const source = new Uint8Array(storage, 0, 4);
  source.set([13, 17, 19, 23]);
  const overlapping = new Uint8ClampedArray(storage, 2, 4);
  assert.throws(
    () => resizePresentedRgba(source, 1, 1, overlapping, 1, 1),
    RangeError,
  );
  const adjacent = new Uint8ClampedArray(storage, 4, 4);
  resizePresentedRgba(source, 1, 1, adjacent, 1, 1);
  assert.deepEqual([...adjacent], [13, 17, 19, 23]);
});
