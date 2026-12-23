"use client";
import { useCallback, useEffect, useState } from "react";
import {
  addOwnSound,
  addTrack,
  listOwnSounds,
  listTracks,
  removeTrack,
  type OwnSound,
  type Track,
} from "@/lib/music-store";

export type MusicLibrary = ReturnType<typeof useMusic>;
type Kind = "music" | "sound";

/** The music and the sounds on this device, shared by all projects. */
export function useMusic() {
  /** Undefined until the list is known. */
  const [tracks, setTracks] = useState<Track[]>();
  const [sounds, setSounds] = useState<OwnSound[]>();
  /** What kind of file is being read right now. */
  const [adding, setAdding] = useState<Kind>();
  /** What went wrong last, with a new file or with those that are there. */
  const [problem, setProblem] = useState<{
    about: Kind | "storage";
    text: string;
  }>();
  const refresh = useCallback(
    () =>
      Promise.all([
        listTracks().then(setTracks),
        listOwnSounds().then(setSounds),
      ]).catch(() => {
        setTracks([]);
        setSounds([]);
        setProblem({
          about: "storage",
          text: "Your music and sounds could not be read from this browser's storage.",
        });
      }),
    [],
  );
  useEffect(() => {
    void refresh();
  }, [refresh]);
  /** Rejects with what is wrong with a file. */
  async function store<T>(about: Kind, add: () => Promise<T>): Promise<T> {
    setAdding(about);
    setProblem(undefined);
    try {
      const added = await add();
      await refresh();
      return added;
    } catch (error) {
      const text =
        error instanceof DOMException && error.name === "QuotaExceededError"
          ? "There is not enough browser storage for this file. Free some under Device storage."
          : error instanceof Error
            ? error.message
            : "This file could not be added.";
      setProblem({ about, text });
      throw new Error(text);
    } finally {
      setAdding(undefined);
    }
  }
  return {
    tracks,
    sounds,
    adding,
    problem,
    /** An id replaces the file it stands for. */
    add: (file: File, id?: string) => store("music", () => addTrack(file, id)),
    addSound: (file: File, id?: string) =>
      store("sound", () => addOwnSound(file, id)),
    /** Takes away a track, or a sound. */
    async remove(id: string) {
      setProblem(undefined);
      try {
        await removeTrack(id);
        await refresh();
      } catch {
        setProblem({
          about: "storage",
          text: "This file could not be removed. Try again.",
        });
      }
    },
  };
}
