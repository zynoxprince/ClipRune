import { expect, it } from "vitest";
import { safeName } from "@/lib/media";

it.each([
  ["Why cafés close: 9/10?", "Why cafés close 910"],
  // Its vowels are marks that belong to the letters before them.
  ["मेरी पहली दुकान!", "मेरी पहली दुकान"],
  ["قِصَّة", "قِصَّة"],
  ["ร้านกาแฟ", "ร้านกาแฟ"],
  ["Love ❤️ it 1️⃣", "Love it 1"],
  ["Two\nrows & more", "Two rows more"],
  ["That is it.", "That is it"],
  ["...and then?", "and then"],
  ["notes_v2.final-cut", "notes_v2.final-cut"],
  ["???", "cliprune"],
  ["", "cliprune"],
])("makes a file name of %s that every system takes", (name, safe) => {
  expect(safeName(name)).toBe(safe);
});

it("keeps file names short", () => {
  expect(safeName("a".repeat(500))).toHaveLength(100);
  // These letters take three bytes each, and not every disk counts letters.
  const long = safeName("मेरी पहली दुकान ".repeat(20));
  expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(180);
  expect(new TextEncoder().encode(long).length).toBeGreaterThan(165);
  expect("मेरी पहली दुकान ".repeat(20).startsWith(long)).toBe(true);
  // None of them loses the vowel that belongs to it.
  expect(safeName("की".repeat(50))).toBe("की".repeat(30));
  expect(safeName(`${"a".repeat(99)} b`)).toBe("a".repeat(99));
});
