import { describe, expect, it } from "vitest";
import {
  boundedExportBytes,
  consumeExportBudget,
  CAPTURE_MAX_OUTPUT_BYTES,
} from "../src/lib/export-budget";

describe("export byte budgets", () => {
  it("preserves standalone ceilings and clamps batch limits to the encoder ceiling", () => {
    expect(boundedExportBytes(undefined, CAPTURE_MAX_OUTPUT_BYTES)).toBe(
      CAPTURE_MAX_OUTPUT_BYTES,
    );
    expect(boundedExportBytes(40, 100)).toBe(40);
    expect(boundedExportBytes(200, 100)).toBe(100);
  });
  it.each([0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    "rejects an invalid requested byte limit %s",
    (limit) => {
      expect(() => boundedExportBytes(limit, 100)).toThrow(
        "positive whole byte",
      );
    },
  );
  it("accounts sequential outputs, accepts an exact fit, and leaves the remainder unchanged after overflow", () => {
    let remaining = 100;
    remaining = consumeExportBudget(remaining, 20);
    remaining = consumeExportBudget(remaining, 30);
    expect(() => consumeExportBudget(remaining, 51)).toThrow(
      "Download completed clips",
    );
    expect(remaining).toBe(50);
    expect(consumeExportBudget(remaining, 50)).toBe(0);
  });
  it.each([-1, 0, 0.5, NaN, Infinity])(
    "rejects invalid completed output size %s",
    (size) => {
      expect(() => consumeExportBudget(100, size)).toThrow(
        "invalid export size",
      );
    },
  );
});
