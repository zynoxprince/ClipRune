"use client";
import { outputDuration } from "@/lib/cuts";
import { useMemo, useRef, useState, useEffect } from "react";
import { Download, FileText, Film, Check, LoaderCircle } from "lucide-react";
import { Dialog } from "./dialog";
import type { Clip, PostCopy, Project } from "@/lib/types";
import {
  exportSize,
  maxExportSeconds,
  type ExportResolution,
  type ExportEngine,
} from "@/lib/export-settings";
import { serializeClipSubtitles } from "@/lib/clip-subtitles";
import { formatTime } from "@/lib/transcript";
import { download, safeName } from "@/lib/media";
import { draftPost } from "@/lib/social-post";
import { SharePost } from "./share-post";
import { useWakeLock } from "./use-wake-lock";
export function ExportDialog({
  project: currentProject,
  clip: currentClip,
  sourceUrl: currentSourceUrl,
  sourceBlob: currentSourceBlob,
  onEditPost,
  onClose,
}: {
  project: Project;
  clip: Clip;
  sourceUrl?: string;
  sourceBlob?: Blob;
  /** Opens the post, which may be a draft that is not saved yet. */
  onEditPost: (post: PostCopy) => void;
  onClose: () => void;
}) {
  // Video, companion subtitles, and retries must share one caption/timing
  // snapshot even when background transcription updates the open editor.
  const [snapshot] = useState(() => ({
    project: structuredClone(currentProject),
    clip: structuredClone(currentClip),
    originalProject: currentProject,
    originalClip: currentClip,
    sourceUrl: currentSourceUrl,
    sourceBlob: currentSourceBlob,
  }));
  const { project, clip, sourceBlob } = snapshot;
  const [progress, setProgress] = useState<number | null>(null),
    [error, setError] = useState(""),
    [done, setDone] = useState<File>();
  const [format, setFormat] = useState<"mp4" | "webm">("mp4");
  const [resolution, setResolution] = useState<ExportResolution>(720);
  const [engine, setEngine] = useState<ExportEngine>("auto");
  const dimensions = exportSize(project.aspect, resolution);
  const tooLong = outputDuration(clip) > maxExportSeconds(resolution);
  const [stage, setStage] = useState("Preparing your clip");
  useWakeLock(progress !== null);
  const controller = useRef<AbortController | null>(null);
  const ownedSourceUrl = useRef<string | undefined>(undefined);
  useEffect(
    () => () => {
      controller.current?.abort();
      if (ownedSourceUrl.current) URL.revokeObjectURL(ownedSourceUrl.current);
      ownedSourceUrl.current = undefined;
    },
    [],
  );
  const saved = currentClip.post;
  const post = useMemo(
    () => saved ?? draftPost(project, clip),
    [saved, project, clip],
  );
  const newerEdits =
    currentProject.updatedAt !== snapshot.originalProject.updatedAt ||
    currentProject.cues !== snapshot.originalProject.cues ||
    currentClip !== snapshot.originalClip;
  async function render() {
    if (controller.current) return;
    setError("");
    setDone(undefined);
    setProgress(0);
    const abort = new AbortController();
    controller.current = abort;
    try {
      if (sourceBlob && !ownedSourceUrl.current)
        ownedSourceUrl.current = URL.createObjectURL(sourceBlob);
      const sourceUrl = ownedSourceUrl.current ?? snapshot.sourceUrl;
      const { exportClip } = await import("@/lib/export");
      const result = await exportClip(
        project,
        clip,
        sourceUrl,
        setProgress,
        abort.signal,
        format,
        setStage,
        resolution,
        sourceBlob,
        engine,
      );
      abort.signal.throwIfAborted();
      const name = `${safeName(clip.title)}.${result.extension}`;
      download(result.blob, name);
      setDone(new File([result.blob], name, { type: result.blob.type }));
    } catch (e) {
      if (e instanceof Error && e.name !== "AbortError") setError(e.message);
    } finally {
      if (controller.current === abort) controller.current = null;
      setProgress(null);
    }
  }
  return (
    <Dialog
      title="Ready for the world"
      onClose={() => {
        controller.current?.abort();
        onClose();
      }}
    >
      <div className="export-summary">
        <div className="feature-icon">
          <Film size={22} />
        </div>
        <div>
          <h3>{clip.title}</h3>
          <span className="muted">
            {formatTime(outputDuration(clip))} · {project.aspect} · No watermark
          </span>
        </div>
      </div>
      <p className="muted">
        Export with your framing and captions baked in. No uploads, no
        watermark.
      </p>
      {newerEdits && (
        <p className="hint" role="status">
          This export keeps its original captions and framing. Close and reopen
          to include newer edits.
        </p>
      )}
      <label className="field-label" htmlFor="export-format">
        Video format
      </label>
      <select
        id="export-format"
        value={format}
        disabled={progress !== null}
        onChange={(e) => setFormat(e.target.value as "mp4" | "webm")}
      >
        <option value="mp4">MP4 · best for social platforms</option>
        <option value="webm">WebM · faster, no conversion</option>
      </select>
      <label className="field-label" htmlFor="export-engine">
        Export method
      </label>
      <select
        id="export-engine"
        value={engine}
        disabled={progress !== null}
        onChange={(event) => setEngine(event.target.value as ExportEngine)}
      >
        <option value="auto">Automatic</option>
        <option value="capture">Compatibility recording</option>
      </select>
      <p className="hint">
        Automatic renders directly when your browser supports it. Choose
        compatibility recording if automatic export has trouble with your
        source.
      </p>
      <label className="field-label" htmlFor="export-resolution">
        Resolution
      </label>
      <select
        id="export-resolution"
        value={resolution}
        disabled={progress !== null}
        onChange={(e) =>
          setResolution(Number(e.target.value) as ExportResolution)
        }
      >
        <option value="720">720p · smaller file, faster export</option>
        <option value="1080">1080p · full HD</option>
      </select>
      <p className="hint">
        {dimensions.width} × {dimensions.height} pixels · 30 fps target. A
        higher resolution uses more memory and cannot recover detail missing
        from the source.
      </p>
      {format === "mp4" && (
        <p className="hint">
          MP4 uses native H.264/AAC encoding where available, or a local video
          converter (a 31 MB download on first use). Conversion adds processing
          time and needs available device memory.
        </p>
      )}
      <div className="notice">
        <p>
          {engine === "capture" || project.demo
            ? `Compatibility recording runs in real time. Keep this tab visible and your device awake for at least ${Math.ceil(outputDuration(clip))} seconds.`
            : "Keep this tab visible until export finishes. Automatic uses direct encoding when available, with real-time recording as a fallback."}{" "}
          {project.demo
            ? "The sample exports an animated visual with captions and no audio."
            : ""}
        </p>
      </div>
      {tooLong && (
        <p className="error-text">
          Export up to {maxExportSeconds(resolution) / 60} minutes at{" "}
          {resolution}p. Shorten this clip to keep memory use manageable.
        </p>
      )}
      {progress !== null ? (
        <div className="export-progress" role="status">
          <div className="progress-track">
            <div style={{ width: `${progress * 100}%` }} />
          </div>
          <div>
            <span>
              <LoaderCircle size={15} className="spin" /> {stage}{" "}
              {Math.round(progress * 100)}%
            </span>
            <button
              className="text-link"
              onClick={() => controller.current?.abort()}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          className="button primary full"
          onClick={render}
          disabled={
            tooLong || (!sourceBlob && !snapshot.sourceUrl && !project.demo)
          }
        >
          {done ? <Check size={18} /> : <Download size={18} />}{" "}
          {done ? "Export again" : "Export video"}
        </button>
      )}
      {done && (
        <p className="success-text" role="status">
          Your video is ready. Check your browser’s downloads.
        </p>
      )}
      {done && (
        <SharePost post={post} file={done} onEdit={() => onEditPost(post)} />
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <div className="divider" />
      <h4>Take your captions with you</h4>
      <div className="button-row">
        {["SRT", "VTT"].map((type) => (
          <button
            key={type}
            disabled={!project.cues.length}
            className="button secondary"
            onClick={() =>
              download(
                new Blob(
                  [serializeClipSubtitles(project, clip, type === "VTT")],
                  { type: "text/plain;charset=utf-8" },
                ),
                `${safeName(clip.title)}.${type.toLowerCase()}`,
              )
            }
          >
            <FileText size={15} />
            {type} captions
          </button>
        ))}
      </div>
    </Dialog>
  );
}
