"use client";
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Copy,
  Film,
  ListVideo,
  LoaderCircle,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
  WandSparkles,
} from "lucide-react";
import { hasOwnStyle, projectForClip } from "@/lib/appearance";
import { canSplit } from "@/lib/clip-edits";
import { outputDuration, speedLabel, speedOf } from "@/lib/cuts";
import { fitsOneClip } from "@/lib/export-settings";
import { formatTime } from "@/lib/transcript";
import { isDrawn, sourceWord, type Clip, type Project } from "@/lib/types";
import { FrameThumb } from "./frame-thumb";
import { useShortcutHint } from "./shortcut-keys";
import { stillTime, type SourceStills } from "./use-source-stills";
import styles from "./clip-list.module.css";

const ORDERS = {
  made: { label: "In order added", compare: null },
  time: {
    label: "In order of time",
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
  onUseAll: () => void;
  /** For projects that were made of several videos. */
  onUseEach?: () => void;
  onDuplicate: () => void;
  onSplit: () => void;
  onDelete: () => void;
  /** Without ids, all clips are meant. */
  onPolish: (ids?: string[]) => void;
  onReel: () => void;
  /** Absent without a source that others can be added to. */
  onVideos?: () => void;
  onAnalyze: () => void;
  onTranscript: () => void;
};

export function ClipList({
  project,
  selectedId,
  time,
  stills,
  canFind,
  polishing,
  search,
  actions,
}: {
  project: Project;
  selectedId: string | null;
  time: number;
  stills: SourceStills;
  /** There are captions to search, or a video to get them from. */
  canFind: boolean;
  /** What has to happen before clips can be polished, while it does. */
  polishing?: string;
  /** What is going on in the background, if anything. */
  search?: ReactNode;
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
          disabled={!canFind}
          onClick={actions.onAnalyze}
        >
          <Sparkles size={16} /> Find clips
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
        {search}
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
            polishing={polishing}
            actions={actions}
          />
        ))}
        {clips.length > 1 && (
          <button className={styles.offer} onClick={actions.onReel}>
            <Film size={18} aria-hidden="true" />
            <span>
              <strong>Make a highlight reel</strong>
              The best of your clips in one video
            </span>
          </button>
        )}
        {clips.length > 0 && actions.onVideos && (
          <button className={styles.offer} onClick={actions.onVideos}>
            <ListVideo size={18} aria-hidden="true" />
            <span>
              <strong>Add {sourceWord(project)}s</strong>
              {project.parts
                ? "Or change their order in this project"
                : "To make clips of all of them in one project"}
            </span>
          </button>
        )}
        {!clips.length && (
          <div className="panel-empty">
            <Scissors size={29} />
            <h3>
              Your next great clip
              <br />
              is in here somewhere.
            </h3>
            <p>
              {canFind
                ? "Let ClipRune find the best moments for you, or set your own in and out points."
                : `Attach the ${sourceWord(project)} or add a transcript to find clips, or create one manually.`}
            </p>
            {!project.cues.length && (
              <button
                className="button secondary"
                onClick={actions.onTranscript}
              >
                Add transcript
              </button>
            )}
            {actions.onUseEach && (
              <button className="text-link" onClick={actions.onUseEach}>
                Or make a clip of each {sourceWord(project)}
              </button>
            )}
            <button className="text-link" onClick={actions.onUseAll}>
              Or use all of it as one clip
              {!fitsOneClip(project.duration) && ", for its sound"}
            </button>
            {actions.onVideos && (
              <button className="text-link" onClick={actions.onVideos}>
                Or add more {sourceWord(project)}s first
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}

/** Scroll the list, and never the page, until the whole card is visible. */
function showWithin(card: HTMLElement | null) {
  const list = card?.parentElement;
  if (!card || !list) return;
  const box = card.getBoundingClientRect();
  const view = list.getBoundingClientRect();
  if (box.top < view.top) list.scrollTop += box.top - view.top;
  else if (box.bottom > view.bottom) list.scrollTop += box.bottom - view.bottom;
}

function ClipCard({
  project,
  clip,
  number,
  picture,
  selected,
  time,
  polishing,
  actions,
}: {
  project: Project;
  clip: Clip;
  number: number;
  picture?: HTMLCanvasElement | null;
  selected: boolean;
  time: number;
  polishing?: string;
  actions: ClipActions;
}) {
  const hint = useShortcutHint();
  const card = useRef<HTMLElement>(null);
  const styled = useMemo(() => projectForClip(project, clip), [project, clip]);
  const about = clip.reason ?? clip.hook;
  const length = Math.round(outputDuration(clip));
  // Clips can be selected from the timeline or added at the end of the list.
  useEffect(() => {
    if (selected) showWithin(card.current);
  }, [selected]);
  return (
    <article
      ref={card}
      className={`${styles.card} ${selected ? styles.selected : ""}`}
    >
      <button
        className={styles.open}
        aria-pressed={selected}
        onClick={() => actions.onSelect(clip)}
      >
        <span className={styles.picture}>
          {(picture || isDrawn(project)) && (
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
            {hasOwnStyle(clip.appearance) && " · CUSTOM"}
            {clip.score !== undefined && (
              <span
                className={styles.score}
                title="An editorial estimate, not a prediction of views"
              >
                <Sparkles size={11} />
                {clip.score}
              </span>
            )}
          </span>
          <strong>{clip.title}</strong>
          <span className={styles.time}>
            {formatTime(clip.start)} – {formatTime(clip.end)}
            <b>
              {length < 60 ? `${length}s` : formatTime(length)}
              {speedOf(clip) !== 1 && ` · ${speedLabel(speedOf(clip))}`}
            </b>
          </span>
        </span>
      </button>
      {about && <p>{about}</p>}
      {selected && (
        <div className={styles.actions}>
          <button
            className={`${styles.action} ${styles.polish}`}
            title="Cuts pauses, highlights words, evens out the sound, adds a title and drafts the post"
            disabled={!!polishing}
            onClick={() => actions.onPolish([clip.id])}
          >
            {polishing ? (
              <LoaderCircle size={13} className="spin" aria-hidden="true" />
            ) : (
              <WandSparkles size={13} aria-hidden="true" />
            )}{" "}
            {polishing ?? "Polish this clip"}
          </button>
          {project.clips.length > 1 && !polishing && (
            <button
              className={`${styles.action} ${styles.polish}`}
              onClick={() => actions.onPolish()}
            >
              Polish all
            </button>
          )}
        </div>
      )}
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
