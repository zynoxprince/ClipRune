"use client";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Play } from "lucide-react";
import { keptSeconds } from "@/lib/cuts";
import { shorten } from "@/lib/local-suggestions";
import { wordsInCuts, type ClipText } from "@/lib/text-cuts";
import { formatLength, formatTime } from "@/lib/transcript";
import type { Clip, Cut } from "@/lib/types";
import { goOnAt } from "./go-on-at";
import { Pages } from "./pages";
import styles from "./cut-list.module.css";

/** Heard before a cut when somebody checks how it sounds. */
const RUN_UP = 1.5;
/** Hours of a talk have thousands of cuts, which take long to draw at once. */
const PAGE = 100;

/**
 * How much shorter a clip has become, and every single cut to look at. It has
 * its place before there is any, so the first one moves no words.
 */
export function CutSummary({
  clip,
  ...rows
}: {
  clip: Clip;
  text: ClipText;
  /** Where the playhead is. */
  time: number;
  onPlayFrom: (time: number) => void;
  onChange: (changes: Partial<Clip>) => void;
}) {
  const { cuts = [] } = clip;
  if (!cuts.length)
    return (
      <p className={styles.none} role="status">
        Nothing cut yet · {formatLength(clip.end - clip.start)}
      </p>
    );
  return <Summary clip={clip} cuts={cuts} {...rows} />;
}

type Props = Parameters<typeof CutSummary>[0] & { cuts: readonly Cut[] };

function Summary({ onChange, ...rows }: Props) {
  const { clip, cuts } = rows;
  const [isOpen, setOpen] = useState(false);
  return (
    <details
      className={styles.summary}
      open={isOpen}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span role="status">
          {cuts.length.toLocaleString("en-US")} cut
          {cuts.length === 1 ? "" : "s"} · {formatLength(clip.end - clip.start)}{" "}
          → <strong>{formatLength(keptSeconds(clip))}</strong>
        </span>
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      {isOpen && <Rows key={clip.id} {...rows} onChange={onChange} />}
      <button
        className="text-link"
        onClick={() => onChange({ tighten: undefined, cuts: undefined })}
      >
        Remove all cuts
      </button>
    </details>
  );
}

function Rows({ clip, cuts, text, time, onPlayFrom, onChange }: Props) {
  /** What is wrong was heard a moment ago, so the list begins there. */
  const [nearest] = useState(() => {
    const next = cuts.findIndex((cut) => cut.end + RUN_UP >= time);
    return next < 0 ? cuts.length - 1 : next;
  });
  const [page, setPage] = useState(Math.floor(nearest / PAGE));
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const { current } = list;
    const row = current?.children[nearest % PAGE] as HTMLElement | undefined;
    if (current && row)
      current.scrollTop = row.offsetTop - current.offsetTop - current.clientTop;
  }, [nearest]);

  const shown = Math.min(page, Math.ceil(cuts.length / PAGE) - 1);
  const from = shown * PAGE;
  const here = useMemo(() => cuts.slice(from, from + PAGE), [cuts, from]);
  const said = useMemo(() => wordsInCuts(text, here), [text, here]);
  const restore = (index: number) => {
    const rest = cuts.filter((cut) => cut !== here[index]);
    onChange({
      cuts: rest.length ? rest : undefined,
      // An automatic cut would be found again, so the search has to stop.
      ...(here[index].kind !== "manual" && { tighten: undefined }),
    });
    goOnAt(`${id}${Math.min(index, here.length - 2)}`);
  };
  return (
    <>
      <ul ref={list} aria-label="Cuts in this clip">
        {here.map((cut, index) => (
          <li key={cut.start}>
            <span>
              {cut.kind === "pause"
                ? "Pause"
                : shorten(said[index], 60) || "Cut"}
              <small>
                {formatTime(cut.start, true)} ·{" "}
                {(cut.end - cut.start).toFixed(2)} s
              </small>
            </span>
            <button
              className="icon-button"
              aria-label="Listen to this cut"
              title="Listen to this cut"
              onClick={() =>
                onPlayFrom(Math.max(clip.start, cut.start - RUN_UP))
              }
            >
              <Play size={14} />
            </button>
            <button
              id={`${id}${index}`}
              className="text-link"
              onClick={() => restore(index)}
            >
              Restore
            </button>
          </li>
        ))}
      </ul>
      <Pages
        what="cuts"
        count={cuts.length}
        size={PAGE}
        page={shown}
        onPage={setPage}
      />
    </>
  );
}
