"use client";
import {
  memo,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  cutPieces,
  removedPieces,
  restorePieces,
  type ClipText,
} from "@/lib/text-cuts";
import type { Clip, Project } from "@/lib/types";
import { followPointer } from "./follow-pointer";
import styles from "./text-cuts.module.css";

/** More words at once are slow to draw and hard to find your way in. */
const PAGE = 300;
/** A silence this long starts a new paragraph. */
const NEW_PARAGRAPH = 1.2;
/** How much is heard before a joint when somebody checks it. */
const RUN_UP = 1;

/** Neighbouring pieces that are being cut, or brought back, together. */
type Stroke = { from: number; to: number; cut: boolean };

const pieceOf = (target: EventTarget | null) => {
  const piece =
    target instanceof Element
      ? target.closest<HTMLElement>("[data-piece]")
      : null;
  return piece ? Number(piece.dataset.piece) : undefined;
};

/** The words of a clip. Cutting one here cuts it from the video. */
export function TextCuts({
  project,
  clip,
  text,
  time,
  playing,
  seek,
  onChange,
}: {
  project: Project;
  clip: Clip;
  text: ClipText;
  time: number;
  playing: boolean;
  seek: (time: number) => void;
  onChange: (changes: Partial<Clip>) => void;
}) {
  const { pieces, exact } = text;
  const { start, end, cuts } = clip;
  const removed = useMemo(
    () => removedPieces(text, { start, end, cuts }),
    [text, start, end, cuts],
  );
  const [stroke, setStroke] = useState<Stroke | null>(null);
  const [tabStop, setTabStop] = useState(0);
  const [page, setPage] = useState(0);
  /** The clip as it was when cutting more of it was refused. */
  const [refused, setRefused] = useState<Pick<Clip, "cuts"> | null>(null);
  const area = useRef<HTMLDivElement>(null);
  /** Where Shift continues from. */
  const last = useRef<{ index: number; cut: boolean } | null>(null);
  const hint = useId();

  const pages = Math.max(1, Math.ceil(pieces.length / PAGE));
  const spoken = pieces.findIndex(
    (piece) => time >= piece.start && time < piece.end,
  );
  // Playback turns the pages along with the speaker.
  const follow = playing && spoken >= 0 ? Math.floor(spoken / PAGE) : page;
  const shown = Math.min(follow, pages - 1);
  if (shown !== page) setPage(shown);
  const from = shown * PAGE;
  const to = Math.min(pieces.length, from + PAGE);

  function apply({ from, to, cut }: Stroke) {
    const first = Math.min(from, to);
    const final = Math.max(from, to);
    last.current = { index: to, cut };
    setTabStop(to);
    if (removed.slice(first, final + 1).every((gone) => gone === cut)) return;
    if (cut) {
      const cuts = cutPieces(clip, text, first, final);
      if (!cuts) {
        setRefused({ cuts: clip.cuts });
        return;
      }
      onChange({ cuts });
    } else onChange(restorePieces(clip, text, first, final, project));
    setRefused(null);
    // Play then starts just before the change, to hear how it sounds.
    if (!playing) seek(Math.max(start, pieces[first].start - RUN_UP));
  }

  function press(event: ReactPointerEvent<HTMLElement>) {
    const index = pieceOf(event.target);
    if (event.button || index === undefined) return;
    const begun =
      event.shiftKey && last.current && last.current.index < pieces.length
        ? { from: last.current.index, to: index, cut: last.current.cut }
        : { from: index, to: index, cut: !removed[index] };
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
    let next: number | undefined;
    if (event.key === "ArrowRight") next = index + 1;
    else if (event.key === "ArrowLeft") next = index - 1;
    else if (event.key === "ArrowDown" || event.key === "ArrowUp")
      next = acrossLines(
        event.target as HTMLElement,
        event.key === "ArrowDown",
      );
    else if (event.key === "Home") next = from;
    else if (event.key === "End") next = to - 1;
    else if (event.key !== "Delete" && event.key !== "Backspace") return;
    // These keys mean something else to the rest of the editor.
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Delete" || event.key === "Backspace") {
      apply({ from: index, to: index, cut: true });
      return;
    }
    if (next === undefined || next < from || next >= to) return;
    if (event.shiftKey) apply({ from: index, to: next, cut: removed[index] });
    focus(next);
  }

  const marked = stroke && {
    first: Math.min(stroke.from, stroke.to),
    final: Math.max(stroke.from, stroke.to),
    as: stroke.cut ? "cut" : "kept",
  };
  const paragraphs: number[][] = [];
  for (let index = from; index < to; index++) {
    const before = index > from ? pieces[index - 1] : undefined;
    if (
      !before ||
      !exact ||
      before.speaker !== pieces[index].speaker ||
      pieces[index].start - before.end > NEW_PARAGRAPH
    )
      paragraphs.push([]);
    paragraphs[paragraphs.length - 1].push(index);
  }
  const speakers = new Set(pieces.map((piece) => piece.speaker)).size > 1;
  const stop = tabStop >= from && tabStop < to ? tabStop : from;
  return (
    <>
      <p id={hint} className="hint">
        {exact
          ? "Press a word to cut it from the video, and again to bring it back. Drag across words to cut a whole phrase."
          : "Press a sentence to cut it from the video, and again to bring it back. Cutting single words needs a cloud transcription."}
      </p>
      <div
        ref={area}
        className={exact ? styles.words : styles.sentences}
        role="group"
        aria-label={exact ? "Words in this clip" : "Sentences in this clip"}
        aria-describedby={hint}
        onPointerDown={press}
        onKeyDown={onKey}
        onClick={(event) => {
          // Pointers are handled above; this is the keyboard or a screen reader.
          const index = pieceOf(event.target);
          if (event.detail === 0 && index !== undefined)
            apply({ from: index, to: index, cut: !removed[index] });
        }}
      >
        {paragraphs.map((paragraph) => {
          const { speaker } = pieces[paragraph[0]];
          return (
            <p key={paragraph[0]}>
              {speakers && speaker !== undefined && (
                <span
                  className={styles.speaker}
                  title={`Speaker ${speaker + 1}`}
                >
                  S{speaker + 1}
                </span>
              )}
              {paragraph.map((index) => (
                <Piece
                  key={index}
                  index={index}
                  text={pieces[index].text}
                  removed={removed[index]}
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
          );
        })}
      </div>
      {refused && refused.cuts === cuts && (
        <p className="error-text" role="alert">
          That would leave nothing of this clip.
        </p>
      )}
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
            {from + 1}–{to} of {pieces.length}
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
  removed,
  mark,
  spoken,
  tabbable,
}: {
  index: number;
  text: string;
  removed: boolean;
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
        aria-pressed={removed}
        tabIndex={tabbable ? 0 : -1}
      >
        {text}
      </button>{" "}
    </>
  );
});
