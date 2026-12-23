"use client";
import { outputDuration } from "@/lib/cuts";
import { useMemo, useRef, useState, useEffect, type ReactNode } from "react";
import {
  Check,
  Download,
  FileText,
  Film,
  LoaderCircle,
  Shapes,
} from "lucide-react";
import { Dialog } from "./dialog";
import type { Clip, PostCopy, Project } from "@/lib/types";
import {
  exportSize,
  maxExportSeconds,
  type ExportResolution,
  type ExportEngine,
} from "@/lib/export-settings";
import { serializeClipSubtitles } from "@/lib/clip-subtitles";
import { clipTranscript } from "@/lib/plain-transcript";
import { formatTime } from "@/lib/transcript";
import { download, safeName } from "@/lib/media";
import { draftPost } from "@/lib/social-post";
import { tellOutside } from "@/lib/done-notice";
import { needsTab } from "@/lib/export-stages";
import { hasSounds } from "@/lib/sound-mix";
import { followShare } from "@/lib/time-left";
import { FollowBeforeExport, type ClipSearchStatus } from "./follow-status";
import { GoesOn } from "./goes-on";
import { MissingPictures } from "./missing-pictures";
import { SharePost } from "./share-post";
import styles from "./export-dialog.module.css";
import { useWakeLock } from "./use-wake-lock";
import { useExportTitle } from "./use-work-title";

/** What an exported sample sounds like, which has no sound of its own. */
const heardOf = (project: Project, clip: Clip) =>
  project.music
    ? "your music"
    : hasSounds(project, clip)
      ? "your sounds"
      : "no audio";

export function ExportDialog({
  project: currentProject,
  clip: currentClip,
  sourceUrl: currentSourceUrl,
  sourceBlob: currentSourceBlob,
  search,
  onEditPost,
  onMoreShapes,
  onClose,
}: {
  project: Project;
  clip: Clip;
  sourceUrl?: string;
  sourceBlob?: Blob;
  /** Faces are still looked for in this clip. */
  search?: ClipSearchStatus;
  /** Opens the post, which may be a draft that is not saved yet. */
  onEditPost: (post: PostCopy) => void;
  /** Exports this clip in several shapes at once instead. */
  onMoreShapes: () => void;
  onClose: () => void;
}) {
  // Video, companion subtitles, and retries must share one caption/timing
  // snapshot even when background transcription updates the open editor.
  const [begun, setBegun] = useState(false);
  const now = {
    project: currentProject,
    clip: currentClip,
    sourceUrl: currentSourceUrl,
    sourceBlob: currentSourceBlob,
  };
  const [snapshot, setSnapshot] = useState(now);
  const { project, clip, sourceBlob } = snapshot;
  const newerEdits =
    currentProject.updatedAt !== project.updatedAt ||
    currentProject.cues !== project.cues ||
    currentClip !== clip;
  // Until then, somebody may still attach the video, or faces may be found.
  if (!begun && (newerEdits || currentSourceBlob !== sourceBlob))
    setSnapshot(now);
  const [progress, setProgress] = useState<number | null>(null),
    [error, setError] = useState(""),
    [done, setDone] = useState<File>();
  const [format, setFormat] = useState<"mp4" | "webm">("mp4");
  const [resolution, setResolution] = useState<ExportResolution>(720);
  const [engine, setEngine] = useState<ExportEngine>("auto");
  const dimensions = exportSize(project.aspect, resolution);
  const longest = maxExportSeconds(
    resolution,
    project.demo ? "capture" : engine,
  );
  const seconds = outputDuration(clip);
  const tooLong = seconds > longest;
  const [stage, setStage] = useState("Preparing your clip");
  const [left, setLeft] = useState<string>();
  useWakeLock(progress !== null);
  useExportTitle(progress ?? undefined, stage);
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
  async function render() {
    if (controller.current) return;
    setBegun(true);
    setError("");
    setDone(undefined);
    setProgress(0);
    setLeft(undefined);
    const timeLeft = followShare();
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
        (share) => {
          setProgress(share);
          setLeft(timeLeft(share));
        },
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
      tellOutside("Your video is ready", clip.title);
    } catch (e) {
      // Only a person who cancels knows why nothing happens.
      if (!abort.signal.aborted) {
        setError(
          e instanceof Error && e.message
            ? e.message
            : "The export stopped. Try again, or choose compatibility recording.",
        );
        tellOutside("The export stopped", clip.title);
      }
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
            {formatTime(seconds)} · {project.aspect} · No watermark
          </span>
          {progress === null && (
            <button className="text-link" onClick={onMoreShapes}>
              <Shapes size={13} aria-hidden="true" /> Get it in other shapes too
            </button>
          )}
        </div>
      </div>
      {!begun && search && <FollowBeforeExport {...search} />}
      {begun && newerEdits && (
        <p className="hint" role="status">
          This export keeps its original captions and framing. Close and reopen
          to include newer edits.
        </p>
      )}
      <MissingPictures project={project} clips={[clip]} />
      {done && (
        <SharePost post={post} file={done} onEdit={() => onEditPost(post)} />
      )}
      <div className="two-columns">
        <div>
          <label className="field-label" htmlFor="export-format">
            Video format
          </label>
          <select
            id="export-format"
            value={format}
            disabled={progress !== null}
            onChange={(e) => setFormat(e.target.value as "mp4" | "webm")}
          >
            <option value="mp4">MP4 · to share</option>
            <option value="webm">WebM · faster</option>
          </select>
        </div>
        <div>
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
            <option value="720">720p · faster</option>
            <option value="1080">1080p · full HD</option>
          </select>
        </div>
      </div>
      <p className="hint">
        {dimensions.width} × {dimensions.height} pixels at 30 fps.{" "}
        {format === "mp4" &&
          "Browsers that cannot write MP4 themselves first load a converter (31 MB, once), and take longer."}
      </p>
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
        {engine === "capture" || project.demo
          ? `Compatibility recording runs in real time. Keep this tab visible and your device awake for at least ${Math.ceil(seconds)} seconds.`
          : "Automatic is the fastest way your browser has. If something looks wrong, try compatibility recording."}{" "}
        {project.demo &&
          `The sample exports an animated visual with captions and ${heardOf(project, clip)}.`}
      </p>
      <div className="divider" />
      <h4>Take your captions with you</h4>
      <div className={styles.files}>
        <CaptionFile
          clip={clip}
          type="srt"
          content={() => serializeClipSubtitles(project, clip)}
          disabled={!project.cues.length}
        >
          SRT captions
        </CaptionFile>
        <CaptionFile
          clip={clip}
          type="vtt"
          content={() => serializeClipSubtitles(project, clip, true)}
          disabled={!project.cues.length}
        >
          VTT captions
        </CaptionFile>
        <CaptionFile
          clip={clip}
          type="txt"
          content={() => clipTranscript(project, clip)}
          disabled={!project.cues.length}
        >
          Text
        </CaptionFile>
      </div>
      <div className="dialog-footer">
        {tooLong && (
          <p className="error-text">
            {engine === "capture" ? "A recording" : "A video"} can be up to{" "}
            {longest / 60} minutes long at {resolution}p.{" "}
            {seconds <= maxExportSeconds(720, engine)
              ? "Choose 720p or shorten this clip."
              : engine === "capture" && seconds <= maxExportSeconds(resolution)
                ? "Choose the automatic method or shorten this clip."
                : "Shorten this clip."}
          </p>
        )}
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        {done && (
          <p className="success-text" role="status">
            Your video is ready. Check your browser’s downloads.
          </p>
        )}
        {progress !== null ? (
          <>
            <div className="export-progress" role="status">
              <div className="progress-track">
                <div style={{ width: `${progress * 100}%` }} />
              </div>
              <div>
                <span>
                  <LoaderCircle size={15} className="spin" /> {stage}{" "}
                  {Math.round(progress * 100)}%{left && ` · ${left}`}
                </span>
                <button
                  className="text-link"
                  onClick={() => controller.current?.abort()}
                >
                  Cancel
                </button>
              </div>
            </div>
            <GoesOn
              recording={
                engine === "capture" || !!project.demo || needsTab(stage)
              }
            />
          </>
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
      </div>
    </Dialog>
  );
}

function CaptionFile({
  clip,
  type,
  content,
  disabled,
  children,
}: {
  clip: Clip;
  type: string;
  content: () => string;
  disabled: boolean;
  children: ReactNode;
}) {
  return (
    <button
      disabled={disabled}
      className="button secondary"
      onClick={() =>
        download(
          new Blob([content()], { type: "text/plain;charset=utf-8" }),
          `${safeName(clip.title)}.${type}`,
        )
      }
    >
      <FileText size={15} aria-hidden="true" />
      {children}
    </button>
  );
}
