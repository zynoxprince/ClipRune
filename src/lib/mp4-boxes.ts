/** A part of an MP4 file: where it begins, where its content does, its end. */
export type Box = { type: string; start: number; body: number; end: number };

/** Even the index of a whole day is smaller. */
const MAX_INDEX_BYTES = 64 * 1024 * 1024;

/** Those that are in no other one. Only their heads are read. */
async function* outerBoxes(file: Blob): AsyncGenerator<Box> {
  for (let start = 0; start < file.size;) {
    const head = await file.slice(start, start + 16).arrayBuffer();
    const box = readBox(new DataView(head), 0, file.size - start);
    yield { ...box, start, body: start + box.body, end: start + box.end };
    start += box.end;
  }
}
/** All of these. */
export async function boxesOf(file: Blob): Promise<Box[]> {
  const boxes: Box[] = [];
  for await (const box of outerBoxes(file)) boxes.push(box);
  return boxes;
}
/** What a movie says about everything that is in it, if it says anything. */
export async function movieOf(
  file: Blob,
): Promise<{ view: DataView; movie: Box } | undefined> {
  for await (const { type, start, body, end } of outerBoxes(file)) {
    if (type !== "moov") continue;
    if (end - start > MAX_INDEX_BYTES) return;
    return {
      view: new DataView(await file.slice(start, end).arrayBuffer()),
      movie: { type, start: 0, body: body - start, end: end - start },
    };
  }
}
/**
 * Whether a movie lists what is in it bit by bit, as browsers write it while
 * they record. Nothing at its beginning says how long it gets then.
 */
export async function isFragmented(file: Blob): Promise<boolean> {
  const found = await movieOf(file);
  return !!found && !!boxAt(found.view, found.movie, "mvex");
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
  return { type: nameAt(view, start + 4), start, body: start + head, end };
}
/** Everything in these files has a name of four letters. */
export const nameAt = (view: DataView, at: number): string =>
  String.fromCharCode(
    ...[0, 1, 2, 3].map((offset) => view.getUint8(at + offset)),
  );

/** Those inside of another one. */
export function boxesIn(
  view: DataView,
  { body, end }: Pick<Box, "body" | "end">,
): Box[] {
  const boxes: Box[] = [];
  // QuickTime ends some lists with four zeros.
  for (let at = body; at + 8 <= end; at = boxes.at(-1)!.end)
    boxes.push(readBox(view, at, end));
  return boxes;
}
/** One of them, by the names of all on the way to it. */
export const boxAt = (
  view: DataView,
  box: Box | undefined,
  ...path: string[]
): Box | undefined =>
  path.reduce<Box | undefined>(
    (outer, name) =>
      outer && boxesIn(view, outer).find(({ type }) => type === name),
    box,
  );

/** Boxes on the way from the index of a movie to its tables. */
const CONTAINERS = new Set(["trak", "mdia", "minf", "stbl"]);
/** Says where the samples of one track are. */
type Table = { at: number; wide: boolean; count: number };
function chunkTables(view: DataView, box: Pick<Box, "body" | "end">): Table[] {
  return boxesIn(view, box).flatMap((inner) => {
    const { type, body, end } = inner;
    if (CONTAINERS.has(type)) return chunkTables(view, inner);
    if (type !== "stco" && type !== "co64") return [];
    const wide = type === "co64";
    const count = view.getUint32(body + 4);
    if (body + 8 + count * (wide ? 8 : 4) !== end)
      throw new Error("This table is not whole.");
    return [{ at: body + 8, wide, count }];
  });
}
/**
 * Tells the index of a movie that all of its samples have moved by the size of
 * what goes in front of them. Nothing changes if that is not possible.
 */
export function shiftChunks(
  view: DataView,
  index: Pick<Box, "body" | "end">,
  media: Pick<Box, "body" | "end">,
  by: number,
): boolean {
  const tables = chunkTables(view, index);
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

export type Bytes = Uint8Array<ArrayBuffer>;
type Piece = ArrayLike<number>;
/** Several pieces in one, one after the other. */
export function joined(...pieces: readonly Piece[]): Bytes {
  const all = new Uint8Array(
    pieces.reduce((sum, { length }) => sum + length, 0),
  );
  let at = 0;
  for (const piece of pieces) {
    all.set(piece, at);
    at += piece.length;
  }
  return all;
}
/** Numbers as files have them: the largest part of each comes first. */
export const u16 = (...values: number[]) =>
  values.flatMap((value) => [(value >>> 8) & 255, value & 255]);
export const u32 = (...values: number[]) =>
  values.flatMap((value) => [...u16(value >>> 16), ...u16(value)]);
export const ascii = (text: string) =>
  [...text].map((letter) => letter.charCodeAt(0));
export function makeBox(type: string, ...content: readonly Piece[]): Bytes {
  const size = content.reduce((sum, { length }) => sum + length, 8);
  return joined(u32(size), ascii(type), ...content);
}
