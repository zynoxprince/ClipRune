"use client";
import {
  Fragment,
  memo,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ChevronLeft, ChevronRight, UnfoldVertical } from "lucide-react";
import { speakerColor, speakerLabels } from "@/lib/speakers";
import type { Piece as Said } from "@/lib/text-cuts";
import type { Project } from "@/lib/types";
import { followPointer } from "./follow-pointer";
import styles from "./word-picker.module.css";

/** More words at once are slow to draw and hard to find your way in. */
const PAGE = 300;
/** A silence this long starts a new paragraph. */
const NEW_PARAGRAPH = 1.2;
/** How much is heard before a place when somebody checks it. */
export const RUN_UP = 1;

/** The playhead, and how to move it. */
export type PlaceInClip = {
  time: number;
  playing: boolean;
  seek: (time: number) => void;
};
/** Neighbouring pieces that are being chosen, or left alone, together. */
type Stroke = { from: number; to: number; on: boolean };

const pieceOf = (target: EventTarget | null) => {
  const piece =
    target instanceof Element
      ? target.closest<HTMLElement>("[data-piece]")
      : null;
  return piece ? Number(piece.dataset.piece) : undefined;
};

/** What is said in a clip, to choose words in it like in a text. */
export function WordPicker({
  project,
  pieces,
  chosen,
  visible: some,
  folds,
  exact = true,
  purpose,
  label,
  hint,
  time,
  playing,
  onChange,
}: {
  /** Has the names and colors of those who talk. */
  project: Pick<Project, "accent" | "speakers">;
  pieces: readonly Said[];
  /** Whether each of them is one of those that somebody has chosen. */
  chosen: readonly boolean[];
  /** Those that can be seen, unless it is all of them. */
  visible?: readonly number[];
  /** How many are folded up before some of them, and a way to see those. */
  folds?: {
    before: ReadonlyMap<number, number>;
    label: (first: number, hidden: number) => string;
    seconds: (first: number, hidden: number) => string;
    onOpen: (first: number) => void;
  };
  /** Single words, or else whole sentences. */
  exact?: boolean;
  /** What happens to those that are chosen. */
  purpose: "cut" | "bleep";
  label: string;
  hint: string;
  time: number;
  playing: boolean;
  /** From the first to the final one, all of them become the same. */
  onChange: (first: number, final: number, on: boolean) => void;
}) {
  const visible = useMemo(
    () => some ?? pieces.map((_, index) => index),
    [some, pieces],
  );
  const [stroke, setStroke] = useState<Stroke | null>(null);
  const [tabStop, setTabStop] = useState(0);
  const [page, setPage] = useState(0);
  const area = useRef<HTMLDivElement>(null);
  /** Where Shift continues from. */
  const last = useRef<{ index: number; on: boolean } | null>(null);
  const hintId = useId();

  const pages = Math.max(1, Math.ceil(visible.length / PAGE));
  const spoken = pieces.findIndex(
    (piece) => time >= piece.start && time < piece.end,
  );
  // Playback turns the pages along with the speaker.
  const heard = playing ? visible.indexOf(spoken) : -1;
  const follow = heard >= 0 ? Math.floor(heard / PAGE) : page;
  const shown = Math.min(follow, pages - 1);
  if (shown !== page) setPage(shown);
  const from = shown * PAGE;
  const to = Math.min(visible.length, from + PAGE);
  const here = visible.slice(from, to);

  function apply({ from, to, on }: Stroke) {
    const first = Math.min(from, to);
    const final = Math.max(from, to);
    last.current = { index: to, on };
    setTabStop(to);
    if (chosen.slice(first, final + 1).some((is) => is !== on))
      onChange(first, final, on);
  }

  function press(event: ReactPointerEvent<HTMLElement>) {
    const index = pieceOf(event.target);
    if (event.button || index === undefined) return;
    const begun =
      event.shiftKey && last.current && last.current.index < pieces.length
        ? { from: last.current.index, to: index, on: last.current.on }
        : { from: index, to: index, on: !chosen[index] };
    let latest: Stroke = begun;
    // A finger may be about to scroll, so it marks nothing before it moves.
    if (event.pointerType !== "touch") setStroke(begun);
    followPointer(event, {
      move: ({ clientX, clientY }) => {
        const over = pieceOf(document.elementFromPoint(clientX, clientY));
        if (over !== undefined) latest = { ...begun, to: over };
        setStroke(latest);
      },
      done: () => {
        setStroke(null);
        apply(latest);
      },
      cancel: () => setStroke(null),
    });
  }

  function focus(index: number) {
    setTabStop(index);
    area.current
      ?.querySelector<HTMLElement>(`[data-piece="${index}"]`)
      ?.focus();
  }
  /** The closest piece in the next or previous line of text. */
  function acrossLines(current: HTMLElement, down: boolean) {
    const here = current.getBoundingClientRect();
    const centre = here.left + here.width / 2;
    let best: { index: number; line: number; distance: number } | undefined;
    for (const element of area.current!.querySelectorAll<HTMLElement>(
      "[data-piece]",
    )) {
      const box = element.getBoundingClientRect();
      const line = down ? box.top - here.top : here.top - box.top;
      if (line < here.height / 2) continue;
      const distance = Math.abs(box.left + box.width / 2 - centre);
      if (
        !best ||
        line < best.line - 2 ||
        (line < best.line + 2 && distance < best.distance)
      )
        best = { index: Number(element.dataset.piece), line, distance };
    }
    return best?.index;
  }
  function onKey(event: ReactKeyboardEvent<HTMLElement>) {
    const index = pieceOf(event.target);
    if (index === undefined || event.ctrlKey || event.metaKey || event.altKey)
      return;
    const place = here.indexOf(index);
    let next: number | undefined;
    if (event.key === "ArrowRight") next = here[place + 1];
    else if (event.key === "ArrowLeft") next = here[place - 1];
    else if (event.key === "ArrowDown" || event.key === "ArrowUp")
      next = acrossLines(
        event.target as HTMLElement,
        event.key === "ArrowDown",
      );
    else if (event.key === "Home") next = here[0];
    else if (event.key === "End") next = here[here.length - 1];
    else if (event.key !== "Delete" && event.key !== "Backspace") return;
    // These keys mean something else to the rest of the editor.
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Delete" || event.key === "Backspace") {
      apply({ from: index, to: index, on: true });
      return;
    }
    if (next === undefined) return;
    if (event.shiftKey) apply({ from: index, to: next, on: chosen[index] });
    focus(next);
  }

  const marked = stroke && {
    first: Math.min(stroke.from, stroke.to),
    final: Math.max(stroke.from, stroke.to),
    as: stroke.on ? purpose : "kept",
  };
  const paragraphs: number[][] = [];
  for (const [place, index] of here.entries()) {
    const before = place > 0 ? pieces[here[place - 1]] : undefined;
    if (
      !before ||
      !exact ||
      folds?.before.has(index) ||
      before.speaker !== pieces[index].speaker ||
      pieces[index].start - before.end > NEW_PARAGRAPH
    )
      paragraphs.push([]);
    paragraphs[paragraphs.length - 1].push(index);
  }
  const { speakers } = project;
  const nameOf = useMemo(
    () => speakerLabels(pieces, { speakers }),
    [pieces, speakers],
  );
  const stop = here.includes(tabStop) ? tabStop : here[0];
  return (
    <>
      <p id={hintId} className="hint">
        {hint}
      </p>
      <div
        ref={area}
        className={`${exact ? styles.words : styles.sentences} ${styles[purpose]}`}
        role="group"
        aria-label={label}
        aria-describedby={hintId}
        onPointerDown={press}
        onKeyDown={onKey}
        onClick={(event) => {
          // Pointers are handled above; this is the keyboard or a screen reader.
          const index = pieceOf(event.target);
          if (event.detail === 0 && index !== undefined)
            apply({ from: index, to: index, on: !chosen[index] });
        }}
      >
        {paragraphs.map((paragraph) => {
          const [first] = paragraph;
          const { speaker } = pieces[first];
          const name = nameOf(speaker);
          const hidden = folds?.before.get(first);
          return (
            <Fragment key={first}>
              {folds && hidden && (
                <button
                  type="button"
                  className={styles.fold}
                  onClick={() => folds.onOpen(first)}
                >
                  <UnfoldVertical size={14} aria-hidden="true" />
                  {folds.label(first, hidden)}
                  <small>{folds.seconds(first, hidden)}</small>
                </button>
              )}
              <p>
                {name && speaker !== undefined && (
                  <span className={styles.speaker}>
                    <i style={{ background: speakerColor(project, speaker) }} />
                    {name}
                  </span>
                )}
                {paragraph.map((index) => (
                  <Piece
                    key={index}
                    index={index}
                    text={pieces[index].text}
                    chosen={chosen[index]}
                    mark={
                      marked && index >= marked.first && index <= marked.final
                        ? marked.as
                        : undefined
                    }
                    spoken={index === spoken}
                    tabbable={index === stop}
                  />
                ))}
              </p>
            </Fragment>
          );
        })}
      </div>
      {pages > 1 && (
        <div className={styles.pages}>
          <button
            className="icon-button"
            aria-label="Previous words"
            disabled={!shown}
            onClick={() => setPage(shown - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <span>
            {from + 1}–{to} of {visible.length}
          </span>
          <button
            className="icon-button"
            aria-label="More words"
            disabled={shown === pages - 1}
            onClick={() => setPage(shown + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </>
  );
}

/** Drawn again only when something about this very word changes. */
const Piece = memo(function Piece({
  index,
  text,
  chosen,
  mark,
  spoken,
  tabbable,
}: {
  index: number;
  text: string;
  chosen: boolean;
  mark?: string;
  spoken: boolean;
  tabbable: boolean;
}) {
  return (
    <>
      <button
        type="button"
        data-piece={index}
        data-mark={mark}
        data-spoken={spoken || undefined}
        aria-pressed={chosen}
        tabIndex={tabbable ? 0 : -1}
      >
        {text}
      </button>{" "}
    </>
  );
});
