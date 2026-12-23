"use client";
import {
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  LoaderCircle,
  Plus,
  X,
} from "lucide-react";
import { fileKind, SOUND_FILES, VIDEO_FILES } from "@/lib/dropped-file";
import { fitsOneClip, maxExportSeconds } from "@/lib/export-settings";
import { canCopy, fillsFrame, frameFor } from "@/lib/join-plan";
import type { Becoming } from "@/lib/joined-project";
import { USUAL_STYLE } from "@/lib/starting-style";
import { formatTime } from "@/lib/transcript";
import { TRANSITIONS } from "@/lib/transitions";
import type { Transition } from "@/lib/types";
import { Choice } from "./controls";
import { Dialog } from "./dialog";
import { followPointer } from "./follow-pointer";
import { goOnAt } from "./go-on-at";
import { StartingStyle } from "./starting-style";
import {
  useJoining,
  type Chosen,
  type Joined,
  type NamedSource,
} from "./use-joining";
import type { StyleTools } from "./use-styles";
import { useWakeLock } from "./use-wake-lock";
import { useWorkTitle } from "./use-work-title";
import styles from "./join-dialog.module.css";

/** All in one project, so that work on them is done once, or each in its own. */
type Answer = Becoming | "apart";

/** Asks what several videos should become. */
export function JoinDialog({
  files,
  styles: styleTools,
  busy,
  onClose,
  onFile,
  onApart,
  onJoined,
}: {
  files: readonly File[];
  styles: StyleTools;
  /** They are on their way into the editor. */
  busy: boolean;
  onClose: () => void;
  /** Only one of them is left. */
  onFile: (file: File) => void;
  onApart: (files: NamedSource[]) => void;
  onJoined: (
    joined: Joined,
    becoming: Becoming,
    transition: Transition,
  ) => void;
}) {
  const [answer, setAnswer] = useState<Answer>("each");
  const [transition, setTransition] = useState<Transition>("none");
  const joining = useJoining(files, answer !== "apart");
  const { entries, looking, seconds, share, failure } = joining;
  /** The order while one of them is dragged. */
  const [draft, setDraft] = useState<readonly string[] | null>(null);
  /** Tells people who cannot see it where a video has gone. */
  const [moved, setMoved] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const more = useRef<HTMLInputElement>(null);
  const working = share !== undefined || busy;
  const percent = `${Math.round((share ?? 0) * 100)}%`;
  const word = entries.every(({ file }) => fileKind(file) === "music")
    ? "recording"
    : "video";
  const count = `${entries.length} ${word}${entries.length === 1 ? "" : "s"}`;
  useWakeLock(working);
  useWorkTitle(
    share !== undefined ? `${percent} Putting ${word}s together` : undefined,
  );
  const close = () => {
    joining.cancel();
    if (!busy) onClose();
  };
  const useless = entries.filter(({ problem }) => problem);

  function step(index: number, by: 1 | -1) {
    const to = index + by;
    const { id, file } = entries[index];
    const order = entries.map(({ id }) => id);
    joining.arrange(inserted(order, id, order[to]));
    setMoved(`${file.name} is number ${to + 1} of ${entries.length} now.`);
    // At the end of the list, there is only one way left.
    const isLast = to === (by < 0 ? 0 : entries.length - 1);
    goOnAt(`${by < 0 === isLast ? "down" : "up"}-${id}`);
  }
  function leaveOut(index: number) {
    const { id } = entries[index];
    const next = entries[index + 1] ?? entries[index - 1];
    joining.leaveOut([id]);
    goOnAt(next ? `out-${next.id}` : "add-more");
  }
  /** Drags one of them to another place in the list. */
  function drag(event: ReactPointerEvent<HTMLElement>, id: string) {
    // Fingers scroll the list, and have buttons for this.
    if (event.button !== 0 || event.pointerType !== "mouse" || working) return;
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
  async function start() {
    if (entries.length === 1) return onFile(entries[0].file);
    if (answer === "apart") return onApart(joining.sources);
    const joined = await joining.join();
    if (joined)
      onJoined(joined, answer, answer === "all" ? transition : "none");
  }

  return (
    <Dialog title={`Several ${word}s at once`} onClose={close}>
      <ol
        ref={list}
        className={styles.list}
        aria-label={`Your ${word}s in this order`}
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
              <strong title={entry.file.name}>{entry.file.name}</strong>
              <small>
                <Details entry={entry} />
              </small>
            </span>
            <button
              id={`up-${entry.id}`}
              className="icon-button"
              aria-label={`Move ${entry.file.name} up`}
              disabled={index === 0 || working}
              onClick={() => step(index, -1)}
            >
              <ArrowUp size={16} />
            </button>
            <button
              id={`down-${entry.id}`}
              className="icon-button"
              aria-label={`Move ${entry.file.name} down`}
              disabled={index === entries.length - 1 || working}
              onClick={() => step(index, 1)}
            >
              <ArrowDown size={16} />
            </button>
            <button
              id={`out-${entry.id}`}
              className="icon-button"
              aria-label={`Leave out ${entry.file.name}`}
              disabled={working}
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
          disabled={working}
          onClick={() => more.current?.click()}
        >
          <Plus size={15} aria-hidden="true" /> Add more
        </button>
        {useless.length > 0 && useless.length < entries.length && (
          <button
            className="text-link"
            disabled={working}
            onClick={() => joining.leaveOut(useless.map(({ id }) => id))}
          >
            Leave out what cannot be used
          </button>
        )}
        <span>
          {count} · {formatTime(seconds)}
        </span>
      </div>
      <input
        ref={more}
        type="file"
        multiple
        accept={`${VIDEO_FILES},${SOUND_FILES}`}
        className="sr-only"
        tabIndex={-1}
        aria-label="Add more videos"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          joining.add(files);
        }}
      />
      {entries.length > 1 && (
        <>
          <Choice
            label="What they become"
            value={answer}
            options={[
              { value: "each", label: "A clip for each" },
              { value: "all", label: "One clip of all" },
              { value: "apart", label: "A project for each" },
            ]}
            disabled={working}
            onChange={setAnswer}
          />
          <p className="hint">{explain(entries, answer, seconds)}</p>
          {answer === "all" && joining.hasPicture && (
            <>
              <span className="field-label">Between them</span>
              <Choice
                label="Between them"
                value={transition}
                options={TRANSITIONS}
                disabled={working}
                onChange={setTransition}
              />
            </>
          )}
        </>
      )}
      {(styleTools.own.length > 0 || styleTools.starting !== USUAL_STYLE) && (
        <StartingStyle tools={styleTools} />
      )}
      <div className="dialog-footer">
        {failure && (
          <p className="error-text" role="alert">
            {failure}
          </p>
        )}
        {share !== undefined && (
          <div className="export-progress" role="status">
            <div className="progress-track">
              <div style={{ width: percent }} />
            </div>
            <div>
              <span>
                Putting {count} together… {percent}
              </span>
            </div>
          </div>
        )}
        <div className="dialog-actions">
          <button
            className="button secondary"
            disabled={busy}
            onClick={working ? joining.cancel : close}
          >
            Cancel
          </button>
          <button
            className="button primary"
            disabled={
              working || looking || joining.blocked || entries.length === 0
            }
            onClick={() => void start()}
          >
            {busy
              ? "Preparing your workspace…"
              : answer === "apart" && entries.length > 1
                ? `Create ${entries.length} projects`
                : "Create project"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** The same order, but with one of them in the place of another. */
function inserted(order: readonly string[], id: string, target: string) {
  const others = order.filter((other) => other !== id);
  return others.toSpliced(order.indexOf(target), 0, id);
}

function Picture({ entry: { found, problem } }: { entry: Chosen }) {
  return (
    <span
      className={styles.picture}
      style={
        found?.picture
          ? { backgroundImage: `url(${found.picture})` }
          : undefined
      }
      aria-hidden="true"
    >
      {!found && !problem && <LoaderCircle size={16} className="spin" />}
      {found?.source.audioOnly && <AudioLines size={16} />}
    </span>
  );
}

function Details({ entry: { found, problem } }: { entry: Chosen }) {
  if (problem) return problem;
  if (!found) return "Looking into it…";
  const { duration, width, height, audioOnly } = found.source;
  return (
    <>
      {formatTime(duration, true)}
      {!audioOnly && (
        <span className={styles.size}>
          {" "}
          · {width} × {height}
        </span>
      )}
    </>
  );
}

/** What the answer means for them. */
function explain(
  entries: readonly Chosen[],
  answer: Answer,
  seconds: number,
): string {
  if (answer === "apart")
    return "Each of them gets captions and a look of its own. That is best for long ones, like the episodes of a podcast.";
  const found = entries.flatMap(({ found, problem }) =>
    found && !problem ? [found] : [],
  );
  const limit = `${maxExportSeconds(720) / 60} minutes`;
  const long = found.some(({ source }) => !fitsOneClip(source.duration));
  const sentences =
    answer === "each"
      ? [
          "They share one look, their captions are made in one go, and one export makes all of them.",
          ...(long
            ? [`Find clips in those that are longer than ${limit}.`]
            : []),
        ]
      : [
          "They play one after the other, in this order.",
          ...(fitsOneClip(seconds)
            ? []
            : [
                `Together they are longer than ${limit}, which is too much for one clip, so find some in them.`,
              ]),
        ];
  const facts = found.flatMap(({ source, facts }) =>
    source.audioOnly ? [] : [facts],
  );
  if (facts.length > 1 && !canCopy(facts)) {
    const frame = frameFor(facts);
    sentences.push(
      facts.every((video) => fillsFrame(video, frame))
        ? "They were made in different ways, so putting them together takes a while."
        : "Those of another shape are seen as a whole, on a blurred copy of themselves. Putting them together takes a while.",
    );
  }
  return sentences.join(" ");
}
