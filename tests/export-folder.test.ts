import { afterEach, describe, expect, it, vi } from "vitest";
import { canPickFolder, pickFolder, saveInto } from "@/lib/export-folder";

const fail = (name: string) => new DOMException("No.", name);
/** Behaves like a folder on a disk, as far as saving files needs it. */
function folderOf(names: string[], problem?: { on: string; name: string }) {
  const files = new Map<string, Blob>(names.map((name) => [name, new Blob()]));
  const step = (on: string) => {
    if (problem?.on === on) throw fail(problem.name);
  };
  const folder = {
    async getFileHandle(name: string, options?: { create?: boolean }) {
      step("open");
      if (!files.has(name) && !options?.create) throw fail("NotFoundError");
      if (!files.has(name)) files.set(name, new Blob());
      return {
        async createWritable() {
          step("create");
          let written = new Blob();
          return {
            async write(blob: Blob) {
              step("write");
              written = blob;
            },
            async close() {
              files.set(name, written);
            },
            async abort() {},
          };
        },
      };
    },
    async removeEntry(name: string) {
      files.delete(name);
    },
  };
  return { files, folder: folder as unknown as FileSystemDirectoryHandle };
}
const video = new Blob(["video"]);

describe("saving into a folder", () => {
  it("never replaces what is there", async () => {
    const { files, folder } = folderOf(["Clip 1x1.mp4", "Clip 1x1 (2).mp4"]);
    expect(await saveInto(folder, "Other.mp4", video)).toBe("Other.mp4");
    expect(await saveInto(folder, "Clip 1x1.mp4", video)).toBe(
      "Clip 1x1 (3).mp4",
    );
    expect(files.get("Clip 1x1.mp4")!.size).toBe(0);
    expect(await files.get("Clip 1x1 (3).mp4")!.text()).toBe("video");
  });

  it("leaves no half of a file behind, and says what is wrong", async () => {
    const full = folderOf([], { on: "write", name: "QuotaExceededError" });
    await expect(saveInto(full.folder, "Clip.mp4", video)).rejects.toThrow(
      "no room left",
    );
    expect([...full.files.keys()]).toEqual([]);

    const locked = folderOf(["Clip.mp4"], {
      on: "create",
      name: "NotAllowedError",
    });
    await expect(saveInto(locked.folder, "Clip.mp4", video)).rejects.toThrow(
      "Pick it again",
    );
    expect([...locked.files.keys()]).toEqual(["Clip.mp4"]);

    const closed = folderOf([], { on: "open", name: "NotAllowedError" });
    await expect(saveInto(closed.folder, "Clip.mp4", video)).rejects.toThrow(
      "Pick it again",
    );
  });
});

describe("picking a folder", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is only offered where browsers can do it", () => {
    expect(canPickFolder()).toBe(false);
    vi.stubGlobal("showDirectoryPicker", async () => folderOf([]).folder);
    expect(canPickFolder()).toBe(true);
  });

  it("can be called off, but not fail silently", async () => {
    const { folder } = folderOf([]);
    vi.stubGlobal("showDirectoryPicker", async () => folder);
    expect(await pickFolder()).toBe(folder);
    vi.stubGlobal("showDirectoryPicker", () =>
      Promise.reject(fail("AbortError")),
    );
    expect(await pickFolder()).toBeUndefined();
    vi.stubGlobal("showDirectoryPicker", () =>
      Promise.reject(fail("SecurityError")),
    );
    await expect(pickFolder()).rejects.toThrow("Pick another");
  });
});
