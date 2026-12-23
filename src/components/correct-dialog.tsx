"use client";
import { useEffect, useId, useState } from "react";
import { Pause, Play, SpellCheck } from "lucide-react";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import {
  compareWithScript,
  type Captions,
  type Comparison,
  type Difference,
} from "@/lib/script-captions";
import { formatTime } from "@/lib/transcript";
import type { Cue, Project } from "@/lib/types";
import { hasUnspacedWords } from "@/lib/word-likeness";
import styles from "./correct-dialog.module.css";
import { Dialog } from "./dialog";

/** Nobody wants to wait after every letter. */
const PAUSE = 300;
/** How many rows of a long list are there at first. */
const ROWS = 60;
/** What is heard before and after some words, in seconds. */
const AROUND = 0.8;

export type Correction = {
  text: string;
  captions: Captions;
  /** What was replaced, as titles and posts can have the same words. */
  corrected: Pick<Difference, "said" | "written">[];
  /** How many words that are. */
  count: number;
};

/** Compares captions with what was read, after somebody has pasted it. */
function useComparison({ cues, words }: Project, text: string) {
  const [found, setFound] = useState<{
    text: string;
    cues: Cue[];
    comparison: Comparison;
  }>();
  const isKnown = found?.text === text && found.cues === cues;
  const isFirst = !found;
  useEffect(() => {
    if (isKnown || !text.trim()) return;
    const timer = setTimeout(
      () =>
        setFound({
          text,
          cues,
          comparison: compareWithScript({ cues, words }, text),
        }),
      isFirst ? 0 : PAUSE,
    );
    return () => clearTimeout(timer);
  }, [text, cues, words, isKnown, isFirst]);
  return text.trim() ? { comparison: found?.comparison, isKnown } : {};
}

/** Says in a sentence or two how captions and a text go together. */
function describe({ share, signs, differences }: Comparison, text: string) {
  if (!share)
    return hasUnspacedWords(text)
      ? "Languages without spaces between words, such as Chinese, Japanese and Thai, cannot be compared yet."
      : "Your captions have nothing in common with this text. Both have to be in the same language.";
  if (!signs && !differences.length)
    return "Your captions are written like this text already.";
  const percent = Math.round(share * 100);
  return [
    `${percent || "Less than 1"}% of what is said follows this text.`,
    signs > 0 &&
      `${signs === 1 ? "One word gets" : `${signs} words get`} its punctuation and capital letters.`,
  ]
    .filter(Boolean)
    .join(" ");
}

export function CorrectDialog({
  project,
  time,
  playing,
  onHear,
  onStop,
  onApply,
  onClose,
}: {
  project: Project;
  time: number;
  playing: boolean;
  /** Plays the recording between two moments. Absent without any sound. */
  onHear?: (start: number, end: number) => void;
  onStop: () => void;
  onApply: (correction: Correction) => void;
  onClose: () => void;
}) {
  const field = useId();
  const [text, setText] = useState(project.script ?? "");
  const [decided, setDecided] = useState<ReadonlyMap<string, boolean>>(
    new Map(),
  );
  const { comparison, isKnown } = useComparison(project, text);
  const isChosen = ({ key, same }: Difference) => decided.get(key) ?? same;
  const choose = (items: readonly Difference[], chosen: boolean) =>
    setDecided(
      new Map([...decided, ...items.map(({ key }) => [key, chosen] as const)]),
    );
  const differences = comparison?.differences ?? [];
  const chosen = differences.filter(isChosen);
  const list = (items: Difference[], title: string, hint: string) =>
    !!items.length && (
      <Differences
        title={title}
        hint={hint}
        items={items}
        isChosen={isChosen}
        onChoose={choose}
        {...{ time, playing, onHear, onStop }}
      />
    );
  return (
    <Dialog title="Correct misheard words" wide onClose={onClose}>
      <p className="muted">
        Paste what was read, such as a script. Where somebody says it, your
        captions get its names, spelling and punctuation. Nothing is added that
        nobody said.
      </p>
      <label className="field-label" htmlFor={field}>
        What was read
      </label>
      <textarea
        id={field}
        dir="auto"
        rows={6}
        value={text}
        maxLength={PROJECT_LIMITS.scriptCharacters}
        placeholder="Your script, an article, lyrics…"
        onChange={(event) => setText(event.target.value)}
      />
      <p className="hint" role="status">
        {!text.trim()
          ? "It stays on this device."
          : comparison && isKnown
            ? describe(comparison, text)
            : "Comparing…"}
      </p>
      {list(
        differences.filter(({ same }) => same),
        "Misheard words",
        "They sound the same, so the text knows how to write them.",
      )}
      {list(
        differences.filter(({ same }) => !same),
        "Said in other words",
        "These stay like they were said. Tick what should be as in the text.",
      )}
      <div className="dialog-actions">
        <button
          className="button primary"
          disabled={
            !comparison || !isKnown || !(chosen.length || comparison.signs)
          }
          onClick={() =>
            comparison &&
            onApply({
              text,
              captions: comparison.correct(decided),
              corrected: chosen,
              count: chosen.reduce((sum, { count }) => sum + count, 0),
            })
          }
        >
          <SpellCheck size={16} aria-hidden="true" /> Correct captions
        </button>
      </div>
    </Dialog>
  );
}

function Differences({
  title,
  hint,
  items,
  isChosen,
  onChoose,
  time,
  playing,
  onHear,
  onStop,
}: {
  title: string;
  hint: string;
  items: readonly Difference[];
  isChosen: (item: Difference) => boolean;
  onChoose: (items: readonly Difference[], chosen: boolean) => void;
  time: number;
  playing: boolean;
  onHear?: (start: number, end: number) => void;
  onStop: () => void;
}) {
  const [rows, setRows] = useState(ROWS);
  const chosen = items.filter(isChosen).length;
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
