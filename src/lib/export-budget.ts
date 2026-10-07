/** A limit on retained batch output and its ZIP, not total browser memory. */
export const BATCH_ARCHIVE_MAX_BYTES = 200 * 1024 * 1024;
export const CAPTURE_MAX_OUTPUT_BYTES = 300 * 1024 * 1024;
export const BATCH_SIZE_MESSAGE =
  "This batch reached its 200 MiB size limit. Download completed clips, close this dialog, then export the remaining clips in a smaller batch.";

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
