"use client";
import { useState } from "react";
import {
  Camera,
  Mic,
  MonitorUp,
  PictureInPicture2,
  Play,
  ShieldCheck,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { recordableKinds } from "@/lib/capture";
import { recordingName, type RecordingKind } from "@/lib/recording";
import { removeRecording, type StoredRecording } from "@/lib/recording-store";
import { formatTime } from "@/lib/transcript";
import styles from "./recording.module.css";

const KINDS: Record<
  RecordingKind,
  { label: string; about: string; Icon: LucideIcon }
> = {
  camera: {
    label: "Camera",
    about: "You, with a webcam or a phone",
    Icon: Camera,
  },
  screen: {
    label: "Screen",
    about: "A tab, a window or all of it, with your voice",
    Icon: MonitorUp,
  },
  both: {
    label: "Screen and camera",
    about: "A tutorial or a reaction, with your face in it",
    Icon: PictureInPicture2,
  },
  voice: {
    label: "Only sound",
    about: "A podcast, which gets a moving sound wave",
    Icon: Mic,
  },
};

/** What somebody can record, and what they recorded and never used. */
export function RecordingSetup({
  problem,
  onChoose,
}: {
  problem?: string;
  onChoose: (kind: RecordingKind) => void;
}) {
  const [kinds] = useState(recordableKinds);
  return (
    <>
      <p className="muted">
        Say it now, and turn it into clips right away. A script can scroll next
        to the camera while you read it.
      </p>
      {problem && (
        <p className="error-text" role="alert">
          {problem}
        </p>
      )}
      {kinds.length ? (
        <div className={styles.kinds}>
          {kinds.map((kind) => {
            const { label, about, Icon } = KINDS[kind];
            return (
              <button key={kind} onClick={() => onChoose(kind)}>
                <Icon size={24} aria-hidden="true" />
                <strong>{label}</strong>
                <span>{about}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="notice">
          This browser cannot record here. It needs a secure address (https),
          and the latest Chrome, Edge, Firefox or Safari.
        </p>
      )}
      <p className={`hint ${styles.local}`}>
        <ShieldCheck size={14} aria-hidden="true" /> Recordings stay on this
        device. Every few seconds are stored at once, so a crash takes nothing
        away.
      </p>
    </>
  );
}

/** Recordings that are waiting, to look at again or to get rid of. */
export function UnusedRecordings({
  recordings,
  onLook,
}: {
  recordings: readonly StoredRecording[];
  onLook: (recording: StoredRecording) => void;
}) {
  const [leaving, setLeaving] = useState<string>();
  if (!recordings.length) return null;
  return (
    <section className={styles.unused} aria-label="Not in a project yet">
      <h3>Not in a project yet</h3>
      <ul>
        {recordings.map((recording) => {
          const { id, kind, startedAt, seconds, script } = recording;
          const { Icon, label } = KINDS[kind];
          const name = recordingName(startedAt, script);
          return (
            <li key={id}>
              <Icon size={17} aria-hidden="true" />
              {leaving === id ? (
                <>
                  <p>Delete it? There is no other copy of it.</p>
                  <button
                    className="button danger compact"
                    onClick={() => void removeRecording(id).catch(() => {})}
                  >
                    Delete for good
                  </button>
                  <button
                    className="button secondary compact"
                    onClick={() => setLeaving(undefined)}
                  >
                    Keep it
                  </button>
                </>
              ) : (
                <>
                  <p>
                    <strong>{name}</strong>
                    <span>
                      {label} · {formatTime(seconds)}
                    </span>
                  </p>
                  <button
                    className="button secondary compact"
                    aria-label={`Look at ${name}`}
                    onClick={() => onLook(recording)}
                  >
                    <Play size={14} /> Look at it
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`Delete ${name}`}
                    title="Delete this recording"
                    onClick={() => setLeaving(id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
