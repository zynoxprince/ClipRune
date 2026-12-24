"use client";
import { useId, useState } from "react";
import { Download, Link, Trash2 } from "lucide-react";
import type { LanguageName } from "@/lib/languages";
import { saidByRun, withOriginals } from "@/lib/translation";
import { downloadTranslation } from "@/lib/translation-file";
import type { Project, TranslationRun } from "@/lib/types";
import { captionCount } from "./translation-parts";
import styles from "./translation-dialog.module.css";

export type SavedTranslationsProps = {
  project: Project;
  runs: readonly TranslationRun[];
  /** One that somebody has opened by its link. */
  first?: string;
  isOpen: boolean;
  onOpen: (isOpen: boolean) => void;
  /** The one that is chosen above. */
  language: LanguageName;
  isBusy: boolean;
  onLanguage: (language: LanguageName) => void;
  /** Captions say this, whatever they have said in that language before. */
  onUse: (run: TranslationRun) => void;
  /** Captions get back what they said before a translation replaced it. */
  onRestore: (run: TranslationRun) => void;
  onDelete: (id: string) => Promise<void>;
};
/** Every translation that a model was paid for, to be used once more. */
export function SavedTranslations({
  project,
  runs,
  first,
  isOpen,
  onOpen,
  language,
  isBusy,
  onLanguage,
  onUse,
  onRestore,
  onDelete,
}: SavedTranslationsProps) {
  const field = useId();
  const [chosen, setChosen] = useState(first);
  const [confirming, setConfirming] = useState<string>();
  const [isDeleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const inLanguage = runs.filter((run) => run.language === language);
  const run = inLanguage.find(({ id }) => id === chosen) ?? inLanguage.at(-1);
  function choose(id: string) {
    const next = runs.find((run) => run.id === id);
    if (!next) return;
    setChosen(id);
    setConfirming(undefined);
    setNotice(undefined);
    setProblem(undefined);
    onLanguage(next.language);
  }
  async function copyLink(id: string) {
    const url = new URL(window.location.href);
    url.searchParams.set("project", project.id);
    url.searchParams.delete("run");
    url.searchParams.set("translation", id);
    try {
      await navigator.clipboard.writeText(url.href);
      setNotice("Link copied. It opens in this browser on this device.");
    } catch {
      setNotice("Could not copy the link.");
    }
  }
  async function remove(id: string) {
    setDeleting(true);
    setProblem(undefined);
    try {
      await onDelete(id);
      setConfirming(undefined);
    } catch (error) {
      setProblem(
        error instanceof Error
          ? error.message
          : "Could not delete this translation.",
      );
    } finally {
      setDeleting(false);
    }
  }
  const isLocked = isBusy || isDeleting;
  const texts = run && saidByRun(run, project.cues);
  const isNew =
    !!run &&
    project.cues.some(
      ({ id, translated }) =>
        texts?.has(id) && translated?.[run.language] !== texts.get(id),
    );
  const hasReplaced =
    !!run &&
    withOriginals(project.cues, run).some(
      (cue, at) => cue !== project.cues[at],
    );
  const answers = new Map(run?.translated.map(({ id, text }) => [id, text]));
  return (
    <details
      className={styles.saved}
      open={isOpen}
      onToggle={({ currentTarget }) => onOpen(currentTarget.open)}
    >
      <summary>Saved translations ({runs.length})</summary>
      <p className="hint">
        Every answer of a model is kept, up to the latest ten translations.
      </p>
      <label className="sr-only" htmlFor={field}>
        Saved translation
      </label>
      <select
        id={field}
        disabled={isLocked}
        value={run?.id ?? ""}
        onChange={(event) => choose(event.target.value)}
      >
        {!run && <option value="">Choose one</option>}
        {runs.toReversed().map((item) => (
          <option key={item.id} value={item.id}>
            {item.language} · {new Date(item.createdAt).toLocaleString()} ·{" "}
            {item.translated.length}/{item.source.length}
          </option>
        ))}
      </select>
      {run && (
        <>
          <p className="hint">
            {answers.size} of {captionCount(run.source.length)} translated into{" "}
            {run.language} by {run.model}
            {run.cost !== undefined &&
              `, $${run.cost.toFixed(4)} reported cost`}
          </p>
          <div
            className="translation-review"
            tabIndex={0}
            role="group"
            aria-label="What was said, and its translation"
          >
            {run.source.map(({ id, text }) => (
              <div className="translation-row" key={id}>
                <p dir="auto">{text}</p>
                <p dir="auto" className={answers.has(id) ? "" : "muted"}>
                  {answers.get(id) ?? "Not translated yet"}
                </p>
              </div>
            ))}
          </div>
          <div className={styles.others}>
            <button
              className="button secondary compact"
              disabled={isLocked || !isNew}
              onClick={() => onUse(run)}
            >
              Use this translation
            </button>
            {hasReplaced && (
              <button
                className="button secondary compact"
                disabled={isLocked}
                onClick={() => onRestore(run)}
              >
                Restore original captions
              </button>
            )}
          </div>
          <div className={styles.others}>
            <button
              className="text-link"
              onClick={() => {
                try {
                  downloadTranslation(project, run);
                } catch {
                  setProblem("Could not download this translation. Try again.");
                }
              }}
            >
              <Download size={13} aria-hidden="true" /> Download translation
              JSON
            </button>
            <button className="text-link" onClick={() => void copyLink(run.id)}>
              <Link size={13} aria-hidden="true" /> Copy local translation link
            </button>
            {project.translations?.some(({ id }) => id === run.id) && (
              <button
                className="text-link"
                disabled={isLocked}
                onClick={() => setConfirming(run.id)}
              >
                <Trash2 size={13} aria-hidden="true" /> Delete saved result
              </button>
            )}
          </div>
          {notice && (
            <p className="hint" role="status">
              {notice}
            </p>
          )}
          {confirming === run.id && (
            <div
              className="storage-confirm"
              role="group"
              aria-label="Confirm deleting saved translation"
            >
              <p className="hint">
                Delete this saved translation? What your captions say stays as
                it is. This cannot be undone, and asking again costs again.
              </p>
              <div className="button-row">
                <button
                  className="button danger compact"
                  disabled={isLocked}
                  onClick={() => void remove(run.id)}
                >
                  {isDeleting ? "Deleting…" : "Confirm delete"}
                </button>
                <button
                  className="button secondary compact"
                  disabled={isDeleting}
                  onClick={() => setConfirming(undefined)}
                >
                  Keep result
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {problem && (
        <p className="error-text" role="alert">
          {problem}
        </p>
      )}
    </details>
  );
}
