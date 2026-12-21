import { describe, expect, it } from "vitest";
import { readJson } from "@/lib/openrouter";

describe("JSON answers", () => {
  it("are found inside prose and code fences", () => {
    expect(readJson('{"a":1}')).toEqual({ a: 1 });
    expect(readJson('Sure!\n```json\n{"a":{"b":2}}\n```')).toEqual({
      a: { b: 2 },
    });
  });

  it("are nothing when there is none", () => {
    expect(readJson("Sorry, I can't.")).toBeNull();
    expect(readJson("{broken")).toBeNull();
    expect(readJson(undefined)).toBeNull();
    expect(readJson([{ type: "text" }])).toBeNull();
  });
});
