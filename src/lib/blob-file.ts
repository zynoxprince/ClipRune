/** One write of an encoder: files are patched here and there at the end. */
export type FileWrite = {
  data: Uint8Array<ArrayBuffer>;
  position: number;
};
type Piece = { start: number; blob: Blob };
/** The device is full, and trying once more in another way does not help. */
export class NoRoomError extends Error {}

/**
 * Collects a file in pieces that live outside of the memory of this page.
 * Browsers move them to the disk when there are many. One buffer would have to
 * stay in memory as a whole, and be copied each time it grows.
 */
export function createBlobFile(
  /** What else helps if there is no room for all of it. */
  advice = "choose 720p, or shorten the clip",
) {
  let pieces: Piece[] = [];

  async function write({ data, position }: FileWrite) {
    if (!data.byteLength) return;
    const end = position + data.byteLength;
    const blob = new Blob([data]);
    // Making a piece never fails, not even without room for it. Reading does.
    await blob
      .slice(-1)
      .arrayBuffer()
      .catch((reason) => {
        // Private windows keep everything in memory.
        throw new NoRoomError(
          `This browser has no room left for a file of this size. Free some space on this device, use a window that is not private, ${advice}.`,
          { cause: reason },
        );
      });
    pieces = [
      ...pieces.flatMap((piece) => outside(piece, position, end)),
      { start: position, blob },
    ].sort((a, b) => a.start - b.start);
  }

  return {
    write,
    /** Where an encoder can send its output, which waits for each write. */
    stream: () => new WritableStream<FileWrite>({ write }),
    finish(type: string) {
      let size = 0;
      for (const { start, blob } of pieces) {
        if (start !== size)
          throw new Error("The browser encoder left out a part of the file.");
        size += blob.size;
      }
      return new Blob(
        pieces.map(({ blob }) => blob),
        { type },
      );
    },
  };
}

/** What is left of a piece when something between two positions replaces it. */
function outside({ start, blob }: Piece, from: number, to: number): Piece[] {
  const end = start + blob.size;
  if (end <= from || start >= to) return [{ start, blob }];
  const left: Piece[] = [];
  if (start < from) left.push({ start, blob: blob.slice(0, from - start) });
  if (end > to) left.push({ start: to, blob: blob.slice(to - start) });
  return left;
}
