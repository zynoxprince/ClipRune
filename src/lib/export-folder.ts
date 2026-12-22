type FolderPicker = (options: {
  id: string;
  mode: "readwrite";
  startIn: "videos";
}) => Promise<FileSystemDirectoryHandle>;
/** Browsers without it have no such property, and TypeScript does not either. */
type FolderWindow = { showDirectoryPicker?: FolderPicker };

/** Chrome and Edge can write into a folder that somebody picked for it. */
export const canPickFolder = () =>
  typeof (globalThis as FolderWindow).showDirectoryPicker === "function";

const isNamed = (error: unknown, ...names: string[]) =>
  error instanceof DOMException && names.includes(error.name);

/** Has to be called by a click. Undefined if nothing was picked after all. */
export async function pickFolder(): Promise<
  FileSystemDirectoryHandle | undefined
> {
  try {
    return await (globalThis as FolderWindow).showDirectoryPicker?.({
      id: "cliprune-exports",
      mode: "readwrite",
      startIn: "videos",
    });
  } catch (error) {
    if (isNamed(error, "AbortError")) return undefined;
    throw new Error("ClipRune cannot write into this folder. Pick another.");
  }
}

async function isTaken(folder: FileSystemDirectoryHandle, name: string) {
  try {
    await folder.getFileHandle(name);
    return true;
  } catch (error) {
    if (isNamed(error, "NotFoundError")) return false;
    // A folder with this name is in the way as well.
    if (isNamed(error, "TypeMismatchError")) return true;
    throw error;
  }
}

/** A name like "Title (2).mp4" when there is a "Title.mp4" already. */
async function freeName(folder: FileSystemDirectoryHandle, name: string) {
  const dot = name.lastIndexOf(".");
  let free = name;
  for (let copy = 2; await isTaken(folder, free); copy++)
    free = `${name.slice(0, dot)} (${copy})${name.slice(dot)}`;
  return free;
}

/** Saves a file next to the ones that are there and returns its name. */
export async function saveInto(
  folder: FileSystemDirectoryHandle,
  name: string,
  blob: Blob,
): Promise<string> {
  let free: string | undefined;
  try {
    free = await freeName(folder, name);
    const file = await folder.getFileHandle(free, { create: true });
    const output = await file.createWritable();
    try {
      await output.write(blob);
      await output.close();
    } catch (error) {
      await output.abort().catch(() => undefined);
      throw error;
    }
    return free;
  } catch (error) {
    // Nothing may look like a finished video that is not one.
    if (free) await folder.removeEntry(free).catch(() => undefined);
    throw new Error(
      isNamed(error, "QuotaExceededError")
        ? "There is no room left for this video on the disk of this folder."
        : isNamed(error, "NotFoundError")
          ? "This folder is gone. Pick another one to go on."
          : "ClipRune cannot write into this folder any more. Pick it again to go on.",
    );
  }
}
