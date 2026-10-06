import { LoaderCircle } from "lucide-react";
import styles from "./transcription-status.module.css";

export function TranscriptionStatus({
  message,
  onCancel,
}: {
  message: string;
  onCancel: () => void;
}) {
  return (
    <div className={styles.notice}>
      <span className={`${styles.indicator} spin`} aria-hidden="true">
        <LoaderCircle size={19} />
      </span>
      <div className={styles.message}>
        <strong>Transcribing on your device</strong>
        <p role="status">{message}</p>
      </div>
      <button
        className={`button secondary compact ${styles.cancel}`}
        onClick={onCancel}
        aria-label="Cancel transcription"
      >
        Cancel
      </button>
    </div>
  );
}
