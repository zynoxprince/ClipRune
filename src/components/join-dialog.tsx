"use client";
import { useState } from "react";
import { fileKind } from "@/lib/dropped-file";
import { fitsOneClip, maxExportSeconds } from "@/lib/export-settings";
import { canCopy, fillsFrame, frameFor } from "@/lib/join-plan";
import type { Becoming } from "@/lib/joined-project";
import type { SourceFile } from "@/lib/source-file";
import { USUAL_STYLE } from "@/lib/starting-style";
import { betweenIn, type Between } from "@/lib/transitions";
import type { Project } from "@/lib/types";
import { BetweenChoice } from "./between-choice";
import { Choice } from "./controls";
import { Dialog } from "./dialog";
import {
  counted,
  JoinList,
  JoinProgress,
  SoundsBeside,
  type Drops,
} from "./join-list";
import { StartingStyle } from "./starting-style";
import {
  chosen,
  chosenFiles,
  lengthOf,
  useJoining,
  type Chosen,
  type Joining,
  type NamedSource,
} from "./use-joining";
import { useClosing } from "./use-closing";
import type { StyleTools } from "./use-styles";
import { useWakeLock } from "./use-wake-lock";
import { useWorkTitle } from "./use-work-title";

/** All in one project, so that work on them is done once, or each in its own. */
type Answer = Becoming | "apart";
/** What has become one file, and what that was made of. */
export type Joined = { source: SourceFile; files: NamedSource[] };

/** Asks what several videos should become. */
export function JoinDialog({
  files,
  styles: styleTools,
  drops,
  busy,
  refusal,
  onClose,
  onFile,
  onApart,
  onJoined,
}: {
  files: readonly File[];
  styles: StyleTools;
  drops: Drops;
  /** They are on their way into the editor. */
  busy: boolean;
  /** Why they did not get there. */
  refusal?: string;
  onClose: () => void;
  /** Only one of them is left, and what recorders heard meanwhile. */
  onFile: (file: File, sounds: readonly File[]) => void;
  onApart: (files: NamedSource[]) => void;
  onJoined: (
    joined: Joined,
    becoming: Becoming,
    between: Between,
    sounds: readonly File[],
  ) => void;
}) {
  const [answer, setAnswer] = useState<Answer>("each");
  const [between, setBetween] = useState(() => betweenIn({}));
  const joining = useJoining(() => chosen(files), {
    together: answer !== "apart",
  });
  const { entries, looking, seconds, progress } = joining;
  const failure = joining.failure || refusal;
  const working = !!progress || busy;
  const word = entries.every(({ file }) => file && fileKind(file) === "music")
    ? "recording"
    : "video";
  useWakeLock(working || !!joining.converting);
  useWorkTitle(joinTitle(joining, word));
  const leave = () => {
    joining.cancel();
    if (!busy) onClose();
  };
  const { close, warning } = useClosing(joining.risk, leave);

  async function start() {
    const [{ file }] = entries;
    const sounds = chosenFiles(joining.beside);
    if (entries.length === 1 && file) return onFile(file, sounds);
    const files = entries.flatMap(({ name, source }): NamedSource[] =>
      source ? [{ ...source, name }] : [],
    );
    if (answer === "apart") return onApart(files);
    const source = await joining.join();
    if (source)
      onJoined(
        { source, files },
        answer,
        answer === "all" ? between : betweenIn({}),
        sounds,
      );
  }

  return (
    <Dialog title={`Several ${word}s at once`} onClose={close}>
      <JoinList
        joining={joining}
        label={`Your ${word}s in this order`}
        word={word}
        resting={working}
        drops={drops}
      />
      <SoundsBeside
        joining={joining}
        resting={working}
        isUsed={answer !== "apart" || entries.length === 1}
      />
      {entries.length > 1 && (
        <>
          <Choice
            label="What they become"
            value={answer}
            options={[
              { value: "each", label: "A clip for each" },
              { value: "all", label: "One clip of all" },
              { value: "apart", label: "A project for each" },
            ]}
            disabled={working}
            onChange={setAnswer}
          />
          <p className="hint">{explain(entries, answer, seconds)}</p>
          {answer === "all" && joining.hasPicture && (
            <>
              <span className="field-label">Between them</span>
              <BetweenChoice
                label="Between them"
                value={between}
                disabled={working}
                onChange={(changes) => setBetween({ ...between, ...changes })}
              />
            </>
          )}
        </>
      )}
      {(styleTools.own.length > 0 || styleTools.starting !== USUAL_STYLE) && (
        <StartingStyle tools={styleTools} />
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
              working || looking || joining.blocked || entries.length === 0
            }
            onClick={() => void start()}
          >
            {busy
              ? "Preparing your workspace…"
              : answer === "apart" && entries.length > 1
                ? `Create ${entries.length} projects`
                : "Create project"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** What the title of the tab says while something happens with the videos. */
export function joinTitle(
  { progress, converting }: Pick<Joining, "progress" | "converting">,
  word: string,
): string | undefined {
  const { share } = progress ?? converting ?? {};
  if (share === undefined) return;
  return `${Math.round(share * 100)}% ${progress ? `Putting ${word}s together` : "Converting"}`;
}

/** What has to happen to pictures, if that takes a while. */
export function explainWork(
  entries: readonly Chosen[],
  like?: Pick<Project, "width" | "height">,
): string[] {
  const videos = entries.flatMap(({ source, facts, problem }) =>
    facts && !problem && !source?.audioOnly ? [facts] : [],
  );
  if (videos.length < 2 || canCopy(videos, like)) return [];
  const frame = frameFor(videos, like);
  return [
    videos.every((video) => fillsFrame(video, frame))
      ? "They were made in different ways, so putting them together takes a while."
      : "Those of another shape are seen as a whole, on a blurred copy of themselves. Putting them together takes a while.",
  ];
}
/** How long the video of a clip can be, in words. */
export const CLIP_LIMIT = `${maxExportSeconds(720) / 60} minutes`;

/** What the answer means for them. */
function explain(
  entries: readonly Chosen[],
  answer: Answer,
  seconds: number,
): string {
  if (answer === "apart")
    return "Each of them gets captions and a look of its own. That is best for long ones, like the episodes of a podcast.";
  const found = entries.filter(({ facts, problem }) => facts && !problem);
  const audioOnly = found.every(({ source }) => source?.audioOnly);
  const long = found.some(
    (entry) => !fitsOneClip(lengthOf(entry), { audioOnly }),
  );
  const sentences =
    answer === "each"
      ? [
          "They share one look, their captions are made in one go, and one export makes all of them.",
          ...(long
            ? [`Find clips in those that are longer than ${CLIP_LIMIT}.`]
            : []),
        ]
      : [
          "They play one after the other, in this order.",
          ...(fitsOneClip(seconds, { audioOnly })
            ? []
            : [
                `Together they are longer than ${CLIP_LIMIT}, which is too much for one video, so find clips in them.`,
              ]),
        ];
  return [...sentences, ...explainWork(entries)].join(" ");
}
