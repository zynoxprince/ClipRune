import { describe, expect, it } from "vitest";
import { searchCommands } from "../src/lib/commands";

const commands = [
  { label: "Split clip here", group: "Clips", keywords: "cut divide" },
  { label: "Change format to 9:16", group: "Layout", keywords: "resize ratio" },
  { label: "Open tighten tools", group: "Tools", keywords: "cut filler um" },
  { label: "Clip 02: Why cafés close", group: "Go to clip", detail: "01:20" },
  { label: "Undo", group: "Edit" },
];
const found = (query: string) =>
  searchCommands(commands, query).map((command) => command.label);

describe("searchCommands", () => {
  it("keeps the given order until something is typed", () => {
    expect(found("")).toEqual(commands.map((command) => command.label));
    expect(found("   ")).toHaveLength(commands.length);
  });
  it("needs every typed word, in any order", () => {
    expect(found("clip split")).toEqual(["Split clip here"]);
    expect(found("split video")).toEqual([]);
  });
  it("finds commands by other words people use", () => {
    expect(found("resize")).toEqual(["Change format to 9:16"]);
    expect(found("cut")).toEqual(["Split clip here", "Open tighten tools"]);
  });
  it("puts the start of a word before the middle of one", () => {
    expect(
      searchCommands(
        [
          { label: "Unformatted", group: "A" },
          { label: "Set the format", group: "A" },
          { label: "Format captions", group: "A" },
        ],
        "format",
      ).map((command) => command.label),
    ).toEqual(["Format captions", "Set the format", "Unformatted"]);
  });
  it("ignores accents and case, and looks at the detail too", () => {
    expect(found("CAFES")).toEqual(["Clip 02: Why cafés close"]);
    expect(found("01:20")).toEqual(["Clip 02: Why cafés close"]);
  });
});
