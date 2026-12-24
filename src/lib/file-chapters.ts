import { usableMarks, type Mark } from "./chapters";
import type { SoundFormat } from "./export-settings";
import { mp3Chapters, withMp3Chapters } from "./mp3-chapters";
import { mp4Chapters, withMp4Chapters } from "./mp4-chapters";

/** What is in the first bytes of files that can have chapters. */
const TAG = /^ID3/;
const MOVIE = /^.{4}(?:ftyp|moov|mdat|wide|free|skip)/s;

/**
 * The chapters that a recording brings along, as podcasts have them, or streams
 * in which somebody has marked a moment.
 */
export async function chaptersInFile(
  file: Blob,
  duration: number,
): Promise<Mark[]> {
  try {
    const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    const kind = String.fromCharCode(...head);
    const read = TAG.test(kind)
      ? mp3Chapters
      : MOVIE.test(kind)
        ? mp4Chapters
        : undefined;
    const marks = read ? usableMarks(await read(file), duration) : [];
    // A single one is only another name for all of it.
    return marks.length > 1 ? marks : [];
  } catch {
    // Broken or strange ones are no reason to refuse a recording.
    return [];
  }
}

/** The same sound with these chapters in its file, if it can have any. */
export async function withChapters(
  file: Blob,
  format: SoundFormat,
  marks: readonly Mark[],
  seconds: number,
): Promise<Blob> {
  if (marks.length < 2 || format === "wav") return file;
  const add = format === "mp3" ? withMp3Chapters : withMp4Chapters;
  // Hours of work should not end with this.
  return add(file, marks, seconds).catch(() => file);
}
