"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { outputDuration } from "@/lib/cuts";
import {
  BATCH_SIZE_MESSAGE,
  consumeExportBudget,
  ExportSizeLimitError,
} from "@/lib/export-budget";
import type { ExportedClip } from "@/lib/export-bundle";
import { formatOf, type ExportSettings } from "@/lib/export-choices";
import { saveInto } from "@/lib/export-folder";
import { exportSize } from "@/lib/export-settings";
import {
  numberedName,
  tellApart,
  type BatchVideo,
  type Several,
} from "@/lib/export-shapes";
import { tellOutside } from "@/lib/done-notice";
import { download, safeName } from "@/lib/media";
import { followShare } from "@/lib/time-left";
import type { Project } from "@/lib/types";
import { useWakeLock } from "./use-wake-lock";
import { useExportTitle } from "./use-work-title";

export type FinishedVideo = BatchVideo &
  Omit<ExportedClip, "clip" | "shape" | "language" | "blob"> & {
    /** Absent once the video is safe in a folder. */
    blob?: Blob;
    /** The name of that folder. */
    folder?: string;
  };
/** The video that is being made, and how far this run is. */
export type BatchTurn = {
  key: string;
  number: number;
  of: number;
  /** Of this video, and of all that this run makes. */
  progress: number;
  share: number;
  left?: string;
};

/** Without shapes in their names, unless a batch has several of them. */
const forBundle = (video: FinishedVideo, named: boolean) => ({
  clip: video.clip,
  shape: named ? video.aspect : undefined,
  language: video.language,
  blob: video.blob,
  extension: video.extension,
  width: video.width,
  height: video.height,
});

/**
 * Makes the videos of a batch one after the other. They are kept until they
 * are downloaded, or written into a folder at once, which needs no memory.
 */
export function useBatchExport({
  project,
  sourceUrl: editorUrl,
  sourceBlob,
}: {
  /** Must not change while this is in use: retries describe the same videos. */
  project: Project;
  sourceUrl?: string;
  sourceBlob?: Blob;
}) {
  const [results, setResults] = useState<FinishedVideo[]>([]);
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
  const [work, setWork] = useState<"making" | "packing">();
  const [turn, setTurn] = useState<BatchTurn>();
  const [stage, setStage] = useState("");
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const ownedSourceUrl = useRef<string | undefined>(undefined);
  const zipCache = useRef<{
    results: FinishedVideo[];
    named: boolean;
    blob: Blob;
  } | null>(null);
  /** Clips whose captions and posts are in this folder already. */
  const described = useRef<{
    folder: FileSystemDirectoryHandle;
    clips: Set<string>;
  } | null>(null);
  useWakeLock(work === "making");
  useExportTitle(turn?.share, stage);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      controller.current?.abort();
      if (ownedSourceUrl.current) URL.revokeObjectURL(ownedSourceUrl.current);
      ownedSourceUrl.current = undefined;
      zipCache.current = null;
    };
  }, []);
  const finished = useMemo(
    () => new Map(results.map((result) => [result.key, result])),
    [results],
  );
  const markSaved = (keys: string[]) =>
    setSaved((current) => new Set([...current, ...keys]));

  async function run(
    videos: BatchVideo[],
    settings: ExportSettings,
    several: Several,
    folder?: FileSystemDirectoryHandle,
  ) {
    if (controller.current) return;
    const { kind, resolution, engine } = settings;
    const format = formatOf(settings);
    setError("");
    setWork("making");
    const operation = new AbortController();
    controller.current = operation;
    const { signal } = operation;
    let remainingBytes = 0;
    let current: BatchVideo | undefined;
    try {
      const { companions, prepareExportBundle } =
        await import("@/lib/export-bundle");
      signal.throwIfAborted();
      // Reserve every selected caption file and manifest entry, including
      // unfinished clips. Existing result sizes also constrain resumed runs.
      // Keep only the count while rendering; regenerate Blob parts for ZIP.
      if (!folder)
        remainingBytes = prepareExportBundle(
          project,
          videos.flatMap((video) => {
            const result = finished.get(video.key);
            const size =
              kind === "video" && exportSize(video.aspect, resolution);
            if (result && !result.blob) return [];
            return [
              forBundle(
                result ?? { ...video, extension: format, ...size },
                several.shapes,
              ),
            ];
          }),
        ).remainingVideoBytes;
      // A previous download URL may still retain this archive, but do not keep
      // an additional reference while a changed batch is encoding.
      zipCache.current = null;
      // Do not borrow the editor's URL: it may be revoked when a pending source
      // replacement commits while this batch is running.
      if (sourceBlob && !ownedSourceUrl.current)
        ownedSourceUrl.current = URL.createObjectURL(sourceBlob);
      const sourceUrl = ownedSourceUrl.current ?? editorUrl;
      const { exportClip } = await import("@/lib/export");

      const waiting = videos.filter(({ key }) => !finished.has(key));
      const total = waiting.reduce(
        (sum, { clip }) => sum + outputDuration(clip),
        0,
      );
      const timeLeft = followShare();
      let before = 0;
      const make = async (video: BatchVideo): Promise<FinishedVideo> => {
        if (!folder && !remainingBytes)
          throw new ExportSizeLimitError(remainingBytes, BATCH_SIZE_MESSAGE);
        const length = outputDuration(video.clip);
        const report = (progress: number) => {
          const share = (before + progress * length) / total;
          setTurn({
            key: video.key,
            number: waiting.indexOf(video) + 1,
            of: waiting.length,
            progress,
            share,
            left: timeLeft(share),
          });
        };
        report(0);
        setStage("Preparing clip");
        const result = await exportClip(
          project,
          video.clip,
          sourceUrl,
          report,
          signal,
          format,
          setStage,
          resolution,
          sourceBlob,
          engine,
          folder ? {} : { maxOutputBytes: remainingBytes },
        );
        signal.throwIfAborted();
        if (!folder)
          remainingBytes = consumeExportBudget(
            remainingBytes,
            result.blob.size,
          );
        before += length;
        return { ...video, ...result };
      };
      /** Next to each other in a folder: videos, captions and posts. */
      const put = async (
        to: FileSystemDirectoryHandle,
        { blob, ...result }: FinishedVideo,
      ): Promise<FinishedVideo> => {
        const { clip } = result;
        const number = project.clips.findIndex(({ id }) => id === clip.id) + 1;
        const shape = several.shapes ? result.aspect : undefined;
        const name = `${numberedName(number, project, result, shape)}.${result.extension}`;
        if (!(await described.current?.folder.isSameEntry(to)))
          described.current = { folder: to, clips: new Set() };
        const { clips } = described.current!;
        if (!clips.has(clip.id)) {
          const plain = numberedName(number, project, { clip });
          const files = companions(project, result, plain);
          for (const file of files) await saveInto(to, file.name, file.blob);
          clips.add(clip.id);
        }
        if (blob) await saveInto(to, name, blob);
        return { ...result, folder: to.name };
      };

      for (const video of videos) {
        if (signal.aborted) break;
        const kept = finished.get(video.key);
        if (kept && !(folder && kept.blob)) continue;
        current = video;
        const made = kept ?? (await make(video));
        const result = folder ? await put(folder, made) : made;
        if (alive.current)
          setResults((previous) => [
            ...previous.filter(({ key }) => key !== video.key),
            result,
          ]);
      }
      if (!signal.aborted && alive.current)
        tellOutside(
          waiting.length === 1
            ? `Your ${kind} is ready`
            : `${waiting.length} ${kind}s are ready`,
          project.name,
        );
    } catch (e) {
      if (!signal.aborted && alive.current) {
        const message =
          e instanceof ExportSizeLimitError && e.limitBytes === remainingBytes
            ? BATCH_SIZE_MESSAGE
            : e instanceof Error && e.message
              ? e.message
              : "Export failed. Finished clips are still available below.";
        // Says which one to leave out, unless the batch itself is the problem.
        const about =
          current && videos.length > 1 && !(e instanceof ExportSizeLimitError)
            ? `“${[current.clip.title, ...tellApart(project, current, several)].join(", ")}”: `
            : "";
        setError(about + message);
        tellOutside("The batch stopped", about + message);
      }
    } finally {
      if (controller.current === operation) controller.current = null;
      if (alive.current) {
        setWork(undefined);
        setTurn(undefined);
      }
    }
  }

  /** Downloads everything that is not in a folder as one ZIP. */
  async function bundle({ shapes: named }: Several) {
    if (controller.current) return;
    setWork("packing");
    setError("");
    const operation = new AbortController();
    controller.current = operation;
    try {
      const { bundleExports } = await import("@/lib/export-bundle");
      const cached = zipCache.current;
      const files = results.flatMap((result) => {
        const { blob, ...video } = forBundle(result, named);
        return blob ? [{ ...video, blob }] : [];
      });
      const blob =
        cached?.results === results && cached.named === named
          ? cached.blob
          : await bundleExports(project, files, operation.signal);
      operation.signal.throwIfAborted();
      if (alive.current) {
        // Repeated downloads reuse one archive while completed results are
        // unchanged instead of allocating another complete ZIP each time.
        zipCache.current = { results, named, blob };
        download(blob, `${safeName(project.name)}-clips.zip`);
        markSaved(results.map(({ key }) => key));
      }
    } catch (e) {
      if (alive.current && !operation.signal.aborted)
        setError(
          e instanceof Error && e.message
            ? e.message
            : "The ZIP could not be packed. Download the finished clips one by one.",
        );
    } finally {
      if (controller.current === operation) controller.current = null;
      if (alive.current) setWork(undefined);
    }
  }

  const kept = useMemo(() => results.filter(({ blob }) => blob), [results]);
  return {
    finished,
    /** Finished videos that wait for a download. */
    kept,
    /** …and those that nobody has downloaded yet. */
    unsaved: kept.filter(({ key }) => !saved.has(key)).length,
    markSaved,
    work,
    turn,
    stage,
    error,
    setError,
    run,
    bundle,
    cancel: () => controller.current?.abort(),
  };
}
