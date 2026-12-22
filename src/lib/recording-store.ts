import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { RecordingKind } from "./recording";
import { uid } from "./types";

/** Something that was recorded here, and is not in any project yet. */
export type StoredRecording = {
  id: string;
  kind: RecordingKind;
  /** What kind of file it is. */
  type: string;
  startedAt: number;
  seconds: number;
  /** What somebody read from. */
  script?: string;
  /** Where the camera's picture begins next to a screen, as a share. */
  cameraAt?: number;
};
interface Recordings extends DBSchema {
  recordings: { key: string; value: StoredRecording };
  /** Its pieces in their order, under its id and a number. */
  parts: { key: [string, number]; value: Blob };
}

// A recording cannot be made again, so every piece is stored right away. If
// the tab or the browser goes down, everything but the last seconds is there.
const db = () =>
  openDB<Recordings>("cliprune-recordings", 1, {
    upgrade(database) {
      database.createObjectStore("recordings", { keyPath: "id" });
      database.createObjectStore("parts");
    },
  });
async function withDatabase<T>(
  work: (database: IDBPDatabase<Recordings>) => Promise<T>,
): Promise<T> {
  const database = await db();
  try {
    return await work(database);
  } finally {
    database.close();
  }
}
const listeners = new Set<() => void>();
/** Tells whenever there is one more, or one less, that nobody has used. */
export function subscribeRecordings(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
const changed = () => listeners.forEach((listener) => listener());

const partsOf = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity]);
const lockOf = (id: string) => `cliprune-recording-${id}`;

/** Tells other tabs that this one is at it. Browsers end this with the tab. */
function hold(id: string): () => void {
  let release = () => {};
  const over = new Promise<void>((resolve) => (release = resolve));
  void navigator.locks?.request(lockOf(id), () => over);
  return release;
}

/** A recording that is being made. */
export type OpenRecording = ReturnType<typeof beginRecording>;
export function beginRecording(
  about: Omit<StoredRecording, "id" | "seconds" | "startedAt">,
  startedAt: number,
) {
  const recording = { ...about, id: uid(), startedAt, seconds: 0 };
  const { id, type } = recording;
  const release = hold(id);
  /** Pieces that are not stored, or not yet. */
  const own = new Map<number, Blob>();
  let count = 0;
  let bytes = 0;
  let stored = true;
  let work: Promise<void> = Promise.resolve();
  const store = (part: Blob, index: number, seconds: number) =>
    withDatabase(async (database) => {
      const writing = database.transaction(
        ["recordings", "parts"],
        "readwrite",
      );
      await Promise.all([
        writing.objectStore("recordings").put({ ...recording, seconds }),
        writing.objectStore("parts").put(part, [id, index]),
        writing.done,
      ]);
      own.delete(index);
    });
  return {
    /** What is known about it, as long as it is being made. */
    about: recording as StoredRecording,
    /** Keeps the next piece. The recording is this many seconds long now. */
    add(part: Blob, seconds: number) {
      const index = count++;
      bytes += part.size;
      own.set(index, part);
      work = work
        .then(() => store(part, index, seconds))
        .catch(() => {
          // Without room it stays in memory, where it is still good to use.
          stored = false;
        });
    },
    /** How big it is so far. */
    bytes: () => bytes,
    /** Whether it would survive if this tab was closed now. */
    isStored: () => stored,
    /** All of it as one file. */
    async read(): Promise<Blob> {
      await work;
      if (own.size === count) return new Blob([...own.values()], { type });
      const parts = await withDatabase(async (database) => {
        const reading = database.transaction("parts");
        return Promise.all(
          Array.from(
            { length: count },
            async (_, index) =>
              own.get(index) ?? reading.store.get([id, index]),
          ),
        );
      });
      return new Blob(
        parts.filter((part) => part !== undefined),
        { type },
      );
    },
    /** It is safe elsewhere, or nobody wants it. */
    async remove() {
      await work;
      release();
      await removeRecording(id).catch(() => {});
    },
    /** Leaves it for later. */
    async leave() {
      await work;
      release();
      changed();
    },
  };
}

/** What was recorded and never used, without what is being recorded. */
export async function unusedRecordings(): Promise<StoredRecording[]> {
  if (typeof indexedDB === "undefined") return [];
  const recordings = await withDatabase((database) =>
    database.getAll("recordings"),
  );
  if (!recordings.length) return [];
  const { held = [] } = (await navigator.locks?.query()) ?? {};
  const busy = new Set(held.map(({ name }) => name));
  return recordings
    .filter(({ id }) => !busy.has(lockOf(id)))
    .sort((a, b) => b.startedAt - a.startedAt);
}
export const readRecording = ({ id, type }: StoredRecording): Promise<Blob> =>
  withDatabase(
    async (database) =>
      new Blob(await database.getAll("parts", partsOf(id)), { type }),
  );
export async function removeRecording(id: string): Promise<void> {
  await withDatabase(async (database) => {
    const removing = database.transaction(["recordings", "parts"], "readwrite");
    await Promise.all([
      removing.objectStore("recordings").delete(id),
      removing.objectStore("parts").delete(partsOf(id)),
      removing.done,
    ]);
  });
  changed();
}
