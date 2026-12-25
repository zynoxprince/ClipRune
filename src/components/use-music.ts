"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  addOwnSound,
  addTrack,
  listOwnSounds,
  listTracks,
  removeTrack,
  type Adding,
  type OwnSound,
  type Track,
} from "@/lib/music-store";
import { usePreparing } from "./use-preparing";

export type MusicLibrary = ReturnType<typeof useMusic>;
type Kind = "music" | "sound";

/** The music and the sounds on this device, shared by all projects. */
export function useMusic() {
  /** Undefined until the list is known. */
  const [tracks, setTracks] = useState<Track[]>();
  const [sounds, setSounds] = useState<OwnSound[]>();
  /** What kind of file is being read right now. */
  const [adding, setAdding] = useState<Kind>();
  const latest = useRef<File>(null);
  const { preparation, run, cancel } = usePreparing();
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
  /**
   * An id is that of a missing file, whose place it takes. Resolves to nothing
   * if somebody has called it off, and rejects with what is wrong with a file.
   */
  async function store<T>(
    about: Kind,
    add: (file: File, options: Adding) => Promise<T>,
    [file, id]: [file: File, id?: string],
  ): Promise<T | undefined> {
    setAdding(about);
    setProblem(undefined);
    latest.current = file;
    try {
      const added = await run(({ converting }) =>
        add(file, { id, converting: converting(file) }),
      );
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
      // Another one may have been dropped in the meantime.
      if (latest.current === file) setAdding(undefined);
    }
  }
  return {
    tracks,
    sounds,
    adding,
    /** Set while that takes longer, because it has to be converted. */
    preparation,
    cancel,
    problem,
    add: (...chosen: [file: File, id?: string]) =>
      store("music", addTrack, chosen),
    addSound: (...chosen: [file: File, id?: string]) =>
      store("sound", addOwnSound, chosen),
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
