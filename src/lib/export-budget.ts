import { fileSize } from "./file-size";

/** What programs can unpack that count positions in a file with 31 bits. */
export const BATCH_ARCHIVE_MAX_BYTES = 2 * 1024 ** 3 - 1;
/** A folder has room for all of them. */
export const BATCH_MAX_CLIPS = 50;
/** The same for a file with only sound. */
export const SOUND_MAX_OUTPUT_BYTES = BATCH_ARCHIVE_MAX_BYTES;
/** Recordings are repaired and converted in memory. */
export const CAPTURE_MAX_OUTPUT_BYTES = 300 * 1024 * 1024;
export const BATCH_SIZE_MESSAGE = `This batch reached its ${fileSize(BATCH_ARCHIVE_MAX_BYTES)} size limit. Download completed clips, close this dialog, then export the remaining clips in a smaller batch.`;

export class ExportSizeLimitError extends Error {
  constructor(
    public readonly limitBytes: number,
    message: string,
  ) {
    super(message);
    this.name = "ExportSizeLimitError";
  }
}

export function boundedExportBytes(
  requested: number | undefined,
  ceiling: number,
) {
  if (
    requested !== undefined &&
    (!Number.isSafeInteger(requested) || requested <= 0)
  )
    throw new Error("Export output limit must be a positive whole byte count.");
  return Math.min(requested ?? ceiling, ceiling);
}

/** Use a local counter during a sequential run, not stale React results. */
export function consumeExportBudget(remaining: number, size: number) {
  if (
    !Number.isSafeInteger(remaining) ||
    remaining < 0 ||
    !Number.isSafeInteger(size) ||
    size <= 0
  )
    throw new Error("The browser produced an invalid export size.");
  if (size > remaining)
    throw new ExportSizeLimitError(remaining, BATCH_SIZE_MESSAGE);
  return remaining - size;
}
