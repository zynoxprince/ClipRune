"use client";
import { useState } from "react";
import { fitsOneClip } from "@/lib/export-settings";
import type { Arrangement } from "@/lib/moves";
import { partRanges } from "@/lib/parts";
import { describeLoss } from "@/lib/project-videos";
import type { NewcomersAs } from "@/lib/rearrange";
import type { SourceFile } from "@/lib/source-file";
import { sourceWord, type Clip, type Project } from "@/lib/types";
import { Choice } from "./controls";
import { Dialog } from "./dialog";
import { CLIP_LIMIT, explainWork, joinTitle } from "./join-dialog";
import {
  counted,
  JoinList,
  JoinProgress,
  SoundsBeside,
  type Drops,
} from "./join-list";
import { useClosing } from "./use-closing";
import {
  chosen,
  chosenFiles,
  lengthOf,
  partsOf,
  useJoining,
  type Chosen,
} from "./use-joining";
import { useWakeLock } from "./use-wake-lock";
import { useWorkTitle } from "./use-work-title";
import styles from "./videos-dialog.module.css";

type Answer = "clips" | "part" | "nothing";

/** The videos that a project is made of: more of them, or another order. */
export function VideosDialog({
  project,
  media,
  files,
  clip,
  drops,
  busy,
  onClose,
  onApart,
  onOver,
  onSounds,
  onChange,
}: {
  project: Project;
  media: Blob;
  /** Those that somebody wants to add. */
  files: readonly File[];
  /** The selected one, which new videos can become a part of. */
  clip?: Clip;
  drops: Drops;
  /** The project is on its way to have them. */
  busy: boolean;
  onClose: () => void;
  /** Starts a new project with these files instead. */
  onApart: (files: readonly File[]) => void;
  /** Shows them over the selected clip instead. */
  onOver: (files: readonly File[]) => void;
  /** They are what other recorders heard at the same time. */
  onSounds: (files: readonly File[]) => void;
  /** Rejects if there is no room for them. */
  onChange: (
    source: SourceFile,
    order: Arrangement,
    as: NewcomersAs,
    sounds: readonly File[],
  ) => Promise<void>;
}) {
  const [parts] = useState(() => partsOf(project, media));
  const joining = useJoining(() => [...parts, ...chosen(files)], { project });
  const { entries, looking, progress } = joining;
  const [answer, setAnswer] = useState<Answer>(() =>
    clip && isAllOf(clip, project) ? "part" : "clips",
  );
  const [problem, setProblem] = useState("");
  const working = !!progress || busy;
  const word = sourceWord(project);
  const added = entries.filter(({ part }) => !part);
  const newFiles = chosenFiles(added);
  const sounds = chosenFiles(joining.beside);
  const isSame =
    entries.length === parts.length &&
    parts.every(({ id }, index) => entries[index].id === id);
  const order: Arrangement = entries.map(({ name, part, source }) =>
    part
      ? part.index
      : {
          name,
          duration: source?.duration ?? 0,
          title: source?.title,
          chapters: source?.chapters,
        },
  );
  const seconds = added.reduce((sum, entry) => sum + lengthOf(entry), 0);
  const options = [
    {
      value: "clips" as const,
      label: added.length === 1 ? "A clip of its own" : "A clip for each",
    },
    // A clip that is too long could not be exported.
    ...(clip && fitsOneClip(clip.end - clip.start + seconds, project)
      ? [{ value: "part" as const, label: "Part of the clip" }]
      : []),
    { value: "nothing" as const, label: "No clip yet" },
  ];
  const chosenAnswer = options.some(({ value }) => value === answer)
    ? answer
    : "clips";
  useWakeLock(working || !!joining.converting);
  useWorkTitle(joinTitle(joining, word));
  const leave = () => {
    joining.cancel();
    if (!busy) onClose();
  };
  const { close, warning } = useClosing(joining.risk, leave);
  const failure = problem || joining.failure;

  async function start() {
    if (isSame) return onSounds(sounds);
    setProblem("");
    const source = await joining.join();
    if (!source) return;
    const as =
      chosenAnswer === "part" && clip
        ? { partOf: clip.id }
        : chosenAnswer === "clips"
          ? "clips"
          : "nothing";
    await onChange(source, order, as, sounds).catch((error: Error) =>
      setProblem(error.message),
    );
  }

  const hints = [
    added.length > 0 && explainNew(added, chosenAnswer, clip, project),
    describeLoss(project, order),
    ...(isSame ? [] : explainWork(entries, project)),
  ].filter(Boolean);
  return (
    <Dialog
      title={`${word === "video" ? "Videos" : "Recordings"} in this project`}
      onClose={close}
    >
      <JoinList
        joining={joining}
        label={`The ${word}s of this project in their order`}
        word={word}
        resting={working}
        drops={drops}
        adds={`Add ${word}s`}
        asks={parts.length === 1 && !files.length}
        detail={({ part }) => !part && "New · "}
        canLeaveOut={({ part }) =>
          // Without any of them, it would be another project.
          !part || entries.length - added.length > 1
        }
      />
      <SoundsBeside joining={joining} resting={working} />
      {added.length > 0 && (
        <Choice
          label={`What the new ${word}${added.length === 1 ? "" : "s"} become${added.length === 1 ? "s" : ""}`}
          value={chosenAnswer}
          options={options}
          disabled={working}
          onChange={setAnswer}
        />
      )}
      {hints.length > 0 && <p className="hint">{hints.join(" ")}</p>}
      {added.length > 0 && (
        <div className={styles.instead}>
          {project.audioOnly ? (
            <button
              className="text-link"
              disabled={working}
              onClick={() => onSounds(newFiles)}
            >
              Use {added.length === 1 ? "it" : "them"} as a better recording of
              the same instead
            </button>
          ) : (
            clip && (
              <button
                className="text-link"
                disabled={working}
                onClick={() => onOver(newFiles)}
              >
                Show {added.length === 1 ? "it" : "them"} over your clip
                instead, as B-roll
              </button>
            )
          )}
          {files.length > 0 && (
            <button
              className="text-link"
              disabled={working}
              onClick={() => onApart([...newFiles, ...sounds])}
            >
              Start a new project with {added.length === 1 ? "it" : "them"}{" "}
              instead
            </button>
          )}
        </div>
      )}
      <div className="dialog-footer">
        {failure && (
          <p className="error-text" role="alert">
            {failure}
          </p>
        )}
        {progress && (
          <JoinProgress
            progress={progress}
            what={counted(entries.length, word)}
          />
        )}
        {warning}
        <div className="dialog-actions">
          <button
            className="button secondary"
            disabled={busy}
            onClick={working ? joining.cancel : leave}
          >
            Cancel
          </button>
          <button
            className="button primary"
            disabled={
              working ||
              looking ||
              joining.blocked ||
              (isSame && !sounds.length)
            }
            onClick={() => void start()}
          >
            {busy
              ? "Saving it on this device…"
              : added.length
                ? `Add ${counted(added.length, word)}`
                : isSame && sounds.length
                  ? `Use the recording${sounds.length === 1 ? "" : "s"}`
                  : "Update project"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** Whether a clip shows everything that there is so far. */
function isAllOf(clip: Clip, project: Project) {
  const ranges = partRanges(project);
  return (
    project.clips.length === 1 &&
    clip.start - ranges[0].start < 1 &&
    ranges.at(-1)!.end - clip.end < 1
  );
}

/** What becomes of new videos, in words. */
function explainNew(
  added: readonly Chosen[],
  answer: Answer,
  clip: Clip | undefined,
  project: Project,
): string {
  const isOne = added.length === 1;
  if (answer === "part" && clip)
    return `“${clip.title}” gets longer by ${isOne ? "it" : "them"}, at ${isOne ? "its" : "their"} place in this order.`;
  if (answer === "nothing")
    return `${isOne ? "It is" : "They are"} there for clips that you make or find later.`;
  if (added.every((entry) => fitsOneClip(lengthOf(entry), project))) return "";
  return isOne
    ? `It is longer than ${CLIP_LIMIT}, which is too much for one video, so find clips in it.`
    : `Find clips in each video that is longer than ${CLIP_LIMIT}.`;
}
