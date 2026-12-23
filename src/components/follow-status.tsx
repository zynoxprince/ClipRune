import { LoaderCircle } from "lucide-react";
import { describeSearch, type ClipSearch } from "@/lib/follow-faces";
import styles from "./follow-status.module.css";

/** Something that is looked for while people go on with something else. */
export type ClipSearchStatus = ClipSearch & {
  /** It is about what is seen when, not only about faces in it. */
  views: boolean;
  onStop: () => void;
};

/** For dialogs that export clips whose picture is about to change. */
export function FollowBeforeExport(search: ClipSearchStatus) {
  return (
    <>
      <FollowStatus {...search} />
      <p className="hint">
        {search.views
          ? "Wait a moment until it is clear what is seen when, or export it as it is."
          : "Wait a moment and the crop will follow them, or export it as it is."}
      </p>
    </>
  );
}

export function FollowStatus({
  onStop,
  ...search
}: Omit<ClipSearchStatus, "views">) {
  return (
    <div className={styles.status}>
      <LoaderCircle size={14} className="spin" aria-hidden="true" />
      <span>{describeSearch(search)}</span>
      <button
        className="text-link"
        aria-label={
          search.what === "screen"
            ? "Stop watching the screen"
            : "Stop looking for faces"
        }
        onClick={onStop}
      >
        Stop
      </button>
    </div>
  );
}
