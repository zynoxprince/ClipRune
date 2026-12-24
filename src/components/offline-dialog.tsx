"use client";
import { useState } from "react";
import {
  Check,
  Download,
  HardDrive,
  LoaderCircle,
  MonitorDown,
  WifiOff,
} from "lucide-react";
import { installApp } from "@/lib/install-app";
import { offlineProblem } from "@/lib/offline-copy";
import { OFFLINE_TOOLS, type OfflineTool } from "@/lib/offline-store";
import { keptBytes, missingBytes } from "@/lib/offline-tools";
import { getSpeechModel, type SpeechModelId } from "@/lib/speech-models";
import { Dialog } from "./dialog";
import styles from "./offline-dialog.module.css";
import { useInstallation, useOffline } from "./use-device";
import { useOfflineTools } from "./use-offline-tools";

const megabytes = (bytes: number) => `${Math.ceil(bytes / 1024 ** 2)} MB`;

/** Makes the studio an app that needs no connection. */
export function OfflineDialog({
  speech,
  onStorage,
  onClose,
}: {
  /** The model that would understand speech on this device. */
  speech: SpeechModelId;
  onStorage: () => void;
  onClose: () => void;
}) {
  const [problem] = useState(offlineProblem);
  const offline = useOffline();
  const installation = useInstallation();
  return (
    <Dialog title="ClipRune on this device" onClose={onClose}>
      <p className="muted">
        Your projects are here already. The studio stays here too, so it opens
        and works without a connection.
      </p>
      {offline && (
        <p className={styles.offline}>
          <WifiOff size={16} /> You are offline. Everything that is ready works
          as always.
        </p>
      )}
      {installation === "offered" && (
        <button
          className="button primary full"
          onClick={() => void installApp()}
        >
          <MonitorDown size={16} /> Install ClipRune
        </button>
      )}
      {installation === "installed" && (
        <p className={styles.line}>
          <Check size={16} /> Installed as an app.
        </p>
      )}
      {problem ? (
        <p className="notice">{problem}</p>
      ) : (
        <Tools speech={speech} offline={offline} />
      )}
      <p className="hint">
        AI models that you use with your own key, and links to videos, always
        need a connection.
      </p>
      {installation === "unknown" && (
        <p className="hint">
          Many browsers can install this page as an app: look for “Install” or
          “Add to Home Screen” in their menu, or in the share menu of an iPhone
          or iPad.
        </p>
      )}
      <button className="text-link" onClick={onStorage}>
        <HardDrive size={14} /> See what your projects take up
      </button>
    </Dialog>
  );
}

function Tools({
  speech,
  offline,
}: {
  speech: SpeechModelId;
  offline: boolean;
}) {
  const { tools, done, error, getReady, remove, cancel } =
    useOfflineTools(speech);
  // No browser writes MP3 files, but some of them write MP4 themselves.
  const native = tools?.writesMp4;
  const names: Record<OfflineTool, string> = {
    mp4: native ? "Exporting MP3" : "Exporting MP4 and MP3",
    faces: "Keeping people in the picture",
    speech: `Transcribing with ${getSpeechModel(speech).label}`,
  };
  const missing = tools ? missingBytes(tools) : 0;
  const kept = tools ? keptBytes(tools) : 0;
  return (
    <>
      <ul className={styles.tools} aria-label="What works offline">
        <li className={tools && styles.ready}>
          {tools ? (
            <Check size={16} />
          ) : (
            <LoaderCircle size={16} className="spin" />
          )}
          <span>Editing, previews{native ? ", MP4" : ""} and WebM exports</span>
          <small>{tools ? "Ready" : "Getting ready…"}</small>
        </li>
        {tools &&
          OFFLINE_TOOLS.map((tool) => {
            const { missing } = tools[tool];
            return (
              <li key={tool} className={missing ? undefined : styles.ready}>
                {missing ? <Download size={16} /> : <Check size={16} />}
                <span>{names[tool]}</span>
                <small>{missing ? megabytes(missing) : "Ready"}</small>
              </li>
            );
          })}
      </ul>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {done !== undefined ? (
        <div className={styles.progress}>
          <progress
            aria-label="Getting everything ready"
            max={missing}
            value={Math.min(done, missing)}
          />
          <span>
            {megabytes(Math.min(done, missing))} of {megabytes(missing)}
          </span>
          <button className="text-link" onClick={cancel}>
            Cancel
          </button>
        </div>
      ) : (
        missing > 0 && (
          <>
            <button
              className="button secondary full"
              disabled={offline}
              onClick={() => void getReady()}
            >
              <Download size={16} /> Get everything ready · {megabytes(missing)}
            </button>
            <p className="hint">
              {offline
                ? "Connect to the internet once to get the rest."
                : "What a tool needs also stays here once you have used it."}
            </p>
          </>
        )
      )}
      {kept > 0 && done === undefined && (
        <button
          className="text-link"
          // Nothing could bring them back now.
          disabled={offline}
          onClick={() => void remove()}
        >
          Remove the tools that are here · {megabytes(kept)}
        </button>
      )}
    </>
  );
}
