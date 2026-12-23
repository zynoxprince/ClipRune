import { ScanFace, Sparkles, Users } from "lucide-react";
import { FollowStatus, type ClipSearchStatus } from "./follow-status";
import styles from "./face-framing-tools.module.css";

export type FaceFramingControls = {
  /** Why the selected clip cannot follow anybody, if it cannot. */
  reason?: string;
  /** The sound of the video is worked on right now. */
  waiting: boolean;
  /** Suggests a framing for the selected clip, to look at first. */
  onSuggest: () => void;
  /** Gives both views of its split screen to people, right away. */
  onShare: () => void;
  /** Lets all clips follow faces; absent when there is only one, or no video. */
  onFollowAll?: () => void;
  /** Faces are looked for in the background. */
  search?: ClipSearchStatus;
};

/** Ways to keep people in the picture without aiming the crop by hand. */
export function FaceFramingTools({
  split,
  reason,
  waiting,
  onSuggest,
  onShare,
  onFollowAll,
  search,
}: FaceFramingControls & {
  /** The frame has room for two of them, or for one and a screen. */
  split: false | "people" | "screen";
}) {
  return (
    <>
      <div className="divider" />
      <h4>Face framing</h4>
      <p className="hint">
        {split === "screen"
          ? "Keeps whoever talks in the view of the camera. Faces on the screen do not count."
          : split
            ? "Gives each view to one person, and all of the frame to whoever is there alone. A small camera picture shares it with the screen."
            : "Keeps people in the picture, and turns to whoever talks when not everybody fits."}{" "}
        Your video stays on this device.
      </p>
      <div className={styles.actions}>
        {split ? (
          <button
            className="button secondary full"
            disabled={!!reason || waiting || !!search}
            onClick={onShare}
          >
            {split === "screen" ? (
              <>
                <ScanFace size={15} /> Follow the face
              </>
            ) : (
              <>
                <Users size={15} /> Frame both views
              </>
            )}
          </button>
        ) : (
          <button
            className="button secondary full"
            disabled={!!reason || waiting}
            onClick={onSuggest}
          >
            <Sparkles size={15} /> Suggest face framing
          </button>
        )}
        {search
          ? // Whatever is about both views is shown where they are switched.
            !(split && search.views) && <FollowStatus {...search} />
          : onFollowAll && (
              <button
                className="button secondary full"
                disabled={waiting}
                onClick={onFollowAll}
              >
                <ScanFace size={15} /> Follow faces in all clips
              </button>
            )}
      </div>
      <p className="hint">
        {reason ??
          (waiting
            ? "Wait for audio processing to finish."
            : `Want bigger faces? Zoom in, and ${
                split === "screen"
                  ? "the view stays with it"
                  : split
                    ? "both views stay with them"
                    : "the crop stays with them"
              }.`)}
      </p>
    </>
  );
}
