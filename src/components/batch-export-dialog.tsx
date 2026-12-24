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
import { clipIn, shownLanguage } from "@/lib/clip-languages";
import { outputDuration } from "@/lib/cuts";
import { BATCH_MAX_CLIPS } from "@/lib/export-budget";
import { canPickFolder, pickFolder } from "@/lib/export-folder";
import { needsTab } from "@/lib/export-stages";
import {
  largestBytes,
  maxExportSeconds,
  type ExportEngine,
  type ExportResolution,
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
import { isDrawn, type Project } from "@/lib/types";
import {
  BatchClip,
  LanguagePicker,
  ShapePicker,
  type VideoState,
} from "./batch-videos";
import { Dialog } from "./dialog";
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
  const [format, setFormat] = useState<"mp4" | "webm">("mp4");
  const [resolution, setResolution] = useState<ExportResolution>(720);
  const [engine, setEngine] = useState<ExportEngine>("auto");
  const [folders] = useState(canPickFolder);
  const [folder, setFolder] = useState<FileSystemDirectoryHandle>();
  const [warned, setWarned] = useState("");
  const batch = useBatchExport({ project, sourceUrl, sourceBlob });
  const { finished, kept, unsaved, work, turn, error, setError } = batch;
  const busy = !!work;
  if (busy && !begun) setBegun(true);
  const started = finished.size > 0;
  const several = {
    shapes: shapes.length > 1,
    languages: languages.length > 1,
  };

  /** What each clip becomes, whether it is chosen or not. */
  const made = useMemo(
    () =>
      new Map(
        project.clips.map((clip) => [
          clip.id,
          videosOf(project, clip, shapes, seen, languages),
        ]),
      ),
    [project, shapes, languages, seen],
  );
  const clips = project.clips.filter(({ id }) => selection.includes(id));
  const videos = clips.flatMap(({ id }) => made.get(id) ?? []);
  const seconds = (list: BatchVideo[]) =>
    list.reduce((total, { clip }) => total + outputDuration(clip), 0);
  const waiting = videos.filter(({ key }) => !finished.has(key));
  const longest = maxExportSeconds(
    resolution,
    project.demo ? "capture" : engine,
  );
  const tooLong = clips.find((clip) => outputDuration(clip) > longest);
  // What is in a folder already takes no room in the ZIP.
  const zipped = videos.filter(
    ({ key }) => !finished.has(key) || finished.get(key)?.blob,
  );
  const tooMuch =
    new Set(zipped.map(({ clip }) => clip.id)).size > BATCH_MAX_CLIPS ||
    seconds(zipped) > maxExportSeconds(resolution);
  const largest = largestBytes(seconds(waiting), resolution);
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
        ? "Sharing did not work here. Download the video instead."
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
  const settings = { format, resolution, engine };
  async function runIntoFolder() {
    setError("");
    try {
      const picked = await pickFolder();
      if (!picked) return;
      setFolder(picked);
      await batch.run(videos, settings, several, picked);
    } catch (reason) {
      setError((reason as Error).message);
    }
  }

  const risk =
    work === "making"
      ? "This batch is not finished."
      : unsaved
        ? `${unsaved === 1 ? "A finished video is" : `${unsaved} finished videos are`} not downloaded yet.`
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
        Every clip you choose becomes a finished video. Download them one by
        one, or all together with their captions and posts.
      </p>
      {!begun && search && <FollowBeforeExport {...search} />}
      {begun && newerEdits && (
        <p className="hint" role="status">
          This batch keeps its original captions and framing. Close and reopen
          to include newer edits.
        </p>
      )}
      <MissingPictures project={project} clips={clips} />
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
      <div className={styles.settings}>
        <div>
          <label className="field-label" htmlFor="batch-format">
            Format
          </label>
          <select
            id="batch-format"
            disabled={busy || started}
            value={format}
            onChange={(e) => setFormat(e.target.value as "mp4" | "webm")}
          >
            <option value="mp4">MP4 · to share</option>
            <option value="webm">WebM · faster</option>
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="batch-resolution">
            Resolution
          </label>
          <select
            id="batch-resolution"
            value={resolution}
            disabled={busy || started}
            onChange={(e) =>
              setResolution(Number(e.target.value) as ExportResolution)
            }
          >
            <option value="720">720p · faster</option>
            <option value="1080">1080p · full HD</option>
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="batch-engine">
            Export method
          </label>
          <select
            id="batch-engine"
            value={engine}
            disabled={busy || started}
            onChange={(event) => setEngine(event.target.value as ExportEngine)}
          >
            <option value="auto">Automatic</option>
            <option value="capture">Compatibility recording</option>
          </select>
        </div>
      </div>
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
              resolution={resolution}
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
                        `Video ${turn.number} of ${turn.of}`,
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
              engine === "capture" || !!project.demo || needsTab(batch.stage)
            }
          />
        ) : (
          <Advice
            source={!!(sourceBlob || sourceUrl || project.demo)}
            choose={
              !shapes.length
                ? "shape"
                : !languages.length
                  ? "language"
                  : undefined
            }
            several={several}
            tooLong={tooLong && { title: tooLong.title, minutes: longest / 60 }}
            tooMuch={tooMuch && !folder}
            minutes={maxExportSeconds(resolution) / 60}
            room={folder ? 0 : largest}
            folders={folders}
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
                title="Writes each video to your disk as soon as it is ready"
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
                onClick={() =>
                  void batch.run(videos, settings, several, folder)
                }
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
  source,
  choose,
  several,
  tooLong,
  tooMuch,
  minutes,
  room,
  folders,
}: {
  /** Whether there is a video to make clips from. */
  source: boolean;
  /** There are no videos without one of these. */
  choose?: "shape" | "language";
  several: Several;
  tooLong?: { title: string; minutes: number };
  tooMuch: boolean;
  /** How much video fits into one ZIP. */
  minutes: number;
  /** Bytes that the videos can take until they are downloaded. */
  room: number;
  folders: boolean;
}) {
  if (!source)
    return <p className="error-text">Attach the source video to export it.</p>;
  if (choose)
    return <p className="error-text">Choose at least one {choose}.</p>;
  if (tooLong)
    return (
      <p className="error-text">
        “{tooLong.title}” is longer than {tooLong.minutes} minutes. Shorten it
        or leave it out.
      </p>
    );
  if (tooMuch)
    return folders ? (
      <p className="hint">
        One ZIP has room for {BATCH_MAX_CLIPS} clips and {minutes} minutes of
        video. Save into a folder to make all of this at once.
      </p>
    ) : (
      <p className="error-text">
        Choose up to {BATCH_MAX_CLIPS} clips and {minutes} minutes of video per
        batch. {several.shapes && "Every shape counts."}{" "}
        {several.languages && "Every language counts."}
      </p>
    );
  if (room > WORTH_A_WORD_BYTES)
    return (
      <p className="hint">
        These videos can take up to {fileSize(room)} of your device until you
        have downloaded them.
      </p>
    );
  return null;
}
