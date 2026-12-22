import "fake-indexeddb/auto";
import { openDB } from "idb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  beginRecording,
  readRecording,
  removeRecording,
  subscribeRecordings,
  unusedRecordings,
} from "../src/lib/recording-store";
import { fakeLocks } from "./helpers/locks";

const about = { kind: "camera", type: "video/webm" } as const;
const piece = (text: string) => new Blob([text], { type: about.type });
const later = (check: () => Promise<boolean>) =>
  vi.waitFor(async () => {
    if (!(await check())) throw new Error("Not yet.");
  });
const count = async (store: "recordings" | "parts") => {
  const database = await openDB("cliprune-recordings", 1);
  try {
    return await database.count(store);
  } finally {
    database.close();
  }
};

let locks: ReturnType<typeof fakeLocks>;
beforeEach(async () => {
  locks = fakeLocks();
  vi.stubGlobal("navigator", { locks });
  // Whoever looks first creates the database.
  await unusedRecordings();
});
afterEach(async () => {
  vi.restoreAllMocks();
  locks.closeTab();
  for (const { id } of await unusedRecordings()) await removeRecording(id);
  vi.unstubAllGlobals();
});

describe("a recording that is being made", () => {
  it("stores every piece at once, and gives them back in their order", async () => {
    const recording = beginRecording({ ...about, script: "Hello" }, 1_000);
    const words = Array.from({ length: 12 }, (_, index) => `${index},`);
    for (const [index, word] of words.entries()) {
      recording.add(piece(word), (index + 1) * 2);
      await later(async () => (await count("parts")) === index + 1);
    }
    expect(recording.isStored()).toBe(true);
    expect(recording.bytes()).toBe(words.join("").length);
    const whole = await recording.read();
    expect(whole.type).toBe("video/webm");
    expect(await whole.text()).toBe(words.join(""));
    // Nobody is offered something that is still being made.
    expect(await unusedRecordings()).toEqual([]);
    await recording.leave();
    const [stored] = await unusedRecordings();
    expect(stored).toMatchObject({ ...about, script: "Hello", seconds: 24 });
    expect(await (await readRecording(stored)).text()).toBe(words.join(""));
  });

  it("is still there when the tab goes down in the middle of it", async () => {
    const recording = beginRecording({ ...about, cameraAt: 0.64 }, 5_000);
    recording.add(piece("one "), 2);
    recording.add(piece("two "), 4);
    await later(async () => (await count("parts")) === 2);
    // The browser gives up what a tab has reserved when it ends.
    locks.closeTab();
    const [found] = await unusedRecordings();
    expect(found).toMatchObject({ seconds: 4, startedAt: 5_000 });
    expect(found.cameraAt).toBe(0.64);
    expect(await (await readRecording(found)).text()).toBe("one two ");
  });

  it("keeps in memory what the disk has no room for", async () => {
    const recording = beginRecording(about, 1_000);
    recording.add(piece("one "), 2);
    await later(async () => (await count("parts")) === 1);
    const put = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementation(() => {
        throw new DOMException("No room.", "QuotaExceededError");
      });
    recording.add(piece("two "), 4);
    recording.add(piece("three "), 6);
    await later(async () => !recording.isStored());
    expect(await (await recording.read()).text()).toBe("one two three ");
    // One bad moment is not the end of it.
    put.mockRestore();
    recording.add(piece("four"), 8);
    await later(async () => (await count("parts")) === 2);
    expect(await (await recording.read()).text()).toBe("one two three four");
    expect(recording.isStored()).toBe(false);
    await recording.remove();
    expect(await count("parts")).toBe(0);
  });

  it("works without any place to store it", async () => {
    vi.spyOn(indexedDB, "open").mockImplementation(() => {
      throw new DOMException("Not here.", "SecurityError");
    });
    const recording = beginRecording(about, 1_000);
    recording.add(piece("one "), 2);
    recording.add(piece("two"), 4);
    expect(await (await recording.read()).text()).toBe("one two");
    expect(recording.isStored()).toBe(false);
    // Neither of them has anything to do, or to complain about.
    await recording.leave();
    await recording.remove();
  });
});

describe("recordings that are in no project yet", () => {
  const made = async (text: string, startedAt: number) => {
    const recording = beginRecording(about, startedAt);
    recording.add(piece(text), 2);
    await recording.leave();
    return recording.about.id;
  };
  it("come with the latest one first, and go away one by one", async () => {
    const first = await made("first", 1_000);
    const second = await made("second", 2_000);
    const heard = vi.fn();
    const stop = subscribeRecordings(heard);
    const list = await unusedRecordings();
    expect(list.map(({ id }) => id)).toEqual([second, first]);
    await removeRecording(second);
    expect(heard).toHaveBeenCalledOnce();
    expect((await unusedRecordings()).map(({ id }) => id)).toEqual([first]);
    expect(await count("parts")).toBe(1);
    stop();
    await removeRecording(first);
    expect(heard).toHaveBeenCalledOnce();
  });
  it("are found in browsers that cannot reserve anything", async () => {
    vi.stubGlobal("navigator", {});
    await made("alone", 1_000);
    expect(await unusedRecordings()).toHaveLength(1);
  });
  it("are none where nothing can be stored at all", async () => {
    const database = globalThis.indexedDB;
    vi.stubGlobal("indexedDB", undefined);
    expect(await unusedRecordings()).toEqual([]);
    vi.stubGlobal("indexedDB", database);
  });
});
