"use client";
import { useState } from "react";
import { Dialog } from "./dialog";

export function ProjectConflictNotice({
  onBackup,
  onReload,
  working,
}: {
  onBackup: () => void;
  onReload: () => Promise<void>;
  working: boolean;
}) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
      <div className="notice" role="alert">
        <div>
          <strong>This project changed in another tab.</strong>
          <p>
            Your edits and AI results are still open here. Back them up before
            loading the saved version. Further edits stay in this tab until you
            resolve this conflict.
          </p>
          <div className="button-row">
            <button className="button secondary compact" onClick={onBackup}>
              Back up my edits
            </button>
            <button
              className="button secondary compact"
              onClick={() => setConfirm(true)}
            >
              Load saved version…
            </button>
          </div>
        </div>
      </div>
      {confirm && (
        <Dialog
          title="Load saved version?"
          onClose={() => {
            if (!busy) setConfirm(false);
          }}
        >
          <p className="muted">
            This replaces the edits and AI results open in this tab with the
            version saved on this device. Keep a backup to restore your current
            edits as a separate project later.
          </p>
          {working && (
            <p className="hint">
              Finish or cancel the active work before loading another version.
            </p>
          )}
          {error && (
            <p role="alert" className="error-text">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button className="button secondary" onClick={onBackup}>
              Back up my edits
            </button>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              Keep my edits
            </button>
            <button
              className="button primary"
              disabled={busy || working}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await onReload();
                } catch (cause) {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Could not load the saved project.",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Loading…" : "Load saved version"}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
