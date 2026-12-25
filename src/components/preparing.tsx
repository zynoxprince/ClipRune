import { describePreparation, type Preparing } from "./use-preparing";
import { WorkProgress } from "./work-progress";
import styles from "./inspector.module.css";

/** How far a file is that has to be converted first, and the way out of it. */
export function PreparingFile({ preparation, cancel }: Preparing) {
  if (!preparation) return null;
  return (
    <div className={styles.preparing}>
      <WorkProgress share={preparation.share}>
        <span>{describePreparation(preparation)}</span>
        <button type="button" className="text-link" onClick={cancel}>
          Cancel
        </button>
      </WorkProgress>
    </div>
  );
}
