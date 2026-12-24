import { expect, it } from "vitest";
import { safeName } from "@/lib/media";

it.each([
  ["Why cafés close: 9/10?", "Why cafés close 910"],
  // Its vowels are marks that belong to the letters before them.
  ["मेरी पहली दुकान!", "मेरी पहली दुकान"],
  ["قِصَّة", "قِصَّة"],
  ["ร้านกาแฟ", "ร้านกาแฟ"],
  ["Love ❤️ it 1️⃣", "Love  it 1"],
  ["notes_v2.final-cut", "notes_v2.final-cut"],
  ["???", "cliprune"],
  ["", "cliprune"],
])("makes a file name of %s that every system takes", (name, safe) => {
  expect(safeName(name)).toBe(safe);
});

it("keeps file names short", () => {
  expect(safeName("a".repeat(500))).toHaveLength(100);
});
