import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepNames, learnName, readNames } from "@/lib/known-names";

const KEY = "cliprune:names";
const NOTHING = { names: [], spellings: [] };
let stored: Record<string, string>;
beforeEach(() => {
  stored = {};
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored[key] ?? null,
    setItem: (key: string, value: string) => void (stored[key] = value),
    removeItem: (key: string) => void delete stored[key],
  });
});
afterEach(() => void vi.unstubAllGlobals());

describe("names on this device", () => {
  it("are there in the next video, and gone when nobody needs them", () => {
    expect(readNames()).toEqual(NOTHING);
    keepNames((known) => ({ ...known, names: ["ClipRune"] }));
    expect(readNames()).toEqual({ names: ["ClipRune"], spellings: [] });
    keepNames(() => NOTHING);
    expect(stored).toEqual({});
  });

  it("are learned one by one, from any tab", () => {
    const spelling = { said: "Clip room", name: "ClipRune", isName: true };
    learnName(spelling);
    // Another tab knows more than this one.
    stored[KEY] = JSON.stringify({
      ...readNames(),
      names: ["ClipRune", "Kubernetes"],
    });
    learnName({ said: "clip run", name: "ClipRune", isName: true });
    learnName({ said: "Jon", name: "John", isName: true });
    expect(readNames()).toEqual({
      names: ["ClipRune", "Kubernetes", "John"],
      spellings: [
        { said: "clip room", name: "ClipRune", isName: true },
        { said: "clip run", name: "ClipRune", isName: true },
        { said: "jon", name: "John", isName: true },
      ],
    });
  });

  it.each([
    ["no text", "{"],
    ["another shape", '{"names":"ClipRune"}'],
    ["a list of something else", '{"names":[1],"spellings":[]}'],
  ])("begin anew when there is %s", (_, value) => {
    stored[KEY] = value;
    expect(readNames()).toEqual(NOTHING);
    learnName({ said: "clip run", name: "ClipRune", isName: true });
    expect(readNames().names).toEqual(["ClipRune"]);
  });

  it("still help where nothing can be remembered", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(readNames()).toEqual(NOTHING);
    const known = keepNames((known) => ({ ...known, names: ["ClipRune"] }));
    expect(known.names).toEqual(["ClipRune"]);
  });
});
