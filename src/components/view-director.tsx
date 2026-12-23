import { Clapperboard } from "lucide-react";
import { hasTwoViews } from "@/lib/direct-views";
import { hasScreen } from "@/lib/screen-recordings";
import type { Project } from "@/lib/types";
import { FollowStatus, type ClipSearchStatus } from "./follow-status";
import styles from "./view-director.module.css";

export type DirectorControls = {
  /** Why nobody can decide for the selected clip, if so. */
  reason?: string;
  /** The sound of the video is worked on right now. */
  waiting: boolean;
  onDirect: () => void;
  /** Absent when there is only one clip, or no video. */
  onDirectAll?: () => void;
  /** What happens in the clips is looked at in the background. */
  search?: ClipSearchStatus;
};

/** What ClipRune does when it decides what a clip shows when. */
export const WHAT_IT_DOES = {
  screen:
    "Looks closer where something happens on the screen, and steps back while nothing does",
  filled: "Shows the part of the screen where something happens",
  tutorial:
    "Looks closer where something happens on the screen, and shows the camera alone while nothing does",
  talk: "Shows whoever talks for a while, and both of them while they talk to each other",
} as const;
export const whatItDoes = (styled: Project) =>
  WHAT_IT_DOES[
    hasTwoViews(styled)
      ? styled.cameraAt === undefined
        ? "talk"
        : "tutorial"
      : styled.frameMode === "fit"
        ? "screen"
        : "filled"
  ];
/** What it is called, for a button and for the command menu. */
export const directorName = (styled: Project) =>
  hasTwoViews(styled) ? "Switch views for me" : "Zoom in for me";

/** Lets ClipRune decide what a clip shows when. */
export function ViewDirector({
  project,
  reason,
  waiting,
  onDirect,
  onDirectAll,
  search,
}: DirectorControls & {
  /** With the clip's own settings applied. */
  project: Project;
}) {
  if (search?.views)
    return (
      <div className={styles.director}>
        <FollowStatus {...search} />
      </div>
    );
  const blocked = waiting || !!search;
  // Most other videos show people. Nobody needs a button for that there.
  if (!hasTwoViews(project) && !hasScreen(project))
    return (
      !reason && (
        <p className="hint">
          Is this a recorded screen? Then ClipRune can{" "}
          <button className="text-link" disabled={blocked} onClick={onDirect}>
            zoom in where something happens
          </button>
          .
        </p>
      )
    );
  return (
    <div className={styles.director}>
      <button
        className="button secondary full"
        disabled={!!reason || blocked}
        onClick={onDirect}
      >
        <Clapperboard size={15} aria-hidden="true" /> {directorName(project)}
      </button>
      <p className="hint">
        {reason ?? `${whatItDoes(project)}.`}
        {onDirectAll && (
          <>
            {" "}
            <button
              className="text-link"
              disabled={blocked}
              onClick={onDirectAll}
            >
              Do this in all clips
            </button>
          </>
        )}
      </p>
    </div>
  );
}
