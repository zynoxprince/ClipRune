import { describe, expect, it } from "vitest";
import {
  changesMeaning,
  lettersOf,
  likeness,
  soundOf,
} from "@/lib/word-likeness";

/** How alike some words are that were heard, and some that were written. */
const alike = (heard: string, written: string) =>
  likeness(lettersOf(heard), lettersOf(written));
/** Limits of what counts as the same word, as in the comparison of scripts. */
const [NAME, WORD] = [0.66, 0.82];

describe("what of a word can be compared", () => {
  it.each([
    ["“ClipRune,”", "cliprune"],
    ["It’s", "its"],
    ["Größe", "grosse"],
    ["límites.", "limites"],
    ["Ærø", "aero"],
    ["2,000", "2000"],
    ["3.5", "3.5"],
    ["12:30", "12:30"],
    ["Next.js", "nextjs"],
    ["50 %", "50%"],
    ["$5", "$5"],
    ["C++", "c++"],
    ["й", "и"],
    ["—", ""],
    ["…", ""],
    ["%", ""],
    // These languages have no spaces, so these are not words.
    ["今天", ""],
    ["ありがとう", ""],
  ])("of %s it is %s", (word, letters) => {
    expect(lettersOf(word)).toBe(letters);
  });
});

describe("how alike two words sound", () => {
  it.each([
    ["their", "they're"],
    ["to", "too"],
    ["write", "right"],
    ["who's", "whose"],
    ["knew", "new"],
    ["cooper netties", "Kubernetes"],
    ["pie torch", "PyTorch"],
    ["Steven", "Stephen"],
    ["Sinoks", "Zynox"],
    // Names keep their letters in videos about them, whatever is spoken there.
    ["клип рун", "ClipRune"],
    ["кубернетис", "Kubernetes"],
  ])("%s and %s are the same", (heard, written) => {
    expect(alike(heard.replace(/ /g, ""), written)).toBe(1);
  });
  it.each([
    ["cliproom", "ClipRune"],
    ["superbase", "Supabase"],
    ["nextchase", "Next.js"],
    ["enginex", "nginx"],
    ["cloud", "Claude"],
    ["jason", "JSON"],
    ["doctor", "Docker"],
  ])("%s may have been the name %s", (heard, written) => {
    expect(alike(heard, written)).toBeGreaterThan(NAME);
    expect(alike(heard, written)).toBeLessThan(1);
  });
  it.each([
    ["affect", "effect"],
    ["sale", "sail"],
    ["principal", "principle"],
    ["logiciel", "logiciels"],
  ])("%s may have been %s", (heard, written) => {
    expect(alike(heard, written)).toBeGreaterThan(WORD);
  });
  it.each([
    ["love", "like"],
    ["good", "great"],
    ["teach", "show"],
    ["his", "her"],
    ["will", "I'll"],
    ["in", "on"],
    ["never", "ever"],
    ["is", "was"],
    ["hey", "hi"],
    ["user", "users"],
    ["word", "world"],
  ])("%s is not %s", (heard, written) => {
    expect(alike(heard, written)).toBeLessThan(WORD);
  });
  it("rates vowels less than what is between them", () => {
    expect(alike("cliprane", "cliprune")).toBeGreaterThan(
      alike("cliptune", "cliprune"),
    );
    // Some consonants are easily taken for each other.
    expect(alike("sip", "ship")).toBeGreaterThan(alike("lip", "ship"));
  });
  it("is the same in both directions, and never below nothing", () => {
    for (const [one, other] of [
      ["cliproom", "cliprune"],
      ["a", "extraordinary"],
      ["us", "me"],
      ["walk", "walked"],
    ]) {
      expect(alike(one, other)).toBe(alike(other, one));
      expect(alike(one, other)).toBeGreaterThanOrEqual(0);
      expect(alike(one, other)).toBeLessThan(1);
    }
    expect(likeness("", "")).toBe(1);
    expect(likeness("word", "")).toBe(0);
  });
  it("leaves the letters of unknown scripts alone", () => {
    expect(soundOf("שלום")).toBe("שלום");
    expect(alike("مرحبا", "مرحبا")).toBe(1);
    expect(alike("नमस्ते", "नमस्कार")).toBeLessThan(1);
  });
});

describe("words that turn a sentence into another one", () => {
  it.each([
    ["can", "can't"],
    ["want", "won't"],
    ["million", "billion"],
    ["Millionen", "Billionen"],
    ["fifteen", "fifty"],
    ["fünfzehn", "fünfzig"],
    ["dreizehn", "dreißig"],
    ["dertien", "dertig"],
    ["legal", "illegal"],
    ["regular", "irregular"],
    ["möglich", "unmöglich"],
    ["import", "export"],
    ["online", "offline"],
    ["upload", "download"],
    ["include", "exclude"],
    ["Eingang", "Ausgang"],
    ["phone", "iPhone"],
    ["mail", "email"],
    ["Sunday", "Monday"],
    ["June", "July"],
    ["Montag", "Sonntag"],
    ["mardi", "lundi"],
    ["15", "50"],
    ["15", "fifteen"],
  ])("%s is never written as %s", (heard, written) => {
    expect(alike(heard, written)).toBe(0);
    expect(alike(written, heard)).toBe(0);
  });
  it("knows that a word cannot be another than itself", () => {
    for (const word of ["cant", "monday", "million", "15", "offline"]) {
      expect(changesMeaning(word, word)).toBe(false);
      expect(likeness(word, word)).toBe(1);
    }
    // Both are negated, and both have the same beginning.
    expect(changesMeaning("dont", "doesnt")).toBe(false);
    expect(changesMeaning("unable", "unabel")).toBe(false);
  });
});
