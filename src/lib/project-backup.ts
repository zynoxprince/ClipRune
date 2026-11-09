import { projectSchema } from "./project-schema";
import type { Project } from "./types";

/** One shared byte limit for accepted metadata, backup creation, and restore. */
export const MAX_PROJECT_BACKUP_BYTES = 20_000_000;

const encoder = new TextEncoder();
const subtreeBytes = new WeakMap<object, number>();
const keyBytes = new Map<string, number>();

function stringBytes(value: string): number {
  // JSON escapes control characters and lone surrogates before UTF-8 encoding.
  return encoder.encode(JSON.stringify(value)).byteLength;
}

function encodedBytes(value: unknown): number {
  if (value === null) return 4;
  switch (typeof value) {
    case "string":
      return stringBytes(value);
    case "number":
      return JSON.stringify(value).length;
    case "boolean":
      return value ? 4 : 5;
    case "object": {
      const cached = subtreeBytes.get(value);
      if (cached !== undefined) return cached;
      let size = 2;
      let entries = 0;
      if (Array.isArray(value)) {
        for (const item of value) {
          // JSON.stringify encodes an undefined array entry as null.
          size += item === undefined ? 4 : encodedBytes(item);
          entries++;
        }
      } else {
        for (const [key, item] of Object.entries(value)) {
          if (item === undefined) continue;
          let nameSize = keyBytes.get(key);
          if (nameSize === undefined) {
            nameSize = stringBytes(key);
            keyBytes.set(key, nameSize);
          }
          size += nameSize + 1 + encodedBytes(item);
          entries++;
        }
      }
      size += Math.max(0, entries - 1);
      subtreeBytes.set(value, size);
      return size;
    }
    default:
      throw new Error("Project data contains an unsupported value.");
  }
}

/**
 * Exact UTF-8 size of compact project JSON. Projects must be updated immutably,
 * as in the editor: a changed cue/run/array must receive a new object reference.
 * Unchanged histories are read once, rather than serialized on each keystroke.
 * Schema validation happens at import/export boundaries, not in this hot path.
 */
export function encodedProjectBytes(project: Project): number {
  return encodedBytes(project);
}

export function projectBackupError(
  project: Project,
  reservedBytes = 0,
): string | undefined {
  if (!Number.isSafeInteger(reservedBytes) || reservedBytes < 0)
    throw new Error("Reserved project space must be a nonnegative byte count.");
  if (encodedProjectBytes(project) + reservedBytes > MAX_PROJECT_BACKUP_BYTES)
    return reservedBytes
      ? "This project is near its 20 MB metadata limit. Space is reserved for work in progress. Wait for it to finish, or free project space before adding more."
      : "This change would exceed the 20 MB project metadata limit. Back up your project, then remove unneeded captions or AI history before adding more.";
}

/** Compact, legacy-compatible JSON: no captions or AI results are omitted. */
export function serializeProjectBackup(project: Project): string {
  if (!projectSchema.safeParse(project).success)
    throw new Error(
      "This project contains invalid data and cannot be restored from a backup.",
    );
  // Serialize at the explicit export boundary. Verify the actual output even if
  // a caller outside the editor mutated an object after its size was cached.
  const json = JSON.stringify(project);
  if (encoder.encode(json).byteLength > MAX_PROJECT_BACKUP_BYTES)
    throw new Error(
      "This project exceeds the 20 MB backup limit. Its data has not been truncated. Free project space before creating a portable backup.",
    );
  return json;
}

export async function parseProjectBackup(file: Blob): Promise<Project> {
  if (file.size > MAX_PROJECT_BACKUP_BYTES)
    throw new Error("Project files must be 20 MB or smaller.");
  let json: unknown;
  try {
    // Some text editors add a UTF-8 BOM to otherwise valid legacy backups.
    json = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("This is not a valid ClipRune project JSON file.");
  }
  const result = projectSchema.safeParse(json);
  if (!result.success)
    throw new Error("This file contains invalid ClipRune project data.");
  return result.data;
}
