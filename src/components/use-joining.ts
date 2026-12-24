"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { soundsApart } from "@/lib/dropped-file";
import { fileSize } from "@/lib/file-size";
import type { JoinFacts } from "@/lib/join-plan";
import { slicesOf } from "@/lib/moves";
import { inOrder } from "@/lib/parts";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import { readSourceFile, type SourceFile } from "@/lib/source-file";
import { stillOf } from "@/lib/source-still";
import { MAX_SPEECH_BYTES as MAX_BYTES } from "@/lib/speech-limits";
import { uid, type Project } from "@/lib/types";

const PICTURE_SIZE = 192;
const MAX_SECONDS = 86_400;

/** One of the files that somebody wants to put together. */
export type Chosen = {
  id: string;
  name: string;
  /** Absent for what is in a project already. */
  file?: File;
  /** Which part of the project's source that is. */
  part?: { index: number; from: number; duration: number };
  /** What is known about it, once somebody has looked into it. */
  source?: SourceFile;
  facts?: JoinFacts;
  picture?: string;
  /** Why it cannot be used. */
  problem?: string;
};
export type NamedSource = SourceFile & { name: string };

/** Files that come into a list, in the order that people expect. */
export const chosen = (files: readonly File[]): Chosen[] =>
  inOrder(files).map((file) => ({ id: uid(), name: file.name, file }));
/** What a project is made of so far. */
export function partsOf(project: Project, media: Blob): Chosen[] {
  const { parts, fileName, duration, width, height, audioOnly } = project;
  const source: SourceFile = { media, duration, width, height, audioOnly };
  return slicesOf(project).map((slice, index) => ({
    id: `part-${index}`,
    name: parts?.[index].name ?? fileName,
    part: { index, ...slice },
    source,
  }));
}
/** How long it is, as far as that is known. */
export const lengthOf = ({ part, source }: Chosen) =>
  (part ?? source)?.duration ?? 0;
/** Their files, except for what is in a project already. */
export const chosenFiles = (entries: readonly Chosen[]): File[] =>
  entries.flatMap(({ file }) => file ?? []);
const bytesOf = ({ file, part, source }: Chosen) =>
  file?.size ??
  (part && source ? (source.media.size * part.duration) / source.duration : 0);

async function lookAt(
  { name, file, part, source: known }: Chosen,
  signal: AbortSignal,
): Promise<Partial<Chosen>> {
  try {
    if (file && file.size > MAX_BYTES)
      throw new Error(`It is bigger than ${fileSize(MAX_BYTES)}.`);
    const source = known ?? (await readSourceFile(file!));
    signal.throwIfAborted();
    const { lookInto } = await import("@/lib/join-sources");
    const facts = await lookInto({ ...source, name, part });
    const { from, duration } = part ?? { from: 0, duration: source.duration };
    const still =
      !source.audioOnly &&
      (await stillOf(
        source.media,
        from + Math.min(1, duration / 3),
        PICTURE_SIZE,
        signal,
      ));
    const picture = still ? still.toDataURL("image/jpeg", 0.7) : undefined;
    return { source, facts, picture };
  } catch (error) {
    return {
      problem:
        error instanceof Error ? error.message : "This file cannot be read.",
    };
  }
}

/** Several files, and what it takes for them to become one. */
export function useJoining(
  /** Those that somebody has chosen before. */
  begin: () => Chosen[],
  {
    together = true,
    project,
  }: {
    /** They do become one, and do not only share a list. */
    together?: boolean;
    /** Where they go, if that has been there before. */
    project?: Pick<Project, "width" | "height" | "audioOnly">;
  } = {},
) {
  const [all, setAll] = useState(begin);
  /** How far it is, while they are put together. */
  const [share, setShare] = useState<number>();
  const [failure, setFailure] = useState("");
  const running = useRef<AbortController>(null);
  useEffect(() => () => running.current?.abort(), []);

  // What a recorder heard goes along with the videos, but follows none of them.
  const { sounds } = soundsApart(
    chosenFiles(all),
    project && !project.audioOnly,
  );
  const isBeside = ({ file }: Chosen) => !!file && sounds.includes(file);
  const row = all.filter((one) => !isBeside(one));

  // One after the other: every look at a video takes a decoder.
  const next = row.find(({ facts, problem }) => !facts && !problem);
  useEffect(() => {
    if (!next) return;
    const controller = new AbortController();
    void lookAt(next, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setAll((all) =>
        all.map((one) => (one.id === next.id ? { ...one, ...result } : one)),
      );
    });
    return () => controller.abort();
  }, [next]);

  const hasPicture = project
    ? !project.audioOnly
    : row.some(({ source }) => source && !source.audioOnly);
  const entries = row.map((one): Chosen =>
    !together || !one.source || !one.source.audioOnly === hasPicture
      ? one
      : {
          ...one,
          problem: hasPicture
            ? "There is only sound in this one."
            : "There is a picture in this one, but none in this project.",
        },
  );
  const seconds = row.reduce((sum, one) => sum + lengthOf(one), 0);
  const bytes = row.reduce((sum, one) => sum + bytesOf(one), 0);
  const tooMuch = !together
    ? ""
    : row.length > PROJECT_LIMITS.parts
      ? `Up to ${PROJECT_LIMITS.parts} files can become one project. Leave some out.`
      : bytes > MAX_BYTES
        ? `Together they are bigger than ${fileSize(MAX_BYTES)}. Leave some out.`
        : seconds > MAX_SECONDS
          ? "Together they are longer than 24 hours. Leave some out."
          : "";

  const add = useCallback(
    (files: readonly File[]) => setAll((all) => [...all, ...chosen(files)]),
    [],
  );
  /** Puts them together. Returns nothing if that was called off or failed. */
  async function join(): Promise<SourceFile | undefined> {
    const controller = new AbortController();
    running.current = controller;
    setFailure("");
    setShare(0);
    try {
      const { joinSources } = await import("@/lib/join-sources");
      const media = await joinSources(
        row.flatMap(({ name, source, part }) =>
          source ? [{ ...source, name, part }] : [],
        ),
        {
          like: project,
          signal: controller.signal,
          onProgress: setShare,
        },
      );
      const source = await readSourceFile(media);
      controller.signal.throwIfAborted();
      return source;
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
    /** What recorders heard meanwhile. */
    beside: all.filter(isBeside),
    /** Whether something still has to be found out about them. */
    looking: !!next,
    hasPicture,
    seconds,
    share,
    failure: failure || tooMuch,
    blocked: !!tooMuch || entries.some(({ problem }) => problem),
    add,
    leaveOut: (ids: readonly string[]) =>
      setAll((all) => all.filter(({ id }) => !ids.includes(id))),
    /** Brings them into another order. */
    arrange: (ids: readonly string[]) =>
      setAll((all) =>
        [...all].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)),
      ),
    join,
    cancel: () => running.current?.abort(),
  };
}
export type Joining = ReturnType<typeof useJoining>;
