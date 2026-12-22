import { ScanFace, Sparkles } from "lucide-react";
import { FollowStatus, type FaceSearchStatus } from "./follow-status";
import styles from "./face-framing-tools.module.css";

export type FaceFramingControls = {
  /** Why the selected clip cannot follow anybody, if it cannot. */
  reason?: string;
  /** The sound of the video is worked on right now. */
  waiting: boolean;
  /** Suggests a framing for the selected clip, to look at first. */
  onSuggest: () => void;
  /** Lets all clips follow faces; absent when there is only one, or no video. */
  onFollowAll?: () => void;
  /** Faces are looked for in the background. */
  search?: FaceSearchStatus;
};

/** Ways to keep people in the picture without aiming the crop by hand. */
export function FaceFramingTools({
  reason,
  waiting,
  onSuggest,
  onFollowAll,
  search,
}: FaceFramingControls) {
  return (
    <>
      <div className="divider" />
      <h4>Face framing</h4>
      <p className="hint">
        Keeps people in the picture, and turns to whoever talks when not
        everybody fits. Your video stays on this device.
      </p>
      <div className={styles.actions}>
        <button
          className="button secondary full"
          disabled={!!reason || waiting}
          onClick={onSuggest}
        >
          <Sparkles size={15} /> Suggest face framing
        </button>
        {search ? (
          <FollowStatus {...search} />
        ) : (
          onFollowAll && (
            <button
              className="button secondary full"
              disabled={waiting}
              onClick={onFollowAll}
            >
              <ScanFace size={15} /> Follow faces in all clips
            </button>
          )
        )}
      </div>
      <p className="hint">
        {reason ??
          (waiting
            ? "Wait for audio processing to finish."
            : "Want bigger faces? Zoom in, and the crop stays with them.")}
      </p>
    </>
  );
}
