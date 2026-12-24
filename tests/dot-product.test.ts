import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AT_ONCE,
  createDotProduct,
  inJavaScript,
  inWebAssembly,
  type DotProduct,
} from "../src/lib/dot-product";
import { noise, RATE } from "./fixtures/noisy-voice";

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

/** Fills a list, and adds up some of its products one by one. */
function plain(
  numbers: DotProduct["numbers"],
  value: (index: number) => number,
) {
  for (let index = 0; index < numbers.length; index++)
    numbers[index] = value(index);
  return (one: number, other: number, length: number) => {
    let sum = 0;
    for (let at = 0; at < length; at++)
      sum += numbers[one + at] * numbers[other + at];
    return sum;
  };
}

describe.each([
  ["WebAssembly", inWebAssembly],
  ["JavaScript", inJavaScript],
])("products that are added up in %s", (_, create) => {
  it("are right, wherever both lists begin", () => {
    const { numbers, of } = create(3000)!;
    expect([...numbers]).toEqual(Array(3000).fill(0));
    // Whole numbers, of which nothing is lost.
    const expected = plain(numbers, (index) => ((index * 37) % 23) - 11);
    for (const [one, other] of [
      [0, 400],
      [1, 1002],
      [777, 3],
      [50, 50],
      [2584, 2583],
    ])
      for (const length of [AT_ONCE, 2 * AT_ONCE, 400])
        expect(of(one, other, length)).toBe(expected(one, other, length));
  });

  it("are as exact as the numbers", () => {
    const { numbers, of } = create(1000)!;
    const sound = noise(1000 / RATE, 0.3, { seed: 5 });
    const expected = plain(numbers, (index) => sound[index]);
    for (const other of [400, 555, 600])
      expect(of(0, other, 400)).toBeCloseTo(expected(0, other, 400), 5);
  });

  it("belong to one list each", () => {
    const [first, second] = [create(32)!, create(32)!];
    first.numbers.fill(2);
    second.numbers.fill(3);
    expect(first.of(0, 16, 16)).toBe(64);
    expect(second.of(0, 16, 16)).toBe(144);
  });
});

describe("a browser", () => {
  const twos = ({ numbers, of }: ReturnType<typeof createDotProduct>) => {
    numbers.fill(2);
    return of(0, 16, 16);
  };

  it("takes the quick way if it can", () => {
    const quick = createDotProduct(32);
    expect(twos(quick)).toBe(64);
    expect(quick.numbers).toHaveLength(32);
    // Such programs have whole pages of memory.
    expect(quick.numbers.buffer.byteLength).toBe(65536);
  });

  it("does without it otherwise, and does not ask again", async () => {
    const Module = vi
      .spyOn(WebAssembly, "Module")
      .mockImplementation(function () {
        throw new WebAssembly.CompileError("Invalid opcode 0xfd");
      });
    vi.resetModules();
    const fresh = await import("../src/lib/dot-product");
    expect(twos(fresh.createDotProduct(32))).toBe(64);
    expect(twos(fresh.createDotProduct(32))).toBe(64);
    expect(fresh.inWebAssembly(32)).toBeUndefined();
    expect(Module).toHaveBeenCalledOnce();
  });

  it("does without it as long as there is no memory for it", async () => {
    vi.spyOn(WebAssembly, "Memory").mockImplementationOnce(function () {
      throw new RangeError("could not allocate memory");
    });
    vi.resetModules();
    const fresh = await import("../src/lib/dot-product");
    expect(twos(fresh.createDotProduct(32))).toBe(64);
    expect(twos(fresh.inWebAssembly(32)!)).toBe(64);
  });
});
