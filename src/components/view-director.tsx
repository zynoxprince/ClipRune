import { Clapperboard } from "lucide-react";
import { FollowStatus, type ClipSearchStatus } from "./follow-status";
import styles from "./view-director.module.css";

export type DirectorControls = {
  /** Why the views of the selected clip cannot be switched, if they cannot. */
  reason?: string;
  /** The sound of the video is worked on right now. */
  waiting: boolean;
  onDirect: () => void;
  /** Absent when there is only one clip, or no video. */
  onDirectAll?: () => void;
  /** What happens in the clips is looked at in the background. */
  search?: ClipSearchStatus;
};

/** What switching does for a video, which can show a screen and a camera. */
export const whatSwitchingDoes = (hasScreen: boolean) =>
  hasScreen
    ? "Looks closer where something happens on the screen, and shows the camera alone while nothing does"
    : "Shows whoever talks for a while, and both of them while they talk to each other";

/** Lets ClipRune decide which views of a split screen are seen when. */
export function ViewDirector({
  hasScreen,
  reason,
  waiting,
  onDirect,
  onDirectAll,
  search,
}: DirectorControls & {
  /** One of the views shows a screen, and the other one a camera. */
  hasScreen: boolean;
}) {
  if (search?.views)
    return (
      <div className={styles.director}>
        <FollowStatus {...search} />
      </div>
    );
  const blocked = waiting || !!search;
  return (
    <div className={styles.director}>
      <button
        className="button secondary full"
        disabled={!!reason || blocked}
        onClick={onDirect}
      >
        <Clapperboard size={15} aria-hidden="true" /> Switch views for me
      </button>
      <p className="hint">
        {reason ?? `${whatSwitchingDoes(hasScreen)}.`}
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
