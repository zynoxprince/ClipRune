"use client";
import { useDeferredValue, useMemo, useState } from "react";
import { Copy, Plus, Scissors, Sparkles, Trash2 } from "lucide-react";
import { projectForClip } from "@/lib/appearance";
import { canSplit } from "@/lib/clip-edits";
import { outputDuration } from "@/lib/cuts";
import { formatTime } from "@/lib/transcript";
import type { Clip, Project } from "@/lib/types";
import { FrameThumb } from "./frame-thumb";
import { useShortcutHint } from "./shortcut-keys";
import { stillTime, type SourceStills } from "./use-source-stills";
import styles from "./clip-list.module.css";

const ORDERS = {
  made: { label: "In order added", compare: null },
  time: {
    label: "By time in the video",
    compare: (a: Clip, b: Clip) => a.start - b.start || a.end - b.end,
  },
  score: {
    label: "Highest score first",
    compare: (a: Clip, b: Clip) => (b.score ?? -1) - (a.score ?? -1),
  },
  length: {
    label: "Shortest first",
    compare: (a: Clip, b: Clip) => outputDuration(a) - outputDuration(b),
  },
} as const;
type Order = keyof typeof ORDERS;

export type ClipActions = {
  onSelect: (clip: Clip) => void;
  onCreate: () => void;
  onDuplicate: () => void;
  onSplit: () => void;
  onDelete: () => void;
  onAnalyze: () => void;
  onTranscript: () => void;
};

export function ClipList({
  project,
  selectedId,
  time,
  stills,
  actions,
}: {
  project: Project;
  selectedId: string | null;
  time: number;
  stills: SourceStills;
  actions: ClipActions;
}) {
  const [order, setOrder] = useState<Order>("made");
  const { clips } = project;
  // Pictures may lag behind while a style slider moves; the preview may not.
  const styled = useDeferredValue(project);
  const cards = useMemo(() => {
    const numbered = clips.map((clip, index) => ({ clip, number: index + 1 }));
    const { compare } = ORDERS[order];
    return compare
      ? numbered.sort((a, b) => compare(a.clip, b.clip))
      : numbered;
  }, [clips, order]);
  return (
    <>
      <div className={styles.toolbar}>
        <button
          className="button primary full"
          disabled={!project.cues.length}
          onClick={actions.onAnalyze}
        >
          <Sparkles size={16} /> Find clips with AI
        </button>
        <div className={styles.row}>
          <button className="text-link" onClick={actions.onCreate}>
            <Plus size={14} /> Create a clip manually
          </button>
          {clips.length > 2 && (
            <select
              aria-label="Clip order"
              value={order}
              onChange={(event) => setOrder(event.target.value as Order)}
            >
              {Object.entries(ORDERS).map(([id, { label }]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
      <div className={styles.list}>
        {cards.map(({ clip, number }) => (
          <ClipCard
            key={clip.id}
            project={styled}
            clip={clip}
            number={number}
            picture={stills.get(stillTime(clip))}
            selected={clip.id === selectedId}
            time={time}
            actions={actions}
          />
        ))}
        {!clips.length && (
          <div className="panel-empty">
            <Scissors size={29} />
            <h3>
              Your next great clip
              <br />
              is in here somewhere.
            </h3>
            <p>
              {project.cues.length
                ? "Let AI find the moments, or set your own in and out points."
                : "Add a transcript to discover clips with AI, or create one manually."}
            </p>
            {!project.cues.length && (
              <button
                className="button secondary"
                onClick={actions.onTranscript}
              >
                Add transcript
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function ClipCard({
  project,
  clip,
  number,
  picture,
  selected,
  time,
  actions,
}: {
  project: Project;
  clip: Clip;
  number: number;
  picture?: HTMLCanvasElement | null;
  selected: boolean;
  time: number;
  actions: ClipActions;
}) {
  const hint = useShortcutHint();
  const styled = useMemo(() => projectForClip(project, clip), [project, clip]);
  const about = clip.reason ?? clip.hook;
  return (
    <article className={`${styles.card} ${selected ? styles.selected : ""}`}>
      <button
        className={styles.open}
        aria-pressed={selected}
        onClick={() => actions.onSelect(clip)}
      >
        <span className={styles.picture}>
          {(picture || project.demo) && (
            <FrameThumb
              project={styled}
              clip={clip}
              time={stillTime(clip)}
              picture={picture}
              height={216}
            />
          )}
        </span>
        <span className={styles.details}>
          <span className={styles.top}>
            CLIP {String(number).padStart(2, "0")}
            {clip.appearance && " · CUSTOM"}
            {clip.score !== undefined && (
              <span
                className={styles.score}
                title="AI editorial quality estimate; not a prediction of views"
              >
                <Sparkles size={11} />
                {clip.score}
              </span>
            )}
          </span>
          <strong>{clip.title}</strong>
          <span className={styles.time}>
            {formatTime(clip.start)} – {formatTime(clip.end)}
            <b>{Math.round(outputDuration(clip))}s</b>
          </span>
        </span>
      </button>
      {about && <p>{about}</p>}
      {selected && (
        <div className={styles.actions}>
          <button
            className={styles.action}
            title={hint("Duplicate this clip", "duplicate")}
            onClick={actions.onDuplicate}
          >
            <Copy size={13} aria-hidden="true" /> Duplicate
          </button>
          <button
            className={styles.action}
            title={hint("Split this clip at the playhead", "split")}
            disabled={!canSplit(clip, time)}
            onClick={actions.onSplit}
          >
            <Scissors size={13} aria-hidden="true" /> Split here
          </button>
          <button
            className={styles.action}
            title={hint("Delete this clip", "delete")}
            onClick={actions.onDelete}
          >
            <Trash2 size={13} aria-hidden="true" /> Delete
          </button>
        </div>
      )}
    </article>
  );
}
