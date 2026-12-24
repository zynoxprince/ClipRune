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
  findBrollFile,
  followBrollImages,
  forgetBrollImage,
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
  onPictureChange,
} from "@/lib/picture-registry";
import type { Broll } from "@/lib/types";

/** Reads a picture of a video, or nothing if the browser cannot show it. */
const stillOf = vi.hoisted(() => vi.fn());
vi.mock("@/lib/source-still", () => ({ stillOf }));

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

describe("a picture that cannot be stored", () => {
  it("is there until the page is closed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const full = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementation(() => {
        throw new DOMException("No room.", "QuotaExceededError");
      });
    const before = open;
    await expect(saveBrollImage("one", "p0", file("beach"))).rejects.toThrow(
      "No room.",
    );
    full.mockRestore();
    expect(seen("p0")).toBe("beach");
    // Decoded pictures are big, so it goes like the others do.
    vi.advanceTimersByTime(HOLD_MS);
    expect(open).toBe(before);
    expect(await withoutImage("one", [cutaway("p0")])).toEqual([]);
    const pictures = followBrollImages("one");
    await pictures.at([cutaway("p0")], 1);
    expect(seen("p0")).toBe("beach");
    pictures.release();
    forgetBrollImage("p0");
    expect(await withoutImage("one", [cutaway("p0")])).toHaveLength(1);
  });
});

describe("videos of a project", () => {
  const film = (text: string) => new Blob([text], { type: "video/mp4" });
  const video = (id: string, from = 0): Broll => ({
    ...cutaway(id),
    film: { seconds: 9, ...(from && { from }) },
  });
  const textOf = async (id: string) => (await findBrollFile("one", id))?.text();
  /** What the pictures are from, one after another. */
  const looks = () => stillOf.mock.calls.map(([, time]) => time);
  beforeEach(() => {
    stillOf.mockReset();
    stillOf.mockImplementation(async (media: Blob, time: number) => {
      const name = await media.text();
      return name === "strange"
        ? null
        : { text: async () => `${name} at ${time}` };
    });
  });

  it("are seen as they begin, and can be played", async () => {
    await saveBrollImage("one", "p0", film("waves"), { seconds: 9, from: 2 });
    expect(seen("p0")).toBe("waves at 2");
    expect(await textOf("p0")).toBe("waves");
    expect(await textOf("p1")).toBeUndefined();
    clearPicture("p0");
    const pictures = followBrollImages("one");
    await pictures.at([video("p0", 3)], 1);
    expect(seen("p0")).toBe("waves at 3");
    pictures.release();
  });

  it("are refused if this browser cannot show them", async () => {
    await expect(
      saveBrollImage("one", "p0", film("strange"), { seconds: 9 }),
    ).rejects.toThrow("This browser cannot show this video.");
    expect(getPicture("p0")).toBeUndefined();
    expect(await textOf("p0")).toBeUndefined();
  });

  it("can be played before they are stored, or if that is impossible", async () => {
    const full = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementation(() => {
        throw new DOMException("No room.", "QuotaExceededError");
      });
    // Whoever plays it looks for it as soon as there is something new.
    const found: Promise<string | undefined>[] = [];
    const stop = onPictureChange(() => found.push(textOf("p0")));
    await expect(
      saveBrollImage("one", "p0", film("waves"), { seconds: 9 }),
    ).rejects.toThrow("No room.");
    stop();
    full.mockRestore();
    expect(await Promise.all(found)).toEqual(["waves"]);
    expect(await textOf("p0")).toBe("waves");
    forgetBrollImage("p0");
    expect(await textOf("p0")).toBeUndefined();
    expect(getPicture("p0")).toBeUndefined();
    expect(getBrollThumb("p0")).toBeUndefined();
  });

  it("get another picture when somebody chooses another part", async () => {
    await saveBrollImage("one", "p0", film("waves"), { seconds: 9 });
    await loadBrollThumbs("one", [video("p0")]);
    expect(looks()).toEqual([0]);
    const before = getBrollThumb("p0");
    await loadBrollThumbs("one", [video("p0", 4)]);
    expect(seen("p0")).toBe("waves at 4");
    expect(getBrollThumb("p0")).not.toBe(before);
    await loadBrollThumbs("one", [video("p0", 4)]);
    expect(looks()).toEqual([0, 4]);
    // Far from the playhead, there is only the small one.
    clearPicture("p0");
    const small = getBrollThumb("p0");
    const opened = open;
    await loadBrollThumbs("one", [video("p0", 5)]);
    expect(getBrollThumb("p0")).not.toBe(small);
    expect(getPicture("p0")).toBeUndefined();
    expect(open).toBe(opened);
  });

  it("only get the picture that was asked for last", async () => {
    await saveBrollImage("one", "p0", film("waves"), { seconds: 9 });
    const opened = open;
    await Promise.all(
      [4, 5, 6].map((from) => loadBrollThumbs("one", [video("p0", from)])),
    );
    expect(seen("p0")).toBe("waves at 6");
    expect(looks()).toEqual([0, 6]);
    // One that is still being made is of no use anymore, either.
    let show = () => {};
    stillOf.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          show = () => resolve({ text: async () => "waves at 1" });
        }),
    );
    const first = loadBrollThumbs("one", [video("p0", 1)]);
    await vi.waitFor(() => expect(looks()).toEqual([0, 6, 1]));
    const second = loadBrollThumbs("one", [video("p0", 2)]);
    show();
    await Promise.all([first, second]);
    expect(seen("p0")).toBe("waves at 2");
    expect(open).toBe(opened);
  });

  it("are not looked at where they do not begin anymore", async () => {
    await saveBrollImage("one", "p0", film("waves"), { seconds: 9 });
    clearPicture("p0");
    const pictures = followBrollImages("one");
    const first = pictures.at([video("p0", 1)], 1);
    const second = loadBrollThumbs("one", [video("p0", 2)]);
    await Promise.all([first, second]);
    expect(seen("p0")).toBe("waves at 2");
    expect(looks()).toEqual([0, 2]);
    pictures.release();
  });
});
