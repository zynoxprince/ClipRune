"use client";
import { useEffect, useMemo, useState } from "react";
import {
  Check,
  FileArchive,
  FolderDown,
  LoaderCircle,
  Play,
  X,
} from "lucide-react";
import { chaptersIn } from "@/lib/chapters";
import { clipIn, shownLanguage } from "@/lib/clip-languages";
import { outputDuration } from "@/lib/cuts";
import {
  keepExportChoices,
  suited,
  type ExportKind,
} from "@/lib/export-choices";
import { BATCH_ARCHIVE_MAX_BYTES, BATCH_MAX_CLIPS } from "@/lib/export-budget";
import { canPickFolder, pickFolder } from "@/lib/export-folder";
import { needsTab } from "@/lib/export-stages";
import {
  largestBytes,
  maxExportSeconds,
  soundBytes,
} from "@/lib/export-settings";
import {
  videoName,
  videosOf,
  wantedOf,
  type BatchVideo,
  type LanguageChoice,
  type Several,
  type ShapeChoice,
} from "@/lib/export-shapes";
import { fileSize } from "@/lib/file-size";
import { download } from "@/lib/media";
import type { Seen } from "@/lib/direct-views";
import type { LanguageName } from "@/lib/languages";
import { missingIn } from "@/lib/missing-words";
import { canShare, shareVideo } from "@/lib/share";
import { captionText } from "@/lib/post-copy";
import { formatTime } from "@/lib/transcript";
import { isDrawn, sourceWord, type Project } from "@/lib/types";
import {
  BatchClip,
  LanguagePicker,
  ShapePicker,
  type VideoState,
} from "./batch-videos";
import { Dialog } from "./dialog";
import {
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
import { NotTranslated } from "./translation-parts";
import { useBatchExport } from "./use-batch-export";
import { MAX_STILLS, stillTime, useSourceStills } from "./use-source-stills";
import styles from "./batch-export-dialog.module.css";

/** From here on it matters how much room there is, above all on phones. */
const WORTH_A_WORD_BYTES = 500 * 1024 * 1024;

export function BatchExportDialog({
  project: currentProject,
  sourceUrl: currentSourceUrl,
  sourceBlob: currentSourceBlob,
  seen: currentSeen,
  search,
  only,
  onTranslate,
  onClose,
}: {
  project: Project;
  sourceUrl?: string;
  sourceBlob?: Blob;
  /** Clips that follow what happens in them do so in every shape. */
  seen?: Seen;
  /** Something is still looked for. */
  search?: ClipSearchStatus;
  /** Starts with this clip instead of all of them. */
  only?: string;
  onTranslate: (language: LanguageName) => void;
  onClose: () => void;
}) {
  // A batch owns its render inputs until this dialog closes. Background speech
  // may update the editor while clips finish, but sidecars and retries must
  // still describe the same videos. Blob bytes are immutable and need no copy.
  const [begun, setBegun] = useState(false);
  const now = {
    project: currentProject,
    sourceUrl: currentSourceUrl,
    sourceBlob: currentSourceBlob,
    seen: currentSeen,
  };
  const [snapshot, setSnapshot] = useState(now);
  const { project, sourceUrl, sourceBlob, seen } = snapshot;
  const newerEdits = currentProject !== project;
  // Until then, somebody may still attach the video, or faces may be found.
  if (!begun && (newerEdits || currentSourceBlob !== sourceBlob))
    setSnapshot(now);
  const [selection, setSelection] = useState<string[]>(() =>
    only ? [only] : project.clips.slice(0, BATCH_MAX_CLIPS).map(({ id }) => id),
  );
  const [shapes, setShapes] = useState<ShapeChoice[]>(["own"]);
  const [languages, setLanguages] = useState<LanguageChoice[]>(["own"]);
  const [settings, change] = useExportSettings(() =>
    suited(
      project.clips
        .filter(({ id }) => selection.includes(id))
        .map(outputDuration),
    ),
  );
  const { kind, resolution, engine } = settings;
  const isVideo = kind === "video";
  const [folders] = useState(canPickFolder);
  const [folder, setFolder] = useState<FileSystemDirectoryHandle>();
  const [warned, setWarned] = useState("");
  const batch = useBatchExport({ project, sourceUrl, sourceBlob });
  const { finished, kept, unsaved, work, turn, error, setError } = batch;
  const busy = !!work;
  if (busy && !begun) setBegun(true);
  const started = finished.size > 0;
  const fields = { settings, disabled: busy || started, onChange: change };
  // Nobody hears a shape, or in which language the captions are.
  const several = {
    shapes: isVideo && shapes.length > 1,
    languages: isVideo && languages.length > 1,
  };

  /** What each clip becomes, whether it is chosen or not. */
  const made = useMemo(
    () =>
      new Map(
        project.clips.map((clip) => [
          clip.id,
          isVideo
            ? videosOf(project, clip, shapes, seen, languages)
            : videosOf(project, clip, ["own"]),
        ]),
      ),
    [project, isVideo, shapes, languages, seen],
  );
  const clips = project.clips.filter(({ id }) => selection.includes(id));
  const chaptered = useMemo(
    () =>
      new Set(
        project.clips.filter((clip) => chaptersIn(project, clip).length > 1),
      ),
    [project],
  );
  const videos = clips.flatMap(({ id }) => made.get(id) ?? []);
  const seconds = (list: BatchVideo[]) =>
    list.reduce((total, { clip }) => total + outputDuration(clip), 0);
  const waiting = videos.filter(({ key }) => !finished.has(key));
  const longest = maxExportSeconds(
    resolution,
    project.demo ? "capture" : engine,
  );
  const tooLong =
    isVideo && clips.find((clip) => outputDuration(clip) > longest);
  // What is in a folder already takes no room in the ZIP.
  const zipped = videos.filter(
    ({ key }) => !finished.has(key) || finished.get(key)?.blob,
  );
  const bytes = (list: BatchVideo[]) =>
    isVideo
      ? largestBytes(seconds(list), resolution)
      : soundBytes(seconds(list), settings.sound);
  const tooMuch =
    new Set(zipped.map(({ clip }) => clip.id)).size > BATCH_MAX_CLIPS ||
    (isVideo
      ? seconds(zipped) > maxExportSeconds(resolution)
      : bytes(zipped) > BATCH_ARCHIVE_MAX_BYTES);
  const possible =
    waiting.length > 0 &&
    !busy &&
    !tooLong &&
    (sourceBlob || sourceUrl || project.demo);

  const moments = useMemo(
    () => project.clips.slice(0, MAX_STILLS).map(stillTime),
    [project],
  );
  const stills = useSourceStills(
    isDrawn(project) ? undefined : sourceUrl,
    moments,
    busy,
  );
  const missing = useMemo(
    () =>
      begun
        ? []
        : missingIn(
            project,
            selection.flatMap((id) => made.get(id) ?? []),
          ),
    [begun, project, selection, made],
  );
  const nameOf = (video: BatchVideo, extension: string) =>
    `${videoName(project, video, several.shapes ? video.aspect : undefined)}.${extension}`;
  // Phones hand a video straight to the app it is meant for.
  const files = useMemo(
    () =>
      new Map(
        kept.flatMap(({ key, clip, blob, extension }) => {
          const name = `${videoName(project, { clip })}.${extension}`;
          const file = new File([blob!], name, { type: blob!.type });
          return canShare(file) ? [[key, file] as const] : [];
        }),
      ),
    [project, kept],
  );
  async function share({ key, clip }: BatchVideo, file: File) {
    const { post } = clipIn(clip, shownLanguage(project, clip));
    const text = post ? captionText(post) : "";
    const title = post?.title || clip.title;
    const outcome = await shareVideo(file, { title, text });
    if (outcome === "shared") batch.markSaved([key]);
    setError(
      outcome === "failed"
        ? `Sharing did not work here. Download the ${kind} instead.`
        : "",
    );
  }
  function stateOf(video: BatchVideo): VideoState {
    const { key } = video;
    if (turn?.key === key) return { progress: turn.progress };
    const result = finished.get(key);
    if (!result) return {};
    const { blob, extension } = result;
    if (!blob) return { saved: true };
    const file = files.get(key);
    return {
      onDownload: () => {
        download(blob, nameOf(video, extension));
        batch.markSaved([key]);
      },
      onShare: file && (() => void share(video, file)),
    };
  }
  /** Whether finished videos would have no place in a batch of only these. */
  function loses(shapes: ShapeChoice[], languages: LanguageChoice[]) {
    const rest = new Set(
      clips.flatMap((clip) =>
        wantedOf(project, clip, shapes, languages).map(({ key }) => key),
      ),
    );
    return [...finished.keys()].some((key) => !rest.has(key));
  }
  const places = [
    ...new Set(
      [...finished.values()].flatMap(({ folder: name }) => name ?? []),
    ),
  ];
  function run(into?: FileSystemDirectoryHandle) {
    keepExportChoices(settings);
    return batch.run(videos, settings, several, into);
  }
  async function runIntoFolder() {
    setError("");
    try {
      const picked = await pickFolder();
      if (!picked) return;
      setFolder(picked);
      await run(picked);
    } catch (reason) {
      setError((reason as Error).message);
    }
  }

  const risk =
    work === "making"
      ? "This batch is not finished."
      : unsaved
        ? `${unsaved === 1 ? `A finished ${kind} is` : `${unsaved} finished ${kind}s are`} not downloaded yet.`
        : "";
  function leave() {
    batch.cancel();
    onClose();
  }
  useEffect(() => {
    if (!risk) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [risk]);

  const choosable = folders
    ? project.clips
    : project.clips.slice(0, BATCH_MAX_CLIPS);
  return (
    <Dialog
      title="A whole batch of good ideas"
      // Asks once: a stray click beside the dialog must not cost the videos.
      onClose={() => (risk && warned !== risk ? setWarned(risk) : leave())}
      wide
    >
      <p className="muted">
        Every clip you choose becomes a finished{" "}
        {isVideo ? "video" : "file with only its sound"}. Download them one by
        one, or all together with their captions and posts.
      </p>
      {!begun && search && <FollowBeforeExport {...search} />}
      {begun && newerEdits && (
        <p className="hint" role="status">
          This batch keeps its original captions and framing. Close and reopen
          to include newer edits.
        </p>
      )}
      <MissingPictures project={project} clips={clips} onlyHeard={!isVideo} />
      <KindChoice {...fields} several />
      {isVideo && (
        <>
          <ShapePicker
            project={project}
            chosen={shapes}
            disabled={busy}
            loses={(rest) => loses(rest, languages)}
            onChange={setShapes}
          />
          <LanguagePicker
            project={project}
            chosen={languages}
            disabled={busy}
            loses={(rest) => loses(shapes, rest)}
            onChange={setLanguages}
          />
          {missing.map((which) => (
            <p className="hint" key={which.language}>
              <NotTranslated {...which} onTranslate={onTranslate} />
            </p>
          ))}
        </>
      )}
      {isVideo ? (
        <div className={styles.settings}>
          <VideoFormatField {...fields} label="Format" />
          <ResolutionField {...fields} />
          <MethodField {...fields} />
        </div>
      ) : (
        <SoundFormatField
          {...fields}
          seconds={seconds(videos)}
          several
          hasChapters={clips.some((clip) => chaptered.has(clip))}
        />
      )}
      <div className={styles.heading}>
        <span>
          {[
            `${clips.length} selected`,
            videos.length > clips.length && `${videos.length} videos`,
            formatTime(seconds(videos)),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
        {project.clips.length > 1 && !started && (
          <button
            className="text-link"
            disabled={busy}
            onClick={() =>
              setSelection(clips.length ? [] : choosable.map(({ id }) => id))
            }
          >
            {clips.length
              ? "Choose none"
              : choosable.length < project.clips.length
                ? `Choose the first ${BATCH_MAX_CLIPS}`
                : "Choose all"}
          </button>
        )}
      </div>
      <ul className={`batch-list ${styles.list}`} aria-label="Clips to export">
        {project.clips.map((clip) => {
          const own = made.get(clip.id) ?? [];
          return (
            <BatchClip
              key={clip.id}
              project={project}
              clip={clip}
              videos={own}
              resolution={isVideo ? resolution : undefined}
              checked={selection.includes(clip.id)}
              disabled={busy || own.some(({ key }) => finished.has(key))}
              several={several}
              still={stills.get(stillTime(clip))}
              stateOf={stateOf}
              onToggle={(checked) =>
                setSelection(
                  checked
                    ? [...selection, clip.id]
                    : selection.filter((id) => id !== clip.id),
                )
              }
            />
          );
        })}
      </ul>
      <div className="dialog-footer">
        {busy && (
          <div className="export-progress" role="status">
            <div className="progress-track">
              <div
                style={{
                  width: `${work === "packing" ? 100 : (turn?.share ?? 0) * 100}%`,
                }}
              />
            </div>
            <div>
              <span>
                {work === "packing"
                  ? "Packing your downloads…"
                  : [
                      turn &&
                        turn.of > 1 &&
                        `${isVideo ? "Video" : "Sound"} ${turn.number} of ${turn.of}`,
                      batch.stage,
                      turn?.left,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
              </span>
              <button className="text-link" onClick={batch.cancel}>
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
        {risk && warned === risk && (
          <p className={`error-text ${styles.leave}`} role="alert">
            {risk}
            <button className="text-link" onClick={leave}>
              Close anyway
            </button>
          </p>
        )}
        {work === "making" ? (
          <GoesOn
            recording={
              isVideo &&
              (engine === "capture" || !!project.demo || needsTab(batch.stage))
            }
          />
        ) : (
          <Advice
            missing={
              sourceBlob || sourceUrl || project.demo
                ? undefined
                : sourceWord(project)
            }
            choose={
              isVideo && !shapes.length
                ? "shape"
                : isVideo && !languages.length
                  ? "language"
                  : undefined
            }
            kind={kind}
            several={several}
            tooLong={
              tooLong
                ? { title: tooLong.title, minutes: longest / 60 }
                : undefined
            }
            tooMuch={tooMuch && !folder}
            most={
              isVideo
                ? `${maxExportSeconds(resolution) / 60} minutes`
                : fileSize(BATCH_ARCHIVE_MAX_BYTES)
            }
            room={folder ? 0 : bytes(waiting)}
            folders={folders}
            onOnlySound={() => change({ kind: "sound" })}
          />
        )}
        {folder && !busy && !error && !waiting.length && (
          <p className="success-text" role="status">
            Everything is in your folder{places.length > 1 && "s"}{" "}
            {places.map((name) => `“${name}”`).join(" and ")}.
          </p>
        )}
        {work !== "making" && (
          <div className={`dialog-actions ${styles.actions}`}>
            {folders && waiting.length > 0 && (
              <button
                className={`button ${tooMuch && !folder ? "primary" : "secondary"}`}
                title={`Writes each ${kind} to your disk as soon as it is ready`}
                disabled={!possible}
                onClick={() => void runIntoFolder()}
              >
                <FolderDown size={16} /> Save into a folder…
              </button>
            )}
            {kept.length > 0 && (
              <button
                className={`button ${waiting.length || !unsaved ? "secondary" : "primary"}`}
                disabled={busy}
                onClick={() => void batch.bundle(several)}
              >
                {busy ? (
                  <LoaderCircle size={16} className="spin" />
                ) : (
                  <FileArchive size={16} />
                )}
                Download {kept.length} completed as ZIP
              </button>
            )}
            {waiting.length > 0 || !started ? (
              <button
                className={`button ${tooMuch && !folder ? "secondary" : "primary"}`}
                disabled={!possible || (tooMuch && !folder)}
                onClick={() => void run(folder)}
              >
                <Play size={15} />
                {started ? "Continue batch" : "Export selected"}
              </button>
            ) : (
              !unsaved &&
              !busy && (
                <button className="button primary" onClick={leave}>
                  <Check size={16} /> Done
                </button>
              )
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** What is in the way of a batch, or might get there. */
function Advice({
  missing,
  choose,
  kind,
  several,
  tooLong,
  tooMuch,
  most,
  room,
  folders,
  onOnlySound,
}: {
  /** What clips are made of, if it is not there. */
  missing?: string;
  /** There are no videos without one of these. */
  choose?: "shape" | "language";
  kind: ExportKind;
  several: Several;
  tooLong?: { title: string; minutes: number };
  tooMuch: boolean;
  /** How much of it fits into one ZIP. */
  most: string;
  /** Bytes that all of it can take until it is downloaded. */
  room: number;
  folders: boolean;
  /** Sounds can be as long as anybody likes. */
  onOnlySound: () => void;
}) {
  if (missing)
    return (
      <p className="error-text">Attach the source {missing} to export it.</p>
    );
  if (choose)
    return <p className="error-text">Choose at least one {choose}.</p>;
  if (tooLong)
    return (
      <p className="error-text">
        “{tooLong.title}” is longer than {tooLong.minutes} minutes. Shorten it
        or leave it out.{" "}
        <button className="text-link" onClick={onOnlySound}>
          Export only the sounds
        </button>
      </p>
    );
  if (tooMuch)
    return folders ? (
      <p className="hint">
        One ZIP has room for {BATCH_MAX_CLIPS} clips and {most} of {kind}. Save
        into a folder to make all of this at once.
      </p>
    ) : (
      <p className="error-text">
        Choose up to {BATCH_MAX_CLIPS} clips and {most} of {kind} per batch.{" "}
        {several.shapes && "Every shape counts."}{" "}
        {several.languages && "Every language counts."}
      </p>
    );
  if (room > WORTH_A_WORD_BYTES)
    return (
      <p className="hint">
        These {kind}s can take up to {fileSize(room)} of your device until you
        have downloaded them.
      </p>
    );
  return null;
}
