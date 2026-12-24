/** So many products are added up at once. */
export const AT_ONCE = 16;

/**
 * Numbers that lie next to each other, and what comes of multiplying one list
 * of them with another. Filters do nothing else, billions of times an hour.
 */
export type DotProduct = {
  numbers: Float32Array | Float64Array;
  /**
   * Adds up the products of two lists, by where they begin. Their length is a
   * multiple of `AT_ONCE`, and at least that.
   */
  of: (one: number, other: number, length: number) => number;
};

/** Has room for so many numbers, which are zero at first. */
export const createDotProduct = (length: number): DotProduct =>
  inWebAssembly(length) ?? inJavaScript(length);

/**
 * The same in any browser. Its numbers have the kind that it calculates with,
 * and four sums at a time do not have to wait for each other.
 */
export function inJavaScript(length: number): DotProduct {
  const numbers = new Float64Array(length);
  return {
    numbers,
    of(one, other, length) {
      let first = 0;
      let second = 0;
      let third = 0;
      let fourth = 0;
      for (let at = 0; at < length; at += 4) {
        first += numbers[one + at] * numbers[other + at];
        second += numbers[one + at + 1] * numbers[other + at + 1];
        third += numbers[one + at + 2] * numbers[other + at + 2];
        fourth += numbers[one + at + 3] * numbers[other + at + 3];
      }
      return first + second + (third + fourth);
    },
  };
}

type Sum = (one: number, other: number, end: number) => number;
/** Undefined until somebody asks, and null if this browser cannot run it. */
let program: WebAssembly.Module | null | undefined;

/** Nothing if this browser cannot do it, such as Safari before 16.4. */
export function inWebAssembly(length: number): DotProduct | undefined {
  if (program === null) return;
  try {
    program ??= new WebAssembly.Module(assemble());
    const pages = Math.max(1, Math.ceil((4 * length) / 65536));
    const memory = new WebAssembly.Memory({ initial: pages, maximum: pages });
    const { exports } = new WebAssembly.Instance(program, { js: { memory } });
    const sum = exports.sum as Sum;
    return {
      numbers: new Float32Array(memory.buffer, 0, length),
      of: (one, other, length) => sum(4 * one, 4 * other, 4 * (one + length)),
    };
  } catch {
    // Without a program, there is no use in trying that again.
    program ??= null;
  }
}

/**
 * Writes the program down, which is shorter than anything that could make it
 * from a language. Processors multiply four numbers in it at a time:
 *
 *   do {
 *     for (const n of [0, 1, 2, 3])
 *       sums[n] += four(one + 16 * n) * four(other + 16 * n);
 *     other += 64;
 *     one += 64;
 *   } while (one < end);
 *   return every number in every one of the sums, added up;
 */
function assemble(): Uint8Array<ArrayBuffer> {
  const [i32, f32, v128] = [0x7f, 0x7d, 0x7b];
  const [one, other, end, ...sums] = [0, 1, 2, 3, 4, 5, 6];
  const get = (local: number) => [0x20, local];
  const set = (local: number) => [0x21, local];
  const setAndGet = (local: number) => [0x22, local];
  /** From an address, which only has to be a multiple of 4. */
  const four = (local: number, offset: number) => [
    ...get(local),
    ...[0xfd, 0x00, 0x02, offset],
  ];
  const timesFour = [0xfd, 0xe6, 0x01];
  const plusFour = [0xfd, 0xe4, 0x01];
  const oneOfFour = (index: number) => [0xfd, 0x1f, index];
  const plus = 0x92;
  const goOn = (local: number) => [...get(local), 0x41, 0xc0, 0x00, 0x6a];
  const [sum] = sums;

  const body = [
    ...[1, sums.length, v128],
    ...[0x03, 0x40],
    ...sums.flatMap((sum, index) => [
      ...get(sum),
      ...four(one, 16 * index),
      ...four(other, 16 * index),
      ...[...timesFour, ...plusFour, ...set(sum)],
    ]),
    ...[...goOn(other), ...set(other)],
    // It begins anew unless this was the end.
    ...[...goOn(one), ...setAndGet(one), ...get(end), 0x49, 0x0d, 0x00],
    0x0b,
    ...sums.flatMap((sum, index) => [...get(sum), ...(index ? plusFour : [])]),
    ...set(sum),
    ...[0, 1, 2, 3].flatMap((index) => [
      ...[...get(sum), ...oneOfFour(index)],
      ...(index ? [plus] : []),
    ]),
    0x0b,
  ];
  /** Numbers up to 16,383 take two bytes at most. */
  const sized = (bytes: number[]) =>
    bytes.length < 128
      ? [bytes.length, ...bytes]
      : [(bytes.length & 127) | 128, bytes.length >> 7, ...bytes];
  const name = (text: string) => sized([...new TextEncoder().encode(text)]);
  const section = (id: number, bytes: number[]) => [id, ...sized(bytes)];
  return new Uint8Array([
    ...[0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0],
    ...section(1, [1, 0x60, 3, i32, i32, i32, 1, f32]),
    ...section(2, [1, ...name("js"), ...name("memory"), 2, 0, 1]),
    ...section(3, [1, 0]),
    ...section(7, [1, ...name("sum"), 0, 0]),
    ...section(10, [1, ...sized(body)]),
  ]);
}
