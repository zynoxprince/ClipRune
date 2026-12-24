import { boxesOf, shiftChunks } from "./mp4-boxes";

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
    const boxes = await boxesOf(file);
    const media = boxes.find(({ type }) => type === "mdat");
    const index = boxes.find(({ type }) => type === "moov");
    if (!media || !index || index.start < media.start) return file;
    const size = index.end - index.start;
    if (size > MAX_INDEX_BYTES) return file;
    const bytes = await file.slice(index.start, index.end).arrayBuffer();
    const inside = { body: index.body - index.start, end: size };
    if (!shiftChunks(new DataView(bytes), inside, media, size)) return file;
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
