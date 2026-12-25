import { vi } from "vitest";
import type { Size } from "../../src/lib/cutout-mask";
import type { Area } from "../../src/lib/cutout-people";
import type { Cutout, CutoutWishes } from "../../src/lib/cutout-protocol";
import { bitmap, type Drawable, type Point } from "./small-canvas";

type Asked = {
  /** What was in the middle of the picture. */
  color: Point;
  size: Size;
  options: CutoutWishes & { area?: Area; isNew?: boolean };
  answer: () => Promise<Cutout>;
  fail: (reason: unknown) => void;
};
/** Stands in for the worker, and only answers when it is told to. */
export class FakeCutter {
  static all: FakeCutter[] = [];
  static get last() {
    return FakeCutter.all.at(-1)!;
  }
  /** Answers by itself, at once. */
  static isQuick = false;
  static problem: Error | undefined;
  asked: Asked[] = [];
  close = vi.fn(() => {
    this.fail(new DOMException("Closed", "AbortError"));
  });
  #ready = Promise.withResolvers<void>();
  constructor() {
    if (FakeCutter.problem) throw FakeCutter.problem;
    FakeCutter.all.push(this);
    this.#ready.promise.catch(() => {});
    if (FakeCutter.isQuick) this.#ready.resolve();
  }
  ready = this.#ready.promise;
  async load() {
    this.#ready.resolve();
    await settled();
  }
  fail(reason: unknown) {
    this.#ready.reject(reason);
    for (const { fail } of this.asked) fail(reason);
  }
  cut(
    source: Drawable,
    { width, height }: Size,
    options: Asked["options"] = {},
  ): Promise<Cutout> {
    const { promise, resolve, reject } = Promise.withResolvers<Cutout>();
    promise.catch(() => {});
    const made = cutoutWith(options);
    this.asked.push({
      color: source.pointAt(width / 2, height / 2),
      ...{ size: { width, height }, options, fail: reject },
      async answer() {
        resolve(made);
        await settled();
        return made;
      },
    });
    if (FakeCutter.isQuick) resolve(made);
    return promise;
  }
  static reset() {
    FakeCutter.all = [];
    FakeCutter.isQuick = false;
    FakeCutter.problem = undefined;
  }
}
/** Everything that follows from what has just happened has happened, too. */
export const settled = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

const cutoutWith = ({ blur, rim, area }: Asked["options"]): Cutout => {
  const part = () => bitmap(8, 8, () => [0, 0, 0, 255]);
  return {
    area: area ?? { x: 0, y: 0, width: 1, height: 1 },
    people: { columns: 1, rows: 1, shares: [1] },
    mask: part(),
    ...(blur && { behind: part() }),
    ...(rim && { rim: part() }),
  };
};
/** Whether its pictures can still be drawn. */
export const isOpen = ({ mask, behind, rim }: Cutout) =>
  [mask, behind, rim].every((part) => !part || part.width > 0);
