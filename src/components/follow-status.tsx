import { LoaderCircle } from "lucide-react";
import type { FaceFramingProgress } from "@/lib/face-framing-job";
import { describeSearch } from "@/lib/follow-faces";
import styles from "./follow-status.module.css";

/** Faces that are looked for while people go on with something else. */
export type FaceSearchStatus = {
  progress: FaceFramingProgress;
  onStop: () => void;
};

/** For dialogs that export clips whose crop is about to change. */
export function FollowBeforeExport(search: FaceSearchStatus) {
  return (
    <>
      <FollowStatus {...search} />
      <p className="hint">
        Wait a moment and the crop will follow them, or export it as it is.
      </p>
    </>
  );
}

export function FollowStatus({ progress, onStop }: FaceSearchStatus) {
  return (
    <div className={styles.status}>
      <LoaderCircle size={14} className="spin" aria-hidden="true" />
      <span>{describeSearch(progress)}</span>
      <button
        className="text-link"
        aria-label="Stop looking for faces"
        onClick={onStop}
      >
        Stop
      </button>
    </div>
  );
}
