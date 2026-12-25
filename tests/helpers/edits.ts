import {
  boxAt,
  boxesIn,
  boxesOf,
  makeBox,
  nameAt,
  u32,
  type Box,
} from "../../src/lib/mp4-boxes";

/**
 * For how many seconds something is played, and from which second of the track
 * on. Without the latter, there is nothing to see or to hear meanwhile.
 */
export type Part = readonly [seconds: number, from?: number];

/**
 * The same movie, but only some parts of it are played, one after the other.
 * Everything else stays in the file, as with programs that cut like this.
 */
export async function withEdits(
  file: Blob,
  edits: { vide?: readonly Part[]; soun?: readonly Part[] },
): Promise<Blob> {
  const index = (await boxesOf(file)).at(-1);
  if (index?.type !== "moov")
    throw new Error("What a movie says about itself has to be at its end.");
  const bytes = new Uint8Array(await file.slice(index.start).arrayBuffer());
  const view = new DataView(bytes.buffer);
  const movie = { ...index, body: index.body - index.start, end: bytes.length };
  const contentOf = ({ start, end }: Box) => bytes.subarray(start, end);
  const headerIn = (box: Box, ...path: string[]) => {
    const header = boxAt(view, box, ...path);
    if (!header || view.getUint8(header.body))
      throw new Error(`A usual ${path.at(-1)} was expected.`);
    return header.body;
  };
  const film = headerIn(movie, "mvhd");
  const scale = view.getUint32(film + 12);

  const parts = boxesIn(view, movie).map((box) => {
    const handler = boxAt(view, box, "mdia", "hdlr");
    const kind = handler && nameAt(view, handler.body + 8);
    const wanted = edits[kind as keyof typeof edits];
    if (!wanted) return contentOf(box);
    const own = view.getUint32(headerIn(box, "mdia", "mdhd") + 12);
    // Encoders need a while before the first moment that counts.
    const before = boxAt(view, box, "edts", "elst");
    const first = before ? view.getInt32(before.body + 12) : 0;
    const rows = wanted.map(([seconds, from]) =>
      u32(
        Math.round(seconds * scale),
        from === undefined ? 2 ** 32 - 1 : Math.round(from * own) + first,
        1 << 16,
      ),
    );
    const length = wanted.reduce((sum, [seconds]) => sum + seconds, 0);
    view.setUint32(headerIn(box, "tkhd") + 20, Math.round(length * scale));
    const list = makeBox("elst", u32(0, rows.length), ...rows);
    const inner = boxesIn(view, box).flatMap((part) => {
      if (part.type === "edts") return [];
      const content = contentOf(part);
      return part.type === "mdia" ? [makeBox("edts", list), content] : content;
    });
    return makeBox("trak", ...inner.map((part) => Uint8Array.from(part)));
  });
  const lengths = boxesIn(view, movie).flatMap((box) =>
    box.type === "trak" ? [view.getUint32(headerIn(box, "tkhd") + 20)] : [],
  );
  view.setUint32(film + 16, Math.max(...lengths));
  return new Blob([file.slice(0, index.start), makeBox("moov", ...parts)], {
    type: file.type,
  });
}
