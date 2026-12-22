type Box = { type: string; start: number; body: number; end: number };
/** Says where the samples of one track are. */
type Table = { at: number; wide: boolean; count: number };

/** Boxes on the way from the index of a movie to its tables. */
const CONTAINERS = new Set(["trak", "mdia", "minf", "stbl"]);
/** Half an hour needs about one megabyte. */
const MAX_INDEX_BYTES = 64 * 1024 * 1024;

/**
 * Moves the index of an MP4 in front of its picture and sound. Players can
 * then start before they have all of it, and some apps refuse other files.
 * Encoders only know the index at the end. The video itself is not copied, a
 * Blob just refers to it. Files with another structure stay as they are.
 */
export async function fastStart(file: Blob): Promise<Blob> {
  try {
    const boxes = await topLevel(file);
    const media = boxes.find(({ type }) => type === "mdat");
    const index = boxes.find(({ type }) => type === "moov");
    if (!media || !index || index.start < media.start) return file;
    const size = index.end - index.start;
    if (size > MAX_INDEX_BYTES) return file;
    const bytes = await file.slice(index.start, index.end).arrayBuffer();
    const view = new DataView(bytes);
    const tables = chunkTables(view, index.body - index.start, size);
    if (!shiftChunks(view, tables, media, size)) return file;
    return new Blob(
      [
        file.slice(0, media.start),
        bytes,
        file.slice(media.start, index.start),
        file.slice(index.end),
      ],
      { type: file.type },
    );
  } catch {
    return file;
  }
}

async function topLevel(file: Blob): Promise<Box[]> {
  const boxes: Box[] = [];
  let start = 0;
  while (start < file.size) {
    const head = await file.slice(start, start + 16).arrayBuffer();
    const box = readBox(new DataView(head), 0, file.size - start);
    boxes.push({ ...box, start, body: start + box.body, end: start + box.end });
    start += box.end;
  }
  return boxes;
}

function readBox(view: DataView, start: number, limit: number): Box {
  let size = view.getUint32(start);
  let head = 8;
  if (size === 1) {
    size = Number(view.getBigUint64(start + 8));
    head = 16;
  } else if (size === 0) size = limit - start;
  const end = start + size;
  if (size < head || end > limit) throw new Error("This box is not whole.");
  const type = String.fromCharCode(
    ...[4, 5, 6, 7].map((offset) => view.getUint8(start + offset)),
  );
  return { type, start, body: start + head, end };
}

function chunkTables(view: DataView, from: number, to: number): Table[] {
  const tables: Table[] = [];
  let at = from;
  while (at < to) {
    const { type, body, end } = readBox(view, at, to);
    if (CONTAINERS.has(type)) tables.push(...chunkTables(view, body, end));
    if (type === "stco" || type === "co64") {
      const wide = type === "co64";
      const count = view.getUint32(body + 4);
      if (body + 8 + count * (wide ? 8 : 4) !== end)
        throw new Error("This table is not whole.");
      tables.push({ at: body + 8, wide, count });
    }
    at = end;
  }
  return tables;
}

/** Every chunk of samples moves by the size of what goes in front of it. */
function shiftChunks(view: DataView, tables: Table[], media: Box, by: number) {
  const read = ({ at, wide }: Table, index: number) =>
    wide
      ? Number(view.getBigUint64(at + index * 8))
      : view.getUint32(at + index * 4);
  const each = (visit: (table: Table, index: number) => boolean) =>
    tables.every((table) => {
      for (let i = 0; i < table.count; i++) if (!visit(table, i)) return false;
      return true;
    });
  // All of it has to fit before anything changes.
  const possible = each((table, index) => {
    const place = read(table, index);
    const fits = table.wide || place + by < 2 ** 32;
    return fits && place >= media.body && place <= media.end;
  });
  return (
    possible &&
    each((table, index) => {
      const place = read(table, index) + by;
      if (table.wide) view.setBigUint64(table.at + index * 8, BigInt(place));
      else view.setUint32(table.at + index * 4, place);
      return true;
    })
  );
}
