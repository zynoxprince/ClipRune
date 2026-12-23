"use client";
import { Pause, Play } from "lucide-react";
import { useState } from "react";
import type { Difference } from "@/lib/correct-captions";
import { formatTime } from "@/lib/transcript";
import styles from "./differences.module.css";

/** How many rows of a long list are there at first. */
const ROWS = 60;
/** What is heard before and after some words, in seconds. */
const AROUND = 0.8;

export type Hearing = {
  time: number;
  playing: boolean;
  /** Plays the recording between two moments. Absent without any sound. */
  onHear?: (start: number, end: number) => void;
  onStop: () => void;
};
/** What was heard and how it can be written, to tick what is right. */
export function Differences({
  title,
  hint,
  items,
  isChosen,
  onChoose,
  hearing: { time, playing, onHear, onStop },
}: {
  title: string;
  hint: string;
  items: readonly Difference[];
  isChosen: (item: Difference) => boolean;
  onChoose: (items: readonly Difference[], chosen: boolean) => void;
  hearing: Hearing;
}) {
  const [rows, setRows] = useState(ROWS);
  const chosen = items.filter(isChosen).length;
  if (!items.length) return null;
  return (
    <section className={styles.group} aria-label={title}>
      <label className="check-row">
        <input
          type="checkbox"
          checked={chosen === items.length}
          ref={(input) => {
            if (input)
              input.indeterminate = chosen > 0 && chosen < items.length;
          }}
          onChange={(event) => onChoose(items, event.target.checked)}
        />
        <span>
          {title} · {items.length}
          <small>{hint}</small>
        </span>
      </label>
      <ul>
        {items.slice(0, rows).map((item) => {
          const { key, said, written, count, before, after } = item;
          const used = isChosen(item);
          const from = Math.max(0, item.start - AROUND);
          const to = item.end + AROUND;
          const heard = playing && time >= from && time < to;
          return (
            <li key={key}>
              <label>
                <input
                  type="checkbox"
                  aria-label={`Write “${written}” instead of “${said}”${count > 1 ? `, ${count} times` : ""}`}
                  checked={used}
                  onChange={(event) => onChoose([item], event.target.checked)}
                />
                <span dir="auto">
                  {before} {used ? <s>{said}</s> : <strong>{said}</strong>}{" "}
                  {used ? <strong>{written}</strong> : <s>{written}</s>} {after}
                </span>
                {count > 1 && <em>{count}×</em>}
              </label>
              {onHear && (
                <button
                  className="icon-button"
                  aria-label={`${heard ? "Stop" : "Hear"} “${said}” at ${formatTime(item.start, true)}`}
                  title={heard ? "Stop" : "Hear it"}
                  onClick={() => (heard ? onStop() : onHear(from, to))}
                >
                  {heard ? <Pause size={14} /> : <Play size={14} />}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {rows < items.length && (
        <button className="text-link" onClick={() => setRows(Infinity)}>
          Show {items.length - rows} more
        </button>
      )}
    </section>
  );
}
