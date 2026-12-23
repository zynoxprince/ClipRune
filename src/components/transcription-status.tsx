import { AlertCircle, CircleStop, LoaderCircle, X } from "lucide-react";
import { formatTime } from "@/lib/transcript";
import styles from "./transcription-status.module.css";
import type { TranscriptionProblem } from "./use-transcription";

export function TranscriptionStatus({
  inCloud,
  message,
  next,
  onCancel,
}: {
  /** The sound does not stay on this device. */
  inCloud: boolean;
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
        <strong>
          {inCloud
            ? "Transcribing in the cloud"
            : "Transcribing on your device"}
        </strong>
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
  problem: { message, begun },
  onKeep,
  onReview,
  onDismiss,
}: {
  problem: TranscriptionProblem;
  /** Uses the captions that were ready before it ended. */
  onKeep: () => void;
  onReview?: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className={`${styles.notice} ${message ? styles.failure : ""}`}>
      <span className={styles.indicator} aria-hidden="true">
        {message ? <AlertCircle size={19} /> : <CircleStop size={19} />}
      </span>
      <div className={styles.message} role={message ? "alert" : "status"}>
        <strong>
          {message ? "Transcription needs attention" : "Transcription stopped"}
        </strong>
        {message && <p>{message}</p>}
        {begun && (
          <p>The captions up to {formatTime(begun.until)} are ready to use.</p>
        )}
      </div>
      <div className={styles.actions}>
        {begun && (
          <button className="button secondary compact" onClick={onKeep}>
            Use them
          </button>
        )}
        {message && onReview && (
          <button className="button secondary compact" onClick={onReview}>
            Review options
          </button>
        )}
        <button
          className="icon-button"
          onClick={onDismiss}
          aria-label={message ? "Dismiss transcription error" : "Dismiss"}
        >
          <X size={17} />
        </button>
      </div>
    </div>
  );
}
