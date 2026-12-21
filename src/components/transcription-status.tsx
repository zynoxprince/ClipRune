import { AlertCircle, LoaderCircle, X } from "lucide-react";
import styles from "./transcription-status.module.css";

export function TranscriptionStatus({
  message,
  next,
  onCancel,
}: {
  message: string;
  /** What happens with the captions once they are there. */
  next?: string;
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
        {next && <p>{next}</p>}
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

export function TranscriptionFailure({
  message,
  onReview,
  onDismiss,
}: {
  message: string;
  onReview?: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className={`${styles.notice} ${styles.failure}`}>
      <span className={styles.indicator} aria-hidden="true">
        <AlertCircle size={19} />
      </span>
      <div className={styles.message} role="alert">
        <strong>Transcription needs attention</strong>
        <p>{message}</p>
      </div>
      <div className={styles.actions}>
        {onReview && (
          <button className="button secondary compact" onClick={onReview}>
            Review options
          </button>
        )}
        <button
          className="icon-button"
          onClick={onDismiss}
          aria-label="Dismiss transcription error"
        >
          <X size={17} />
        </button>
      </div>
    </div>
  );
}
