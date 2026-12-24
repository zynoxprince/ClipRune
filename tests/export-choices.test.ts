import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatOf,
  keepExportChoices,
  readExportChoices,
  suited,
} from "@/lib/export-choices";

afterEach(() => vi.unstubAllGlobals());
function storage(stored?: string) {
  const kept = new Map(stored ? [["cliprune:export", stored]] : []);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  });
  return kept;
}
const USUAL = { video: "mp4", sound: "mp3", resolution: 720 } as const;

describe("the files that somebody likes to have", () => {
  it("are remembered in this browser", () => {
    const kept = storage();
    expect(readExportChoices()).toEqual(USUAL);
    const chosen = { video: "webm", sound: "wav", resolution: 1080 } as const;
    // Neither recording in real time nor leaving out the picture is a habit.
    keepExportChoices({
      ...chosen,
      ...{ kind: "sound", engine: "capture" },
    } as typeof chosen);
    expect(readExportChoices()).toEqual(chosen);
    expect(JSON.parse(kept.get("cliprune:export")!)).toEqual(chosen);
  });

  it("are the usual ones where anything is wrong", () => {
    storage(JSON.stringify({ video: "avi", sound: "m4a", resolution: 480 }));
    expect(readExportChoices()).toEqual({ ...USUAL, sound: "m4a" });
    for (const stored of ["{", "null", "5", "[]"]) {
      storage(stored);
      expect(readExportChoices(), stored).toEqual(USUAL);
    }
    // Some browsers do not let anybody keep anything.
    const refuse = () => {
      throw new Error("Not allowed");
    };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse });
    expect(readExportChoices()).toEqual(USUAL);
    expect(() => keepExportChoices(USUAL)).not.toThrow();
  });

  it("give way to what the length of a clip needs", () => {
    const minutes = (...lengths: number[]) =>
      suited(lengths.map((length) => length * 60));
    expect(minutes(1, 20)).toEqual({});
    expect(minutes(1, 21)).toEqual({ resolution: 720 });
    // As long as a video can be made of one of them, videos are made.
    expect(minutes(1, 90)).toEqual({ resolution: 720 });
    expect(minutes(31, 90)).toEqual({ kind: "sound", resolution: 720 });
    expect(minutes()).toEqual({});
  });

  it("say which file is made", () => {
    const both = { video: "webm", sound: "m4a" } as const;
    expect(formatOf({ ...both, kind: "video" })).toBe("webm");
    expect(formatOf({ ...both, kind: "sound" })).toBe("m4a");
  });
});
