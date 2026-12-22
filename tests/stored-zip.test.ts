import { afterEach, describe, expect, it, vi } from "vitest";
import { unzipSync } from "fflate";
import {
  createStoredZip,
  storedZipSize,
  ZIP_CHUNK_BYTES,
  type ZipBlobEntry,
} from "../src/lib/stored-zip";

const LIMIT = 10 * 1024 * 1024;
const entry = (name: string, text: string): ZipBlobEntry => ({
  name,
  blob: new Blob([text]),
});

afterEach(() => vi.unstubAllGlobals());

describe("bounded ZIP packaging", () => {
  it("counts UTF-8 names, empty entries and all headers exactly, with independently verified contents", async () => {
    const entries = [
      entry("manifest.json", '{"clips":[]}'),
      entry("日本語.webm", "video"),
      entry("日本語.srt", "caption"),
      entry("empty", ""),
    ];
    const expected = entries.reduce(
      (n, item) => n + item.blob.size + 92 + 2 * Buffer.byteLength(item.name),
      22,
    );
    expect(storedZipSize(entries, expected)).toBe(expected);
    const result = await createStoredZip(entries, expected);
    expect(result.size).toBe(expected);
    const files = unzipSync(new Uint8Array(await result.arrayBuffer()));
    for (const item of entries)
      expect(files[item.name]).toEqual(
        new Uint8Array(await item.blob.arrayBuffer()),
      );
    await expect(createStoredZip(entries, expected - 1)).rejects.toThrow(
      "size limit",
    );
  });

  it.each(["video.webm", "video.srt", "manifest.json"])(
    "rejects oversized %s before reading any payload",
    async (largeName) => {
      const read = vi.fn(() => {
        throw new Error("must not read");
      });
      const entries = ["video.webm", "video.srt", "manifest.json"].map(
        (name) => ({
          name,
          blob: {
            size: name === largeName ? LIMIT : 1,
            slice: read,
          } as unknown as Blob,
        }),
      );
      await expect(createStoredZip(entries, LIMIT)).rejects.toThrow(
        "size limit",
      );
      expect(read).not.toHaveBeenCalled();
    },
  );

  it("reads a binary file only in bounded slices and preserves every byte", async () => {
    const data = Uint8Array.from(
      { length: ZIP_CHUNK_BYTES * 3 + 177 },
      (_, i) => (i * 31) % 256,
    );
    const blob = new Blob([data]);
    const read = vi
      .spyOn(blob, "arrayBuffer")
      .mockRejectedValue(new Error("whole-file read"));
    const slice = vi.spyOn(blob, "slice");
    const result = await createStoredZip([{ name: "video.webm", blob }], LIMIT);
    expect(read).not.toHaveBeenCalled();
    expect(slice).toHaveBeenCalledTimes(4);
    for (const [start, end] of slice.mock.calls)
      expect(end! - start!).toBeLessThanOrEqual(ZIP_CHUNK_BYTES);
    expect(
      Buffer.from(
        unzipSync(new Uint8Array(await result.arrayBuffer()))["video.webm"],
      ).equals(Buffer.from(data)),
    ).toBe(true);
  });

  it("refers to its files instead of copying them", async () => {
    const made: BlobPart[][] = [];
    const video = new Blob([new Uint8Array(ZIP_CHUNK_BYTES * 2 + 5).fill(7)]);
    const captions = new Blob(["captions"]);
    vi.stubGlobal(
      "Blob",
      class extends Blob {
        constructor(parts: BlobPart[] = [], options?: BlobPropertyBag) {
          super(parts, options);
          made.push([...parts]);
        }
      },
    );
    const archive = await createStoredZip(
      [
        { name: "video.webm", blob: video },
        { name: "empty", blob: new Blob() },
        { name: "video.srt", blob: captions },
      ],
      LIMIT,
    );
    const parts = made.at(-1)!;
    expect(parts).toContain(video);
    expect(parts).toContain(captions);
    // Everything else is only names, sizes and checksums.
    const others = parts.filter((part) => part !== video && part !== captions);
    expect(
      others.reduce((sum, part) => sum + (part as Blob).size, 0),
    ).toBeLessThan(400);
    const files = unzipSync(new Uint8Array(await archive.arrayBuffer()));
    expect(Object.keys(files)).toEqual(["video.webm", "empty", "video.srt"]);
    expect(files["video.webm"].every((value) => value === 7)).toBe(true);
    expect(files["video.webm"]).toHaveLength(video.size);
  });

  it("cancels a pending slice read promptly and ignores its late completion", async () => {
    const controller = new AbortController();
    let finish!: (data: ArrayBuffer) => void;
    const read = vi.fn(
      () =>
        new Promise<ArrayBuffer>((resolve) => {
          finish = resolve;
        }),
    );
    const laterRead = vi.fn();
    const entries = [
      {
        name: "pending",
        blob: {
          size: 1,
          slice: () => ({ arrayBuffer: read }),
        } as unknown as Blob,
      },
      { name: "later", blob: { size: 1, slice: laterRead } as unknown as Blob },
    ];
    const result = createStoredZip(entries, LIMIT, controller.signal);
    expect(read).toHaveBeenCalledOnce();
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    finish(new ArrayBuffer(1));
    await Promise.resolve();
    expect(laterRead).not.toHaveBeenCalled();
  });

  it("yields for cancellation between immediately resolved slices", async () => {
    const controller = new AbortController();
    let reads = 0;
    const source = {
      size: ZIP_CHUNK_BYTES * 4,
      slice(start: number, end: number) {
        if (++reads === 1) setTimeout(() => controller.abort(), 0);
        return { arrayBuffer: async () => new ArrayBuffer(end - start) };
      },
    } as unknown as Blob;
    await expect(
      createStoredZip(
        [{ name: "many", blob: source }],
        LIMIT,
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(reads).toBe(1);
  });

  it("does not touch payloads when already aborted and permits retry after read failure", async () => {
    const controller = new AbortController();
    controller.abort();
    const source = new Blob(["ready"]);
    const slice = vi.spyOn(source, "slice");
    await expect(
      createStoredZip(
        [{ name: "ready", blob: source }],
        LIMIT,
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(slice).not.toHaveBeenCalled();
    slice.mockImplementationOnce(
      () =>
        ({
          arrayBuffer: async () => {
            throw new Error("read failed");
          },
        }) as unknown as Blob,
    );
    await expect(
      createStoredZip([{ name: "ready", blob: source }], LIMIT),
    ).rejects.toThrow("read failed");
    expect(await source.text()).toBe("ready");
    expect(
      (await createStoredZip([{ name: "ready", blob: source }], LIMIT)).size,
    ).toBeGreaterThan(source.size);
  });

  it("rejects duplicate names and unexpected slice lengths", async () => {
    await expect(
      createStoredZip([entry("same", "a"), entry("same", "b")], LIMIT),
    ).rejects.toThrow("Duplicate");
    const blob = {
      size: 1,
      slice: () => ({ arrayBuffer: async () => new ArrayBuffer(2) }),
    } as unknown as Blob;
    await expect(
      createStoredZip([{ name: "bad", blob }], LIMIT),
    ).rejects.toThrow("chunk length");
  });
});
