"use client";
import { useEffect, useState } from "react";
import {
  Clapperboard,
  Download,
  LoaderCircle,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { fileSize } from "@/lib/file-size";
import { download } from "@/lib/media";
import type { Take } from "@/lib/recording-session";
import { formatTime } from "@/lib/transcript";
import { WHAT_IT_DOES } from "./view-director";
import styles from "./recording.module.css";

/** Watch it once, then use it, or try again. */
export function RecordingReview({
  take,
  note,
  busy,
  switching,
  onSwitching,
  onUse,
  onAgain,
  onRemove,
}: {
  take: Take;
  note?: string;
  /** A project is being made of it. */
  busy: boolean;
  /** ClipRune decides when a screen is seen closer, or the camera alone. */
  switching: boolean;
  onSwitching: (switching: boolean) => void;
  onUse: () => void;
  onAgain: () => void;
  onRemove: () => void;
}) {
  const { file, kind, name, seconds, stored } = take;
  const url = useAddress(file);
  const [leaving, setLeaving] = useState(false);
  return (
    <>
      <div className={styles.review}>
        {kind === "voice" ? (
          <audio controls src={url} aria-label="Your recording" />
        ) : (
          <video controls playsInline src={url} aria-label="Your recording" />
        )}
        <p>
          <strong>{name}</strong>
          <span>
            {formatTime(seconds)} · {fileSize(file.size)}
          </span>
        </p>
      </div>
      {(kind === "both" || kind === "screen") && (
        <label className={`check-row ${styles.switching}`}>
          <input
            type="checkbox"
            checked={switching}
            disabled={busy}
            onChange={(event) => onSwitching(event.target.checked)}
          />
          <span>
            {kind === "both"
              ? "Switch between screen and camera for me"
              : "Zoom in where something happens"}
            <small>
              {WHAT_IT_DOES[kind === "both" ? "tutorial" : "screen"]}. You can
              change all of it later.
            </small>
          </span>
        </label>
      )}
      {note && <p className="notice">{note}</p>}
      {!stored && (
        <p className="error-text" role="alert">
          There was no room to store all of it, so it only exists in this tab.
          Save the file before you close it.
        </p>
      )}
      <div className={styles.other}>
        <button className="text-link" onClick={() => download(file, file.name)}>
          <Download size={14} /> Save the file
        </button>
        {leaving ? (
          <span>
            Delete it for good?
            <button className="text-link" onClick={onRemove}>
              Yes, delete it
            </button>
            <button className="text-link" onClick={() => setLeaving(false)}>
              Keep it
            </button>
          </span>
        ) : (
          <button className="text-link" onClick={() => setLeaving(true)}>
            <Trash2 size={14} /> Delete it
          </button>
        )}
      </div>
      <div className="dialog-footer">
        <div className={`dialog-actions ${styles.actions}`}>
          <button
            className="button secondary"
            disabled={busy}
            onClick={onAgain}
          >
            <RotateCcw size={15} /> Record again
          </button>
          <button className="button primary" disabled={busy} onClick={onUse}>
            {busy ? (
              <LoaderCircle size={15} className="spin" />
            ) : (
              <Clapperboard size={15} />
            )}
            {busy ? "Making a project of it…" : "Use this recording"}
          </button>
        </div>
      </div>
    </>
  );
}

/** An address for a file, as long as something shows it. */
function useAddress(file: Blob): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const address = URL.createObjectURL(file);
    // The effect has to be over before anything is drawn again.
    const timer = setTimeout(() => setUrl(address));
    return () => {
      clearTimeout(timer);
      URL.revokeObjectURL(address);
    };
  }, [file]);
  return url;
}
