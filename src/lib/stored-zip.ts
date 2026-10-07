import { Zip, ZipPassThrough } from "fflate";
import { ExportSizeLimitError } from "./export-budget";

export const ZIP_CHUNK_BYTES = 1024 * 1024;
export type ZipBlobEntry = { name: string; blob: Blob };

const cancelled = () => new DOMException("Download cancelled", "AbortError");
function checkSignal(signal?: AbortSignal) {
  if (signal?.aborted) throw cancelled();
}

/** Exact size for STORE entries with descriptors and no extra fields/comments. */
export function storedZipSize(entries: ZipBlobEntry[], maxBytes: number) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || maxBytes >= 2 ** 32)
    throw new Error("Invalid ZIP byte limit.");
  if (!entries.length || entries.length > 65535)
    throw new Error("Invalid ZIP entry count.");
  const names = new Set<string>();
  let total = 22;
  for (const { name, blob } of entries) {
    if (names.has(name)) throw new Error("Duplicate ZIP filename.");
    names.add(name);
    const nameBytes = new TextEncoder().encode(name).byteLength;
    if (
      !nameBytes ||
      nameBytes > 65535 ||
      !Number.isSafeInteger(blob.size) ||
      blob.size < 0
    )
      throw new Error("Invalid ZIP entry.");
    total += blob.size + 92 + 2 * nameBytes;
    if (total > maxBytes)
      throw new ExportSizeLimitError(
        maxBytes,
        "This ZIP exceeds the batch size limit. Download completed clips separately or start a smaller batch.",
      );
  }
  return total;
}

function abortableRead(task: Promise<ArrayBuffer>, signal?: AbortSignal) {
  if (!signal) return task;
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const cleanup = () => signal.removeEventListener("abort", abort);
    const abort = () => {
      cleanup();
      reject(cancelled());
    };
    signal.addEventListener("abort", abort, { once: true });
    task.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error) => {
        cleanup();
        reject(error);
      },
    );
    if (signal.aborted) abort();
  });
}

function yieldTask(signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => signal?.removeEventListener("abort", abort);
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, 0);
    const abort = () => {
      clearTimeout(timer);
      cleanup();
      reject(cancelled());
    };
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
  });
}

/**
 * Keep JavaScript reads and CRC work bounded. Original videos and the complete
 * capped archive still occupy Blob storage; this is not streaming to disk.
 */
export async function createStoredZip(
  entries: ZipBlobEntry[],
  maxBytes: number,
  signal?: AbortSignal,
): Promise<Blob> {
  checkSignal(signal);
  const expectedBytes = storedZipSize(entries, maxBytes);
  const parts: Blob[] = [];
  let written = 0;
  let complete = false;
  let failure: Error | undefined;
  const archive = new Zip((error, data, final) => {
    if (error) {
      failure = error;
      return;
    }
    written += data.byteLength;
    if (written > expectedBytes) {
      failure = new Error("ZIP exceeded its checked size.");
      return;
    }
    // fflate emits ArrayBuffer-backed chunks. Preserve the view's offset and
    // length without copying the complete archive into another Uint8Array.
    parts.push(new Blob([data as Uint8Array<ArrayBuffer>]));
    complete ||= final;
  });
  const check = () => {
    checkSignal(signal);
    if (failure) throw failure;
  };
  try {
    for (const { name, blob } of entries) {
      check();
      const file = new ZipPassThrough(name);
      archive.add(file);
      if (!blob.size) file.push(new Uint8Array(), true);
      for (let offset = 0; offset < blob.size; offset += ZIP_CHUNK_BYTES) {
        check();
        const end = Math.min(blob.size, offset + ZIP_CHUNK_BYTES);
        const buffer = await abortableRead(
          blob.slice(offset, end).arrayBuffer(),
          signal,
        );
        check();
        if (buffer.byteLength !== end - offset)
          throw new Error("Unexpected ZIP chunk length.");
        file.push(new Uint8Array(buffer), end === blob.size);
        check();
        // STORE calculates CRC synchronously. Yield a task after every bounded
        // chunk so Cancel works even when Blob reads resolve immediately.
        await yieldTask(signal);
      }
    }
    archive.end();
    check();
    if (!complete || written !== expectedBytes)
      throw new Error("ZIP did not complete at its checked size.");
    return new Blob(parts, { type: "application/zip" });
  } finally {
    archive.terminate();
    parts.length = 0;
  }
}
