"use client";
import { chaptersIn } from "@/lib/chapters";
import { clipIn, languagesIn, shownLanguage } from "@/lib/clip-languages";
import { outputDuration } from "@/lib/cuts";
import { useMemo, useRef, useState, useEffect } from "react";
import {
  AudioLines,
  Check,
  Download,
  Film,
  LoaderCircle,
  Shapes,
} from "lucide-react";
import { Dialog } from "./dialog";
import type { Clip, PostCopy, Project } from "@/lib/types";
import { formatOf, keepExportChoices, suited } from "@/lib/export-choices";
import { exportSize, maxExportSeconds } from "@/lib/export-settings";
import { formatTime } from "@/lib/transcript";
import { download, safeName } from "@/lib/media";
import { draftPost } from "@/lib/social-post";
import { tellOutside } from "@/lib/done-notice";
import { needsTab } from "@/lib/export-stages";
import { hasSounds } from "@/lib/sound-mix";
import { followShare } from "@/lib/time-left";
import { CaptionFiles } from "./caption-files";
import {
  CONVERTERS,
  KindChoice,
  MethodField,
  ResolutionField,
  SoundFormatField,
  useExportSettings,
  VideoFormatField,
} from "./export-fields";
import { FollowBeforeExport, type ClipSearchStatus } from "./follow-status";
import { GoesOn } from "./goes-on";
import { MissingPictures } from "./missing-pictures";
import { MoreOptions } from "./more-options";
import { SharePost } from "./share-post";
import { useWakeLock } from "./use-wake-lock";
import { useExportTitle } from "./use-work-title";
import { WorkProgress } from "./work-progress";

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
  onlySound = false,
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
  /** Begins with a file that has no picture. */
  onlySound?: boolean;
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
  const seconds = outputDuration(clip);
  const hasChapters = useMemo(
    () => chaptersIn(project, clip).length > 1,
    [project, clip],
  );
  const [settings, change] = useExportSettings(() => ({
    ...suited([seconds]),
    ...(onlySound && { kind: "sound" }),
  }));
  const { kind, resolution, engine } = settings;
  const isVideo = kind === "video";
  const fields = { settings, disabled: progress !== null, onChange: change };
  const dimensions = exportSize(project.aspect, resolution);
  const longest = maxExportSeconds(
    resolution,
    project.demo ? "capture" : engine,
  );
  const tooLong = isVideo && seconds > longest;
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
  const saved = clipIn(currentClip, shownLanguage(currentProject)).post;
  const hasLanguages = languagesIn(currentProject).length > 0;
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
    keepExportChoices(settings);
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
        formatOf(settings),
        setStage,
        resolution,
        sourceBlob,
        engine,
      );
      abort.signal.throwIfAborted();
      const name = `${safeName(clip.title)}.${result.extension}`;
      download(result.blob, name);
      setDone(new File([result.blob], name, { type: result.blob.type }));
      tellOutside(`Your ${kind} is ready`, clip.title);
    } catch (e) {
      // Only a person who cancels knows why nothing happens.
      if (!abort.signal.aborted) {
        setError(
          e instanceof Error && e.message
            ? e.message
            : isVideo
              ? "The export stopped. Try again, or choose compatibility recording."
              : "The export stopped. Try again, or choose another format.",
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
          {isVideo ? <Film size={22} /> : <AudioLines size={22} />}
        </div>
        <div>
          <h3>{clip.title}</h3>
          <span className="muted">
            {formatTime(seconds)} · {isVideo && `${project.aspect} · `}No
            watermark
          </span>
          {isVideo && progress === null && (
            <button className="text-link" onClick={onMoreShapes}>
              <Shapes size={13} aria-hidden="true" /> Get it in other shapes{" "}
              {hasLanguages && "and languages "}too
            </button>
          )}
        </div>
      </div>
      {!begun && isVideo && search && <FollowBeforeExport {...search} />}
      {begun && newerEdits && (
        <p className="hint" role="status">
          This export keeps its original captions and framing. Close and reopen
          to include newer edits.
        </p>
      )}
      <MissingPictures project={project} clips={[clip]} onlyHeard={!isVideo} />
      {done && (
        <SharePost
          post={post}
          file={done}
          word={kind}
          onEdit={() => onEditPost(post)}
        />
      )}
      <KindChoice
        {...fields}
        onChange={(changes) => {
          change(changes);
          setDone(undefined);
          setError("");
        }}
      />
      {isVideo ? (
        <>
          <div className="two-columns">
            <VideoFormatField {...fields} />
            <ResolutionField {...fields} />
          </div>
          <p className="hint">
            {dimensions.width} × {dimensions.height} pixels at 30 fps.{" "}
            {project.demo &&
              `The sample exports an animated visual with captions and ${heardOf(project, clip)}. `}
            {(engine === "capture" || project.demo) &&
              `Compatibility recording runs in real time. Keep this tab visible and your device awake for at least ${Math.ceil(seconds)} seconds.`}
          </p>
          <MoreOptions
            title="If something looks wrong"
            state={engine === "capture" ? "Compatibility recording" : undefined}
            opens={engine === "capture"}
          >
            <MethodField {...fields} />
            <p className="hint">
              Automatic is the fastest way your browser has.{" "}
              {CONVERTERS[settings.video]}
            </p>
          </MoreOptions>
        </>
      ) : (
        <SoundFormatField
          {...fields}
          seconds={seconds}
          hasChapters={hasChapters}
        />
      )}
      <div className="divider" />
      <CaptionFiles project={project} clip={clip} />
      <div className="dialog-footer">
        {tooLong && (
          <p className="error-text">
            {engine === "capture" ? "A recording" : "A video"} can be up to{" "}
            {longest / 60} minutes long at {resolution}p.{" "}
            {seconds <= maxExportSeconds(720, engine)
              ? "Choose 720p or shorten this clip."
              : engine === "capture" && seconds <= maxExportSeconds(resolution)
                ? "Choose the automatic method or shorten this clip."
                : "Shorten this clip."}{" "}
            <button
              className="text-link"
              onClick={() => change({ kind: "sound" })}
            >
              Export only its sound
            </button>
          </p>
        )}
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        {done && (
          <p className="success-text" role="status">
            Your {kind} is ready. Check your browser’s downloads.
          </p>
        )}
        {progress !== null ? (
          <>
            <WorkProgress share={progress}>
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
            </WorkProgress>
            <GoesOn
              recording={
                isVideo &&
                (engine === "capture" || !!project.demo || needsTab(stage))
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
            {done ? "Export again" : `Export ${kind}`}
          </button>
        )}
      </div>
    </Dialog>
  );
}
