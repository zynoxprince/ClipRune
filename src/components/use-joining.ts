"use client";
import { useEffect, useRef, useState } from "react";
import { fileSize } from "@/lib/file-size";
import type { JoinFacts } from "@/lib/join-plan";
import { inOrder } from "@/lib/parts";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import { readSourceFile, type SourceFile } from "@/lib/source-file";
import { stillOf } from "@/lib/source-still";
import { MAX_SPEECH_BYTES as MAX_BYTES } from "@/lib/speech-limits";
import { uid } from "@/lib/types";

const PICTURE_SIZE = 192;
const MAX_SECONDS = 86_400;

/** What is known about a file, once somebody has looked into it. */
type Found = { source: SourceFile; facts: JoinFacts; picture?: string };
/** One of the files that somebody wants to put together. */
export type Chosen = {
  id: string;
  file: File;
  found?: Found;
  /** Why it cannot be used. */
  problem?: string;
};
export type NamedSource = SourceFile & { name: string };
/** What has become one file, and what that was made of. */
export type Joined = { source: SourceFile; files: NamedSource[] };

const chosen = (files: readonly File[]): Chosen[] =>
  inOrder(files).map((file) => ({ id: uid(), file }));

async function lookAt(
  file: File,
  signal: AbortSignal,
): Promise<Pick<Chosen, "found" | "problem">> {
  try {
    if (file.size > MAX_BYTES)
      throw new Error(`It is bigger than ${fileSize(MAX_BYTES)}.`);
    const source = await readSourceFile(file);
    signal.throwIfAborted();
    const { lookInto } = await import("@/lib/join-sources");
    const facts = await lookInto({ ...source, name: file.name });
    const still =
      !source.audioOnly &&
      (await stillOf(
        source.media,
        Math.min(1, source.duration / 3),
        PICTURE_SIZE,
        signal,
      ));
    const picture = still ? still.toDataURL("image/jpeg", 0.7) : undefined;
    return { found: { source, facts, picture } };
  } catch (error) {
    return {
      problem:
        error instanceof Error ? error.message : "This file cannot be read.",
    };
  }
}

/** Several files, and what it takes for them to become one. */
export function useJoining(files: readonly File[], together: boolean) {
  const [all, setAll] = useState(() => chosen(files));
  /** How far it is, while they are put together. */
  const [share, setShare] = useState<number>();
  const [failure, setFailure] = useState("");
  const running = useRef<AbortController>(null);
  useEffect(() => () => running.current?.abort(), []);

  // One after the other: every look at a video takes a decoder.
  const next = all.find(({ found, problem }) => !found && !problem);
  const { id, file } = next ?? {};
  useEffect(() => {
    if (!id || !file) return;
    const controller = new AbortController();
    void lookAt(file, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setAll((all) =>
        all.map((one) => (one.id === id ? { ...one, ...result } : one)),
      );
    });
    return () => controller.abort();
  }, [id, file]);

  const hasPicture = all.some(({ found }) => found && !found.source.audioOnly);
  const entries = all.map((one) =>
    together && hasPicture && one.found?.source.audioOnly
      ? { ...one, problem: "There is only sound in this one." }
      : one,
  );
  const seconds = all.reduce(
    (sum, { found }) => sum + (found?.source.duration ?? 0),
    0,
  );
  const bytes = all.reduce((sum, { file }) => sum + file.size, 0);
  const tooMuch = !together
    ? ""
    : all.length > PROJECT_LIMITS.parts
      ? `Up to ${PROJECT_LIMITS.parts} files can become one project. Leave some out.`
      : bytes > MAX_BYTES
        ? `Together they are bigger than ${fileSize(MAX_BYTES)}. Leave some out.`
        : seconds > MAX_SECONDS
          ? "Together they are longer than 24 hours. Leave some out."
          : "";

  const sources = all.flatMap(({ file: { name }, found }): NamedSource[] =>
    found ? [{ ...found.source, name }] : [],
  );
  /** Puts them together. Returns nothing if that was called off or failed. */
  async function join(): Promise<Joined | undefined> {
    const files = sources;
    const controller = new AbortController();
    running.current = controller;
    setFailure("");
    setShare(0);
    try {
      const { joinSources } = await import("@/lib/join-sources");
      const media = await joinSources(files, {
        signal: controller.signal,
        onProgress: setShare,
      });
      const source = await readSourceFile(media);
      controller.signal.throwIfAborted();
      return { source, files };
    } catch (error) {
      if (!controller.signal.aborted)
        setFailure(
          error instanceof Error
            ? error.message
            : "These files could not be put together.",
        );
    } finally {
      running.current = null;
      setShare(undefined);
    }
  }

  return {
    entries,
    sources,
    /** Whether something still has to be found out about them. */
    looking: !!next,
    hasPicture,
    seconds,
    share,
    failure: failure || tooMuch,
    blocked: !!tooMuch || entries.some(({ problem }) => problem),
    add: (files: readonly File[]) => setAll([...all, ...chosen(files)]),
    leaveOut: (ids: readonly string[]) =>
      setAll(all.filter(({ id }) => !ids.includes(id))),
    /** Brings them into another order. */
    arrange: (ids: readonly string[]) =>
      setAll((all) =>
        [...all].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)),
      ),
    join,
    cancel: () => running.current?.abort(),
  };
}
