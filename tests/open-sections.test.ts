import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SECTION_IDS, SECTIONS_KEY } from "@/lib/open-sections";

const storage = new Map<string, string>();
/** The studio of somebody who opens it in this browser. */
const opened = async () => {
  vi.resetModules();
  return import("@/lib/open-sections");
};

beforeEach(() => {
  storage.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("parts of the tools", () => {
  it("begin with the few that most people need", async () => {
    const { isSectionOpen, isUsuallyOpen } = await opened();
    expect(isSectionOpen("sound.voices")).toBe(true);
    expect(isSectionOpen("sound.music")).toBe(false);
    for (const id of SECTION_IDS)
      expect(isSectionOpen(id)).toBe(isUsuallyOpen(id));
    // No tool is a wall of settings. The one of a card is only there for cards.
    const tools = Map.groupBy(
      SECTION_IDS.filter((id) => id !== "frame.card"),
      (id) => id.split(".")[0],
    );
    for (const [, ids] of tools)
      expect(ids.filter(isUsuallyOpen).length).toBeLessThan(2);
  });

  it("stay the way somebody has left them", async () => {
    const before = await opened();
    before.openSection("sound.music");
    before.openSection("sound.voices", false);
    const after = await opened();
    expect(after.isSectionOpen("sound.music")).toBe(true);
    expect(after.isSectionOpen("sound.voices")).toBe(false);
    expect(after.isSectionOpen("sound.fades")).toBe(false);
  });

  it("tell whoever shows them, but only if something changes", async () => {
    const { openSection, subscribeSections } = await opened();
    const listener = vi.fn();
    const leave = subscribeSections(listener);
    openSection("effects.wave");
    openSection("effects.wave");
    expect(listener).toHaveBeenCalledTimes(1);
    leave();
    openSection("effects.wave", false);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["something that is no JSON", "{open"],
    ["a list", '["sound.music"]'],
    ["nothing", "null"],
    ["parts that are gone, and other values", '{"old":true,"sound.music":1}'],
  ])("are the usual ones after %s was stored", async (_, stored) => {
    storage.set(SECTIONS_KEY, stored);
    const { isSectionOpen, isUsuallyOpen } = await opened();
    for (const id of SECTION_IDS)
      expect(isSectionOpen(id)).toBe(isUsuallyOpen(id));
  });

  it("work where nothing may be stored", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("Not allowed");
      },
      setItem: () => {
        throw new Error("Not allowed");
      },
    });
    const { isSectionOpen, openSection } = await opened();
    expect(isSectionOpen("sound.music")).toBe(false);
    openSection("sound.music");
    expect(isSectionOpen("sound.music")).toBe(true);
  });
});
