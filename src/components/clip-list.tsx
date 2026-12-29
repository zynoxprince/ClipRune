"use client";
import {
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Copy,
  Ellipsis,
  Film,
  ListVideo,
  LoaderCircle,
  PencilLine,
  Plus,
  Rows3,
  Scissors,
  Sparkles,
  Trash2,
  WandSparkles,
} from "lucide-react";
import { hasOwnStyle, projectForClip } from "@/lib/appearance";
import { outputDuration, speedLabel, speedOf } from "@/lib/cuts";
import { fitsOneClip } from "@/lib/export-settings";
import { formatTime } from "@/lib/transcript";
import { isDrawn, sourceWord, type Clip, type Project } from "@/lib/types";
import { FrameThumb } from "./frame-thumb";
import { goOnAt } from "./go-on-at";
import { Menu } from "./menu";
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
/** Longer ones are hard to read anywhere. */
const TITLE_LENGTH = 150;

export type ClipActions = {
  onSelect: (clip: Clip) => void;
  onCreate: () => void;
  onUseAll: () => void;
  /** For projects that were made of several videos. */
  onUseEach?: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onRename: (id: string, title: string) => void;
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
  stills,
  canFind,
  polishing,
  awaited,
  search,
  actions,
}: {
  project: Project;
  selectedId: string | null;
  stills: SourceStills;
  /** There are captions to search, or a video to get them from. */
  canFind: boolean;
  /** What has to happen before clips can be polished, while it does. */
  polishing?: string;
  /** Some are looked for as soon as the captions are there. */
  awaited: boolean;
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
  const hint = useShortcutHint();
  const source = sourceWord(project);
  return (
    <>
      <div className={styles.toolbar}>
        <div className={styles.row}>
          <button
            className={`button full ${clips.length ? "secondary" : "primary"}`}
            disabled={!canFind}
            onClick={actions.onAnalyze}
          >
            <Sparkles size={16} aria-hidden="true" /> Find clips
          </button>
          {clips.length > 0 && (
            <>
              <button
                className="icon-button"
                aria-label="Create a clip manually"
                title={hint("New clip at the playhead", "new-clip")}
                onClick={actions.onCreate}
              >
                <Plus size={18} />
              </button>
              <Menu
                label="More for clips"
                groups={[
                  {
                    items: [
                      clips.length > 1 && {
                        label: "Polish all",
                        detail: "Cuts pauses, evens out the sound and more",
                        Icon: WandSparkles,
                        disabled: !!polishing,
                        run: () => actions.onPolish(),
                      },
                      !!actions.onUseEach && {
                        label: `Make a clip of each ${source}`,
                        Icon: Rows3,
                        run: actions.onUseEach,
                      },
                      !!actions.onVideos && {
                        label: `Add ${source}s`,
                        detail: project.parts
                          ? "Or change their order"
                          : "To make clips of all of them",
                        Icon: ListVideo,
                        run: actions.onVideos,
                      },
                    ],
                  },
                  {
                    title: "Order of clips",
                    items:
                      clips.length > 2
                        ? Object.entries(ORDERS).map(([id, { label }]) => ({
                            label,
                            checked: id === order,
                            run: () => setOrder(id as Order),
                          }))
                        : [],
                  },
                ]}
              >
                <Ellipsis size={18} aria-hidden="true" />
              </Menu>
            </>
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
        {!clips.length && (
          <div className="panel-empty">
            <Scissors size={29} />
            <h3>
              Your next great clip
              <br />
              is in here somewhere.
            </h3>
            <p>
              {awaited
                ? `ClipRune is listening to your ${source}. Its clips show up here when it is done.`
                : canFind
                  ? "Let ClipRune find the best moments for you, or set your own in and out points."
                  : `Attach the ${source} or add a transcript to find clips, or create one manually.`}
            </p>
            {!canFind && (
              <button
                className="button secondary"
                onClick={actions.onTranscript}
              >
                Add transcript
              </button>
            )}
            <button className="text-link" onClick={actions.onCreate}>
              Create a clip manually
            </button>
            {actions.onUseEach && (
              <button className="text-link" onClick={actions.onUseEach}>
                Or make a clip of each {source}
              </button>
            )}
            <button className="text-link" onClick={actions.onUseAll}>
              Or use all of it as one clip
              {!fitsOneClip(project.duration) && ", for its sound"}
            </button>
            {actions.onVideos && (
              <button className="text-link" onClick={actions.onVideos}>
                Or add more {source}s first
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
  polishing,
  actions,
}: {
  project: Project;
  clip: Clip;
  number: number;
  picture?: HTMLCanvasElement | null;
  selected: boolean;
  polishing?: string;
  actions: ClipActions;
}) {
  const hint = useShortcutHint();
  const card = useRef<HTMLElement>(null);
  const renameId = useId();
  /** Somebody writes another title. */
  const [naming, setNaming] = useState(false);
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
      onClick={({ detail, target }) => {
        // The first click of two may have moved another part of the card here.
        const isPlace = !(target as Element).closest(`.${styles.actions}`);
        if (selected && detail === 2 && isPlace) setNaming(true);
      }}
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
      {selected && naming && (
        <ClipTitle
          title={clip.title}
          onDone={(title) => {
            setNaming(false);
            if (title && title !== clip.title) actions.onRename(clip.id, title);
          }}
          // Whoever used the keyboard goes on where they have been.
          onLeave={() => goOnAt(renameId)}
        />
      )}
      {about && <p className={selected ? undefined : styles.other}>{about}</p>}
      {selected && (
        <div className={styles.actions}>
          <button
            className={styles.polish}
            aria-label={polishing ?? "Polish this clip"}
            title="Cuts pauses, highlights words, evens out the sound, adds a title and drafts the post"
            disabled={!!polishing}
            onClick={() => actions.onPolish([clip.id])}
          >
            {polishing ? (
              <LoaderCircle size={13} className="spin" aria-hidden="true" />
            ) : (
              <WandSparkles size={13} aria-hidden="true" />
            )}
            <span>{polishing ?? "Polish"}</span>
          </button>
          <button
            id={renameId}
            className="icon-button"
            aria-label="Rename"
            title="Change the title of this clip"
            onClick={() => setNaming(true)}
          >
            <PencilLine size={15} />
          </button>
          <button
            className="icon-button"
            aria-label="Duplicate"
            title={hint("Duplicate this clip", "duplicate")}
            onClick={actions.onDuplicate}
          >
            <Copy size={15} />
          </button>
          <button
            className="icon-button"
            aria-label="Delete"
            title={hint("Delete this clip", "delete")}
            onClick={actions.onDelete}
          >
            <Trash2 size={15} />
          </button>
        </div>
      )}
    </article>
  );
}

/** Lies over the title of a card, to write another one there. */
function ClipTitle({
  title,
  onDone,
  onLeave,
}: {
  title: string;
  /** Without a title, everything stays as it was. */
  onDone: (title?: string) => void;
  onLeave: () => void;
}) {
  const [draft, setDraft] = useState(title);
  const isOver = useRef(false);
  const finish = (title?: string) => {
    if (isOver.current) return;
    isOver.current = true;
    onDone(title);
  };
  // The list can make room for something else while somebody writes.
  const leave = useEffectEvent(() => finish(draft.trim()));
  useEffect(() => () => leave(), []);
  return (
    <textarea
      autoFocus
      className={styles.title}
      aria-label="Clip title"
      rows={1}
      maxLength={TITLE_LENGTH}
      value={draft}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft(event.target.value.replace(/\s*\n/g, " "))}
      onBlur={() => finish(draft.trim())}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        finish(event.key === "Enter" ? draft.trim() : undefined);
        onLeave();
      }}
    />
  );
}
