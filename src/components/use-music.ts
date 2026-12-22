"use client";
import { useCallback, useEffect, useState } from "react";
import {
  addTrack,
  listTracks,
  removeTrack,
  type Track,
} from "@/lib/music-store";

export type MusicLibrary = ReturnType<typeof useMusic>;

/** The music on this device, shared by all projects. */
export function useMusic() {
  /** Undefined until the list is known. */
  const [tracks, setTracks] = useState<Track[]>();
  /** The file that is being read right now. */
  const [adding, setAdding] = useState("");
  const [error, setError] = useState("");
  const refresh = useCallback(
    () =>
      listTracks().then(setTracks, () => {
        setTracks([]);
        setError("Your music could not be read from this browser's storage.");
      }),
    [],
  );
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return {
    tracks,
    adding,
    error,
    /** Resolves to the new track. An id replaces the file it stands for. */
    async add(file: File, id?: string): Promise<Track | undefined> {
      setAdding(file.name);
      setError("");
      try {
        const track = await addTrack(file, id);
        await refresh();
        return track;
      } catch (error) {
        setError(
          error instanceof DOMException && error.name === "QuotaExceededError"
            ? "There is not enough browser storage for this file. Free some under Device storage."
            : error instanceof Error
              ? error.message
              : "This file could not be added.",
        );
      } finally {
        setAdding("");
      }
    },
    async remove(id: string) {
      await removeTrack(id);
      await refresh();
    },
  };
}
