"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Download,
  FileArchive,
  LoaderCircle,
  Play,
  Share2,
  X,
} from "lucide-react";
import { projectForClip } from "@/lib/appearance";
import { outputDuration } from "@/lib/cuts";
import { Dialog } from "./dialog";
import { MissingPictures } from "./missing-pictures";
import type { Clip, Project } from "@/lib/types";
import { formatTime } from "@/lib/transcript";
import { download, safeName } from "@/lib/media";
import {
  exportSize,
  maxExportSeconds,
  type ExportResolution,
  type ExportEngine,
} from "@/lib/export-settings";
import type { ExportedClip } from "@/lib/export-bundle";
import {
  BATCH_SIZE_MESSAGE,
  consumeExportBudget,
  ExportSizeLimitError,
} from "@/lib/export-budget";
import { canShare, shareVideo } from "@/lib/share";
import { captionText } from "@/lib/social-post";
import { useWakeLock } from "./use-wake-lock";
export function BatchExportDialog({
  project: currentProject,
  sourceUrl: currentSourceUrl,
  sourceBlob: currentSourceBlob,
  onClose,
}: {
  project: Project;
  sourceUrl?: string;
  sourceBlob?: Blob;
  onClose: () => void;
}) {
  // A batch owns its render inputs until this dialog closes. Background speech
  // may update the editor while clips finish, but sidecars and retries must
  // still describe the same videos. Blob bytes are immutable and need no copy.
  const [snapshot] = useState(() => ({
    project: structuredClone(currentProject),
    originalProject: currentProject,
    sourceUrl: currentSourceUrl,
    sourceBlob: currentSourceBlob,
  }));
  const { project, sourceBlob } = snapshot;
  const [selection, setSelection] = useState<string[]>(
      project.clips.slice(0, 10).map((c) => c.id),
    ),
    [format, setFormat] = useState<"mp4" | "webm">("mp4");
  const [resolution, setResolution] = useState<ExportResolution>(720);
  const [engine, setEngine] = useState<ExportEngine>("auto");
  const [results, setResults] = useState<ExportedClip[]>([]),
    [running, setRunning] = useState(false),
    [packing, setPacking] = useState(false),
    [active, setActive] = useState(""),
    [progress, setProgress] = useState(0),
    [stage, setStage] = useState(""),
    [error, setError] = useState("");
  useWakeLock(running);
  const controller = useRef<AbortController | null>(null),
    alive = useRef(true);
  const ownedSourceUrl = useRef<string | undefined>(undefined);
  const zipCache = useRef<{ results: ExportedClip[]; blob: Blob } | null>(null);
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
  const clips = project.clips.filter((c) => selection.includes(c.id));
  const duration = clips.reduce(
    (total, clip) => total + outputDuration(clip),
    0,
  );
  const readyIds = new Set(results.map((r) => r.clip.id));
  // Phones hand a video straight to the app it is meant for.
  const files = useMemo(
    () =>
      new Map(
        results.flatMap(({ clip, blob, extension }) => {
          const name = `${safeName(clip.title)}.${extension}`;
          const file = new File([blob], name, { type: blob.type });
          return canShare(file) ? [[clip.id, file] as const] : [];
        }),
      ),
    [results],
  );
  async function share(clip: Clip, file: File) {
    const text = clip.post ? captionText(clip.post) : "";
    const title = clip.post?.title || clip.title;
    setError((await shareVideo(file, { title, text })) ?? "");
  }
  async function run() {
    if (controller.current) return;
    setError("");
    setRunning(true);
    const operation = new AbortController();
    controller.current = operation;
    const signal = operation.signal;
    let remainingBytes = 0;
    try {
      if (
        !clips.length ||
        clips.length > 10 ||
        duration > maxExportSeconds(resolution)
      )
        throw new Error(
          "Choose up to 10 clips within the batch duration limit.",
        );
      const { prepareExportBundle } = await import("@/lib/export-bundle");
      signal.throwIfAborted();
      // Reserve every selected caption file and manifest entry, including
      // unfinished clips. Existing result sizes also constrain resumed runs.
      // Keep only the count while rendering; regenerate Blob parts for ZIP.
      remainingBytes = prepareExportBundle(
        project,
        clips.map(
          (clip) =>
            results.find((result) => result.clip.id === clip.id) ?? {
              clip,
              extension: format,
              ...exportSize(projectForClip(project, clip).aspect, resolution),
            },
        ),
      ).remainingVideoBytes;
      // A previous download URL may still retain this archive, but do not keep
      // an additional dialog reference while a changed batch is encoding.
      zipCache.current = null;
      // Do not borrow the editor's URL: it may be revoked when a pending source
      // replacement commits while this batch is running.
      if (sourceBlob && !ownedSourceUrl.current)
        ownedSourceUrl.current = URL.createObjectURL(sourceBlob);
      const sourceUrl = ownedSourceUrl.current ?? snapshot.sourceUrl;
      const { exportClip } = await import("@/lib/export");
      for (const clip of clips) {
        if (readyIds.has(clip.id)) continue;
        if (signal.aborted) break;
        if (!remainingBytes)
          throw new ExportSizeLimitError(remainingBytes, BATCH_SIZE_MESSAGE);
        setActive(clip.id);
        setProgress(0);
        setStage("Preparing clip");
        const result = await exportClip(
          project,
          clip,
          sourceUrl,
          setProgress,
          signal,
          format,
          setStage,
          resolution,
          sourceBlob,
          engine,
          { maxOutputBytes: remainingBytes },
        );
        if (signal.aborted) break;
        remainingBytes = consumeExportBudget(remainingBytes, result.blob.size);
        if (alive.current)
          setResults((previous) => [...previous, { clip, ...result }]);
      }
    } catch (e) {
      if (!signal.aborted && alive.current)
        setError(
          e instanceof ExportSizeLimitError && e.limitBytes === remainingBytes
            ? BATCH_SIZE_MESSAGE
            : e instanceof Error
              ? e.message
              : "Export failed. Finished clips are still available below.",
        );
    } finally {
      if (controller.current === operation) controller.current = null;
      if (alive.current) {
        setRunning(false);
        setActive("");
      }
    }
  }
  async function bundle() {
    if (controller.current) return;
    setPacking(true);
    setError("");
    const operation = new AbortController();
    controller.current = operation;
    try {
      const { bundleExports } = await import("@/lib/export-bundle");
      const blob =
        zipCache.current?.results === results
          ? zipCache.current.blob
          : await bundleExports(project, results, operation.signal);
      operation.signal.throwIfAborted();
      if (alive.current) {
        // Repeated downloads reuse one archive while completed results are
        // unchanged instead of allocating another complete ZIP each time.
        zipCache.current = { results, blob };
        download(blob, `${safeName(project.name)}-clips.zip`);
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
      if (alive.current) setPacking(false);
    }
  }
  const busy = running || packing;
  return (
    <Dialog
      title="A whole batch of good ideas"
      onClose={() => {
        controller.current?.abort();
        onClose();
      }}
      wide
    >
      <p className="muted">
        Export clips one at a time, then download one ZIP with videos, captions,
        their posts, and a clip manifest. Finished clips stay available if you
        cancel.
      </p>
      {currentProject !== snapshot.originalProject && (
        <p className="hint" role="status">
          This batch keeps its original captions and framing. Close and reopen
          to include newer edits.
        </p>
      )}
      <MissingPictures project={project} clips={clips} />
      <div className="batch-options">
        <label className="field-label" htmlFor="batch-format">
          Format
        </label>
        <select
          id="batch-format"
          disabled={busy || results.length > 0}
          value={format}
          onChange={(e) => setFormat(e.target.value as "mp4" | "webm")}
        >
          <option value="mp4">MP4 · social-ready</option>
          <option value="webm">WebM · faster export</option>
        </select>
        <span>
          {selection.length} selected · {formatTime(duration)}
        </span>
      </div>
      <label className="field-label" htmlFor="batch-engine">
        Export method
      </label>
      <select
        id="batch-engine"
        value={engine}
        disabled={busy || results.length > 0}
        onChange={(event) => setEngine(event.target.value as ExportEngine)}
      >
        <option value="auto">Automatic</option>
        <option value="capture">Compatibility recording</option>
      </select>
      <label className="field-label" htmlFor="batch-resolution">
        Resolution
      </label>
      <select
        id="batch-resolution"
        value={resolution}
        disabled={busy || results.length > 0}
        onChange={(e) =>
          setResolution(Number(e.target.value) as ExportResolution)
        }
      >
        <option value="720">720p · smaller files</option>
        <option value="1080">1080p · full HD</option>
      </select>
      <p className="hint">
        Each clip uses its saved aspect ratio and caption style. Full HD uses
        more memory and takes longer to process.
      </p>
      <p className="hint">
        Batches are limited to 200 MiB including videos, captions, and the ZIP.
        Larger batches stop with finished clips available to download.
      </p>
      <div className="batch-list">
        {project.clips.map((clip) => (
          <div
            key={clip.id}
            className={`batch-item ${active === clip.id ? "batch-active" : ""}`}
          >
            <label>
              <input
                type="checkbox"
                checked={selection.includes(clip.id)}
                disabled={busy || readyIds.has(clip.id)}
                onChange={(e) => {
                  setSelection(
                    e.target.checked
                      ? [...selection, clip.id]
                      : selection.filter((id) => id !== clip.id),
                  );
                }}
              />
              <span>
                <strong>{clip.title}</strong>
                <small>
                  {formatTime(clip.start)} – {formatTime(clip.end)} ·{" "}
                  {
                    exportSize(projectForClip(project, clip).aspect, resolution)
                      .width
                  }{" "}
                  ×{" "}
                  {
                    exportSize(projectForClip(project, clip).aspect, resolution)
                      .height
                  }
                </small>
              </span>
            </label>
            {readyIds.has(clip.id) ? (
              <>
                <Check size={16} />
                {files.has(clip.id) && (
                  <button
                    className="icon-button"
                    aria-label={`Share ${clip.title}`}
                    onClick={() => void share(clip, files.get(clip.id)!)}
                  >
                    <Share2 size={16} />
                  </button>
                )}
                <button
                  className="icon-button"
                  aria-label={`Download ${clip.title}`}
                  onClick={() => {
                    const result = results.find((r) => r.clip.id === clip.id)!;
                    download(
                      result.blob,
                      `${safeName(clip.title)}.${result.extension}`,
                    );
                  }}
                >
                  <Download size={16} />
                </button>
              </>
            ) : active === clip.id ? (
              <span className="batch-status">
                <LoaderCircle size={14} className="spin" />
                {Math.round(progress * 100)}%
              </span>
            ) : (
              <span className="batch-status">
                {formatTime(outputDuration(clip))}
              </span>
            )}
          </div>
        ))}
      </div>
      <p className="hint">
        Keep this tab visible while rendering, and download finished clips
        before closing this dialog.
      </p>
      <div className="dialog-footer">
        {busy && (
          <div className="export-progress" role="status">
            <div className="progress-track">
              <div style={{ width: `${packing ? 100 : progress * 100}%` }} />
            </div>
            <div>
              <span>{packing ? "Packing your downloads…" : stage}</span>
              <button
                className="text-link"
                onClick={() => controller.current?.abort()}
              >
                <X size={12} />
                Cancel
              </button>
            </div>
          </div>
        )}
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        {(selection.length > 10 || duration > maxExportSeconds(resolution)) && (
          <p className="error-text">
            Choose up to 10 clips and {maxExportSeconds(resolution) / 60}{" "}
            minutes total per batch to keep memory use manageable.
          </p>
        )}
        <div className="dialog-actions">
          <button
            className="button secondary"
            disabled={!results.length || busy}
            onClick={bundle}
          >
            {packing ? (
              <LoaderCircle size={16} className="spin" />
            ) : (
              <FileArchive size={16} />
            )}
            Download {results.length || ""} completed as ZIP
          </button>
          <button
            className="button primary"
            disabled={
              busy ||
              !selection.length ||
              selection.length > 10 ||
              duration > maxExportSeconds(resolution) ||
              clips.every((c) => readyIds.has(c.id)) ||
              (!sourceBlob && !snapshot.sourceUrl && !project.demo)
            }
            onClick={run}
          >
            <Play size={15} />
            {results.length ? "Continue batch" : "Export selected"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
