"use client";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  LoaderCircle,
  Plus,
  X,
} from "lucide-react";
import { RECORDED_FILES } from "@/lib/dropped-file";
import { fileSize } from "@/lib/file-size";
import { describeProgress, type Progress } from "@/lib/time-left";
import { formatTime } from "@/lib/transcript";
import { followPointer } from "./follow-pointer";
import { goOnAt } from "./go-on-at";
import { lengthOf, type Chosen, type Joining } from "./use-joining";
import { WorkProgress } from "./work-progress";
import styles from "./join-list.module.css";

/** Several of them, in words. */
export const counted = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

/** Files that somebody drags into the window while such a list is open. */
export type Drops = {
  /** They are above it right now. */
  hovering: boolean;
  /** Takes them. */
  ref: Ref<(files: readonly File[]) => void>;
};

/** Videos in the order in which they are seen, which can be changed. */
export function JoinList({
  joining,
  label,
  word,
  resting,
  drops,
  adds = "Add more",
  asks = false,
  detail,
  canLeaveOut = () => true,
}: {
  joining: Joining;
  label: string;
  /** What one of them is called. */
  word: string;
  /** Nothing can be changed while they are put together. */
  resting: boolean;
  drops: Drops;
  /** What the button says that takes more of them. */
  adds?: ReactNode;
  /** Asks for more of them right away, as there is nothing else to do here. */
  asks?: boolean;
  /** Something about one of them that is worth to know. */
  detail?: (entry: Chosen) => ReactNode;
  canLeaveOut?: (entry: Chosen) => boolean;
}) {
  const { entries, converting, seconds, add } = joining;
  /** The order while one of them is dragged. */
  const [draft, setDraft] = useState<readonly string[] | null>(null);
  /** Tells people who cannot see it where a video has gone. */
  const [moved, setMoved] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const more = useRef<HTMLInputElement>(null);
  const useless = entries.filter(({ problem }) => problem);
  useImperativeHandle(
    drops.ref,
    () => (files) => {
      if (!resting) add(files);
    },
    [add, resting],
  );

  // The click that has opened the list still counts for the browser.
  useEffect(() => {
    if (asks) more.current?.click();
  }, [asks]);

  function step(index: number, by: 1 | -1) {
    const to = index + by;
    const { id, name } = entries[index];
    const order = entries.map(({ id }) => id);
    joining.arrange(inserted(order, id, order[to]));
    setMoved(`${name} is number ${to + 1} of ${entries.length} now.`);
    // At the end of the list, there is only one way left.
    const isLast = to === (by < 0 ? 0 : entries.length - 1);
    goOnAt(`${by < 0 === isLast ? "down" : "up"}-${id}`);
  }
  function leaveOut(index: number) {
    const { id } = entries[index];
    const next = entries[index + 1] ?? entries[index - 1];
    joining.leaveOut([id]);
    goOnAt(next && canLeaveOut(next) ? `out-${next.id}` : "add-more");
  }
  /** Drags one of them to another place in the list. */
  function drag(event: ReactPointerEvent<HTMLElement>, id: string) {
    // Fingers scroll the list, and have buttons for this.
    if (event.button !== 0 || event.pointerType !== "mouse" || resting) return;
    if ((event.target as Element).closest("button")) return;
    const row = event.currentTarget;
    let order = entries.map(({ id }) => id);
    followPointer(event, {
      move({ clientY }) {
        for (const other of list.current?.children ?? []) {
          const { id: target } = (other as HTMLElement).dataset;
          const { top, bottom } = other.getBoundingClientRect();
          if (!target || clientY < top || clientY >= bottom) continue;
          // Rows of different heights would change places over and over.
          const isBelow = order.indexOf(target) > order.indexOf(id);
          const middle = (top + bottom) / 2;
          if (target === id || isBelow !== clientY > middle) return;
          order = inserted(order, id, target);
          setDraft(order);
          void row.scrollIntoView({ block: "nearest" });
          return;
        }
      },
      done() {
        setDraft(null);
        joining.arrange(order);
      },
      cancel: () => setDraft(null),
    });
  }

  return (
    <>
      <ol
        ref={list}
        className={styles.list}
        aria-label={label}
        data-dropping={(drops.hovering && !resting) || undefined}
      >
        {entries.map((entry, index) => (
          <li
            key={entry.id}
            data-id={entry.id}
            className={entry.problem ? styles.useless : undefined}
            // A row that moves in the page would let go of the pointer.
            style={{ order: draft?.indexOf(entry.id) }}
            onPointerDown={(event) => drag(event, entry.id)}
          >
            <Picture entry={entry} />
            <span className={styles.name}>
              <strong title={entry.name}>{entry.name}</strong>
              <small>
                {!entry.problem && detail?.(entry)}
                <Details entry={entry} converting={converting} />
              </small>
            </span>
            <button
              id={`up-${entry.id}`}
              className="icon-button"
              aria-label={`Move ${entry.name} up`}
              disabled={index === 0 || resting}
              onClick={() => step(index, -1)}
            >
              <ArrowUp size={16} />
            </button>
            <button
              id={`down-${entry.id}`}
              className="icon-button"
              aria-label={`Move ${entry.name} down`}
              disabled={index === entries.length - 1 || resting}
              onClick={() => step(index, 1)}
            >
              <ArrowDown size={16} />
            </button>
            <button
              id={`out-${entry.id}`}
              className="icon-button"
              style={{ visibility: canLeaveOut(entry) ? undefined : "hidden" }}
              aria-label={`Leave out ${entry.name}`}
              disabled={resting}
              onClick={() => leaveOut(index)}
            >
              <X size={16} />
            </button>
          </li>
        ))}
      </ol>
      <p className="sr-only" role="status">
        {moved}
      </p>
      <div className={styles.under}>
        <button
          id="add-more"
          className="text-link"
          disabled={resting}
          onClick={() => more.current?.click()}
        >
          <Plus size={15} aria-hidden="true" /> {adds}
        </button>
        {useless.some(canLeaveOut) && useless.length < entries.length && (
          <button
            className="text-link"
            disabled={resting}
            onClick={() =>
              joining.leaveOut(useless.filter(canLeaveOut).map(({ id }) => id))
            }
          >
            Leave out what cannot be used
          </button>
        )}
        <span>
          {counted(entries.length, word)} · {formatTime(seconds)}
        </span>
      </div>
      <input
        ref={more}
        type="file"
        multiple
        accept={RECORDED_FILES}
        className="sr-only"
        tabIndex={-1}
        aria-label={`Add more ${word}s`}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          add(files);
        }}
      />
    </>
  );
}

/** What recorders heard while the videos of such a list were made. */
export function SoundsBeside({
  joining: { beside, leaveOut },
  resting,
  isUsed = true,
}: {
  joining: Joining;
  resting: boolean;
  /** Their videos become one project, so it is clear where they belong. */
  isUsed?: boolean;
}) {
  if (!beside.length) return null;
  const isOne = beside.length === 1;
  const them = isOne ? "it" : "them";
  const label = `Separate recording${isOne ? "" : "s"}`;
  return (
    <>
      <span className="field-label">{label}</span>
      <ul className={`${styles.list} ${styles.beside}`} aria-label={label}>
        {beside.map(({ id, name, file }, index) => (
          <li key={id}>
            <span className={styles.picture} aria-hidden="true">
              <AudioLines size={16} />
            </span>
            <span className={styles.name}>
              <strong title={name}>{name}</strong>
              <small>{file && fileSize(file.size)}</small>
            </span>
            <button
              id={`out-${id}`}
              className="icon-button"
              aria-label={`Leave out ${name}`}
              disabled={resting}
              onClick={() => {
                const next = beside[index + 1] ?? beside[index - 1];
                leaveOut([id]);
                goOnAt(next ? `out-${next.id}` : "add-more");
              }}
            >
              <X size={16} />
            </button>
          </li>
        ))}
      </ul>
      <p className="hint">
        {isUsed
          ? `Next, ClipRune finds out where ${isOne ? "it belongs" : "they belong"}, and ${isOne ? "its" : "their"} sound takes the place of the camera’s.`
          : `Projects do not share recordings. Open the one that ${isOne ? "it belongs" : "they belong"} to later, and use ${them} there in the Sound tool.`}
      </p>
    </>
  );
}

/** How far it is, while videos are put together. */
export function JoinProgress({
  progress,
  what,
}: {
  progress: Progress;
  what: string;
}) {
  return (
    <WorkProgress share={progress.share}>
      <span>
        Putting {what} together… {describeProgress(progress)}
      </span>
    </WorkProgress>
  );
}

/** The same order, but with one of them in the place of another. */
function inserted(order: readonly string[], id: string, target: string) {
  const others = order.filter((other) => other !== id);
  return others.toSpliced(order.indexOf(target), 0, id);
}

function Picture({
  entry: { source, facts, picture, problem },
}: {
  entry: Chosen;
}) {
  return (
    <span
      className={styles.picture}
      style={picture ? { backgroundImage: `url(${picture})` } : undefined}
      aria-hidden="true"
    >
      {!facts && !problem && <LoaderCircle size={16} className="spin" />}
      {facts && source?.audioOnly && <AudioLines size={16} />}
    </span>
  );
}

function Details({
  entry,
  converting,
}: {
  entry: Chosen;
  converting: Joining["converting"];
}) {
  const { id, source, problem } = entry;
  if (problem) return problem;
  if (!source)
    return converting?.id === id
      ? `Converting… ${describeProgress(converting)}`
      : "Looking into it…";
  return (
    <>
      {formatTime(lengthOf(entry), true)}
      {!source.audioOnly && (
        <span className={styles.size}>
          {" "}
          · {source.width} × {source.height}
        </span>
      )}
    </>
  );
}
