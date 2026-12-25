import { afterEach, describe, expect, it, vi } from "vitest";
import { createBlobFile, NoRoomError } from "../src/lib/blob-file";

const bytes = (...values: number[]) => new Uint8Array(values);
const contents = async (blob: Blob) => [
  ...new Uint8Array(await blob.arrayBuffer()),
];

afterEach(() => vi.restoreAllMocks());

describe("a file made of pieces", () => {
  it("puts pieces in order, whenever they were written", async () => {
    const file = createBlobFile();
    await file.write({ data: bytes(5, 6), position: 4 });
    await file.write({ data: bytes(1, 2, 3, 4), position: 0 });
    const blob = file.finish("video/mp4");
    expect(blob.type).toBe("video/mp4");
    expect(await contents(blob)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("lets later writes replace parts of earlier ones", async () => {
    const file = createBlobFile();
    await file.write({ data: bytes(1, 2, 3, 4), position: 0 });
    await file.write({ data: bytes(5, 6, 7, 8), position: 4 });
    // Inside of one piece, as encoders patch the size of the media data.
    await file.write({ data: bytes(20), position: 1 });
    // Across the seam of two pieces.
    await file.write({ data: bytes(40, 50), position: 3 });
    // The same place once more.
    await file.write({ data: bytes(21), position: 1 });
    expect(await contents(file.finish("video/webm"))).toEqual([
      1, 21, 3, 40, 50, 6, 7, 8,
    ]);
  });

  it("matches a plain buffer after many random writes", async () => {
    let seed = 7;
    const random = (limit: number) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % limit;
    };
    const expected = new Uint8Array(400).fill(255);
    const file = createBlobFile();
    await file.write({ data: expected.slice(), position: 0 });
    for (let i = 0; i < 200; i++) {
      const position = random(390);
      const data = bytes(...Array.from({ length: 1 + random(10) }, () => i));
      expected.set(data, position);
      await file.write({ data, position });
    }
    expect(await contents(file.finish(""))).toEqual([...expected]);
  });

  it("refuses to finish a file with a gap", async () => {
    const file = createBlobFile();
    await file.write({ data: bytes(1, 2), position: 0 });
    await file.write({ data: bytes(4), position: 3 });
    expect(() => file.finish("video/mp4")).toThrow("left out a part");
  });

  it("is empty when nothing was written", async () => {
    const file = createBlobFile();
    await file.write({ data: bytes(), position: 0 });
    expect(file.finish("video/mp4").size).toBe(0);
  });

  it("keeps what was written when the buffer is used again", async () => {
    const file = createBlobFile();
    const data = bytes(1, 2, 3);
    await file.write({ data, position: 0 });
    data.fill(9);
    expect(await contents(file.finish(""))).toEqual([1, 2, 3]);
  });

  it("says so as soon as the browser has no room for a piece", async () => {
    const file = createBlobFile("or be brief");
    const writer = file.stream().getWriter();
    await writer.write({ data: bytes(1), position: 0 });
    vi.spyOn(Blob.prototype, "arrayBuffer").mockRejectedValue(
      new DOMException("The file could not be read.", "NotReadableError"),
    );
    await expect(writer.write({ data: bytes(2), position: 1 })).rejects.toThrow(
      "no room left for a file of this size. Free some space on this device, use a window that is not private, or be brief.",
    );
    // Whoever would try it in another way has no more room for that.
    await expect(
      createBlobFile().write({ data: bytes(1), position: 0 }),
    ).rejects.toThrow(NoRoomError);
    // An encoder that goes on anyway cannot finish without that part.
    await expect(writer.close()).rejects.toThrow();
  });
});
