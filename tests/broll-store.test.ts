import "fake-indexeddb/auto";
import { openDB } from "idb";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  deleteProjectBrollImages,
  followBrollImages,
  getBrollThumb,
  loadBrollThumbs,
  pruneBrollImages,
  saveBrollImage,
  withoutImage,
} from "@/lib/broll-store";
import {
  clearPicture,
  getPicture,
  HOLD_MS,
  isMissing,
} from "@/lib/picture-registry";
import type { Broll } from "@/lib/types";

const cutaway = (id: string, start = 0): Broll => ({
  id,
  start,
  end: start + 3,
  prompt: id,
});
const file = (text: string) => new Blob([text], { type: "image/png" });
/** What a decoded picture was made of, and how many are open. */
let open = 0;
let decoded: string[] = [];
const seen = (id: string) =>
  (getPicture(id) as unknown as { text: string } | undefined)?.text;

beforeAll(() => {
  vi.stubGlobal("createImageBitmap", async (blob: Blob) => {
    const text = await blob.text();
    if (text === "broken") throw new Error("Not a picture.");
    decoded.push(text);
    open++;
    return { width: 40, height: 20, text, close: () => open-- };
  });
  vi.stubGlobal("document", {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: () => undefined }),
    }),
  });
});
beforeEach(() => {
  decoded = [];
});
afterEach(async () => {
  vi.useRealTimers();
  for (const project of ["one", "copy"])
    await deleteProjectBrollImages(project);
  for (let index = 0; index < 12; index++) clearPicture(`p${index}`);
});

describe("pictures of a project", () => {
  it("are there again after the page was closed", async () => {
    await saveBrollImage("one", "p0", file("beach"));
    expect(seen("p0")).toBe("beach");
    clearPicture("p0");
    const pictures = followBrollImages("one");
    await pictures.at([cutaway("p0")], 1);
    expect(seen("p0")).toBe("beach");
    // Now it can be drawn at once.
    expect(pictures.at([cutaway("p0")], 1)).toBeUndefined();
    pictures.release();
  });

  it("never replace a good picture with a broken one", async () => {
    await saveBrollImage("one", "p0", file("beach"));
    await expect(saveBrollImage("one", "p0", file("broken"))).rejects.toThrow();
    expect(seen("p0")).toBe("beach");
  });

  it("are called missing when they are on another device", async () => {
    await saveBrollImage("one", "p0", file("beach"));
    clearPicture("p0");
    const items = [cutaway("p0"), cutaway("p1", 5)];
    expect(await withoutImage("one", items)).toEqual([items[1]]);
    const pictures = followBrollImages("one");
    await pictures.at(items, 6);
    expect(isMissing("p1")).toBe(true);
    // Nothing to wait for: the video is shown.
    expect(pictures.at(items, 6)).toBeUndefined();
    pictures.release();
  });

  it("come along when a backup is restored as a new project", async () => {
    await saveBrollImage("one", "p0", file("beach"));
    clearPicture("p0");
    const pictures = followBrollImages("copy");
    await pictures.at([cutaway("p0")], 1);
    expect(seen("p0")).toBe("beach");
    pictures.release();
    await deleteProjectBrollImages("one");
    clearPicture("p0");
    expect(await withoutImage("copy", [cutaway("p0")])).toEqual([]);
  });

  it("are only decoded around the playhead", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const items = Array.from({ length: 12 }, (_, index) =>
      cutaway(`p${index}`, index * 10),
    );
    for (const { id } of items) {
      await saveBrollImage("one", id, file(id));
      clearPicture(id);
    }
    decoded = [];
    const before = open;
    const pictures = followBrollImages("one");
    await pictures.at(items, 1);
    expect(decoded).toEqual(["p0", "p1", "p2", "p3", "p4", "p5"]);
    await pictures.at(items, 111);
    expect(seen("p11")).toBe("p11");
    vi.advanceTimersByTime(HOLD_MS);
    expect(open - before).toBeLessThanOrEqual(6);
    pictures.release();
    vi.advanceTimersByTime(HOLD_MS);
    expect(open).toBe(before);
  });

  it("have small copies for lists, which are made once", async () => {
    // Stored when the page was open the last time.
    const database = await openDB("cliprune-broll");
    await database.put("images", file("stored"), "one/p7");
    database.close();
    const items = [cutaway("p7"), cutaway("p9")];
    await Promise.all([
      loadBrollThumbs("one", items),
      loadBrollThumbs("one", items),
    ]);
    expect(decoded).toEqual(["stored"]);
    expect(open).toBe(0);
    expect(getBrollThumb("p7")).toBeDefined();
    expect(getPicture("p7")).toBeUndefined();
    expect(isMissing("p9")).toBe(true);
  });

  it("go when nothing can bring them back", async () => {
    for (const id of ["p0", "p1"]) await saveBrollImage("one", id, file(id));
    await saveBrollImage("copy", "p2", file("other"));
    await pruneBrollImages("one", [cutaway("p1")]);
    const all = ["p0", "p1", "p2"].map((id) => cutaway(id));
    for (const { id } of all) clearPicture(id);
    expect(await withoutImage("one", all)).toEqual([all[0]]);
  });
});
