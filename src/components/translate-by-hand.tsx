"use client";
import { useId, useMemo, useRef, useState } from "react";
import { Check, Copy, FileText, X } from "lucide-react";
import { areSubtitles, readTranslation } from "@/lib/pasted-translation";
import { inParts } from "@/lib/translate-captions";
import type { Cue } from "@/lib/types";
import { Footer, type TranslationTask } from "./translation-parts";
import styles from "./translation-dialog.module.css";

/** Many translators do not take more than 5,000 letters at once. */
const PART_LETTERS = 4_500;
const MAX_FILE_BYTES = 2_000_000;

/** Lets people take their captions to any translator, and back from there. */
export function TranslateByHand({
  task,
  cues,
  onWrite,
}: {
  task: TranslationTask;
  /** All that there are, because subtitles can be for any of them. */
  cues: readonly Cue[];
  /** Somebody wants to write every caption themselves. */
  onWrite: () => void;
}) {
  const { into, passages } = task;
  const field = useId();
  const input = useRef<HTMLInputElement>(null);
  const [finished, setFinished] = useState(0);
  const [isCopied, setCopied] = useState(false);
  const [pasted, setPasted] = useState<{ file?: string; text: string }>({
    text: "",
  });
  const [problem, setProblem] = useState<string>();
  const parts = useMemo(() => inParts(passages, PART_LETTERS), [passages]);
  const [copied = []] = parts;
  const { found, message, isWrong } = useMemo(
    () => readTranslation(pasted.text, { copied, cues, language: into }),
    [pasted, copied, cues, into],
  );
  const lines = copied.map(({ text }) => text).join("\n");
  function change(next: typeof pasted) {
    setProblem(undefined);
    setPasted(next);
  }
  async function copy() {
    setProblem(undefined);
    try {
      await navigator.clipboard.writeText(lines);
      setCopied(true);
    } catch {
      setProblem(
        "Your browser did not let ClipRune copy this. Select it and copy it yourself.",
      );
    }
  }
  async function open(file: File) {
    if (file.size > MAX_FILE_BYTES)
      return setProblem("Choose a subtitle file smaller than 2 MB.");
    try {
      change({ file: file.name, text: await file.text() });
    } catch {
      setProblem("This file cannot be read. Choose it again.");
    }
  }
  return (
    <>
      <p className="hint">
        Copy your captions into any translator, and paste here what it makes of
        them. Whole sentences go there, and are shared out among your captions
        again.
      </p>
      <textarea
        aria-label="What to translate"
        dir="auto"
        rows={4}
        readOnly
        value={lines}
        onFocus={(event) => event.target.select()}
      />
      <button
        className={`button secondary compact ${styles.copy}`}
        onClick={() => void copy()}
      >
        {isCopied ? <Check size={15} /> : <Copy size={15} />}
        {isCopied ? "Copied" : "Copy"}
        {finished + parts.length > 1 &&
          ` part ${finished + 1} of ${finished + parts.length}`}
      </button>
      <label className="field-label" htmlFor={field}>
        Paste it in {into}
      </label>
      {pasted.file ? (
        <div className={styles.file}>
          <FileText size={16} aria-hidden="true" />
          <span>{pasted.file}</span>
          <button
            className="icon-button"
            aria-label={`Do not use ${pasted.file}`}
            onClick={() => change({ text: "" })}
          >
            <X size={16} />
          </button>
        </div>
      ) : (
        <textarea
          id={field}
          dir="auto"
          rows={4}
          value={pasted.text}
          onChange={(event) => change({ text: event.target.value })}
        />
      )}
      <p className={isWrong ? "error-text" : "hint"} role="status">
        {message}
      </p>
      <div className={styles.others}>
        <button className="text-link" onClick={() => input.current?.click()}>
          Use a subtitle file instead
        </button>
        <button className="text-link" onClick={onWrite}>
          Write it yourself
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept=".srt,.vtt,.txt"
        className="sr-only"
        tabIndex={-1}
        aria-label={`Subtitle file in ${into}`}
        onChange={(event) => {
          const [file] = [...(event.target.files ?? [])];
          event.target.value = "";
          if (file) void open(file);
        }}
      />
      <Footer
        note={
          problem && (
            <p className="error-text" role="alert">
              {problem}
            </p>
          )
        }
      >
        <button
          className="button primary"
          disabled={!found}
          onClick={() => {
            if (!found) return;
            // Subtitles are for all parts, and whatever is left begins anew.
            setFinished(areSubtitles(pasted.text) ? 0 : finished + 1);
            change({ text: "" });
            setCopied(false);
            task.finish(found.texts, found.captions);
          }}
        >
          <Check size={16} aria-hidden="true" /> Use this translation
        </button>
      </Footer>
    </>
  );
}
