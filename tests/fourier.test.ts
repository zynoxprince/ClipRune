import { describe, expect, it } from "vitest";
import { createFourier } from "../src/lib/fourier";
import { createDice } from "./fixtures/noisy-voice";

const LENGTH = 64;
const random = (seed: number) => {
  const dice = createDice(seed);
  return Float64Array.from({ length: LENGTH }, () => dice());
};

describe("the Fourier transform", () => {
  it("is what its definition says", () => {
    const [real, imaginary] = [random(1), random(2)];
    const expected = Array.from({ length: LENGTH }, (_, frequency) => {
      let [x, y] = [0, 0];
      for (let at = 0; at < LENGTH; at++) {
        const angle = (-2 * Math.PI * frequency * at) / LENGTH;
        x += real[at] * Math.cos(angle) - imaginary[at] * Math.sin(angle);
        y += real[at] * Math.sin(angle) + imaginary[at] * Math.cos(angle);
      }
      return [x, y];
    });
    createFourier(LENGTH)(real, imaginary);
    for (const [frequency, [x, y]] of expected.entries()) {
      expect(real[frequency]).toBeCloseTo(x, 10);
      expect(imaginary[frequency]).toBeCloseTo(y, 10);
    }
  });

  it("goes back with both parts swapped", () => {
    const [real, imaginary] = [random(3), random(4)];
    const transform = createFourier(LENGTH);
    transform(real, imaginary);
    transform(imaginary, real);
    for (const [at, value] of random(3).entries())
      expect(real[at] / LENGTH).toBeCloseTo(value, 12);
    for (const [at, value] of random(4).entries())
      expect(imaginary[at] / LENGTH).toBeCloseTo(value, 12);
  });
});
