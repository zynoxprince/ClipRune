"use client";
import { useEffect, useMemo, useState } from "react";
import { Eye } from "lucide-react";
import { asWritten, secondLanguage } from "@/lib/caption-languages";
import { hasTranslator, isRespelling } from "@/lib/device-translator";
import { tellOutside } from "@/lib/done-notice";
import { languageOf, type LanguageName } from "@/lib/languages";
import { leftOf, saidIn } from "@/lib/translate-captions";
import {
  alongWith,
  amountOf,
  clipLines,
  isClipLine,
} from "@/lib/translate-clips";
import { saidByRun } from "@/lib/translation";
import {
  keepTranslationChoices,
  readTranslationChoices,
  usualTarget,
  type TranslationChoices,
  type TranslatorKind,
} from "@/lib/translation-choices";
import { allLines } from "@/lib/translation-edits";
import type { RunKeeper } from "@/lib/translation-run";
import type { Cue, Project, TranslationRun } from "@/lib/types";
import { Choice } from "./controls";
import { Dialog } from "./dialog";
import { SavedTranslations } from "./saved-translations";
import { TranslateByHand } from "./translate-by-hand";
import { TranslateHere } from "./translate-here";
import { TranslateWithAi } from "./translate-with-ai";
import {
  captionCount,
  Footer,
  LanguageField,
  type TranslationTask,
} from "./translation-parts";
import styles from "./translation-dialog.module.css";
import { useWakeLock } from "./use-wake-lock";

/** What a project says in one more language, and how it is seen from now on. */
export type Translated = {
  language: LanguageName;
  /** By the ids of captions, and of the lines that are written on clips. */
  texts: ReadonlyMap<string, string>;
  /** Along with what was said. */
  both: boolean;
};

type Done = ReadonlyMap<string, string | undefined>;

export function TranslationDialog({
  project,
  language,
  runId,
  apiKey,
  model,
  keeper,
  onApply,
  onRestore,
  onDelete,
  onWrite,
  onSettings,
  onClose,
}: {
  project: Project;
  /** The one that somebody asked for, if there is any. */
  language?: LanguageName;
  /** A saved translation that somebody has opened by its link. */
  runId?: string;
  apiKey: string;
  model: string;
  keeper: RunKeeper;
  /** Says what went wrong, if anything did. */
  onApply: (translated: Translated) => string | undefined;
  onRestore: (run: TranslationRun) => string | undefined;
  onDelete: (id: string) => Promise<void>;
  /** Somebody wants to write every caption themselves. */
  onWrite: (language: LanguageName) => void;
  /** Comes back to this language afterwards. */
  onSettings: (language: LanguageName) => void;
  onClose: () => void;
}) {
  const { cues, clips } = project;
  const written = useMemo(() => clipLines(clips), [clips]);
  const spoken = useMemo(
    () => languageOf(cues) ?? languageOf(written),
    [cues, written],
  );
  const [from, setFrom] = useState(spoken ?? "English");
  const [{ by, into, both }, setChoices] = useState(() => {
    const kept = readTranslationChoices();
    const linked = project.translations?.find(({ id }) => id === runId);
    // What is seen already says more than what somebody chose for another one.
    const isShown = secondLanguage(project)
      ? true
      : asWritten(project).language
        ? false
        : kept.both;
    const into = language ?? linked?.language ?? usualTarget(spoken, kept);
    const usual: TranslatorKind =
      hasTranslator() || (spoken && isRespelling(spoken, into))
        ? "device"
        : apiKey
          ? "ai"
          : "hand";
    return {
      ...{ by: linked ? "ai" : (kept.by ?? usual), into },
      both: isShown,
    };
  });
  const [onlyClips, setOnlyClips] = useState(true);
  const [alsoTexts, setAlsoTexts] = useState(true);
  const [isAgain, setAgain] = useState(false);
  /** What somebody has translated here just now, or has tried to. */
  const [done, setDone] = useState<Done>(new Map());
  const [work, setWork] = useState<AbortController>();
  const [problem, setProblem] = useState<string>();
  /** Somebody looks at the saved ones. They have their place in two views. */
  const [isReviewing, setReviewing] = useState(!!runId);
  const isBusy = !!work;
  useWakeLock(isBusy);
  useEffect(() => () => work?.abort(), [work]);

  const said = useMemo(
    () =>
      alongWith(
        alsoTexts ? written : [],
        saidIn({ cues, clips }, { onlyClips }),
      ),
    [cues, clips, written, onlyClips, alsoTexts],
  );
  const isMissing = (cue: Cue) => !cue.translated?.[into];
  const { passages, captions: lines } = useMemo(
    () =>
      leftOf(
        said,
        ({ id, translated }) =>
          (isAgain || !translated?.[into]) && !done.has(id),
      ),
    [said, isAgain, into, done],
  );
  const translated = said.captions.filter((cue) => !isMissing(cue));
  const { all, inClips } = said.count;

  function choose(changes: Partial<TranslationChoices>) {
    setChoices((before) => ({ ...before, ...changes }));
    keepTranslationChoices({ ...readTranslationChoices(), ...changes });
    setProblem(undefined);
    if (!changes.into) return;
    // Nobody needs another way for what every device can do at once.
    if (isRespelling(from, changes.into))
      setChoices((before) => ({ ...before, by: "device" }));
    setAgain(false);
    setDone(new Map());
  }
  function apply(texts: Translated["texts"]) {
    const failure = onApply({ language: into, texts, both });
    setProblem(failure);
    return !failure;
  }
  const task: TranslationTask = {
    ...{ into, passages, lines, isAgain, isBusy },
    begin() {
      const next = new AbortController();
      setWork(next);
      setProblem(undefined);
      return next.signal;
    },
    stop: () => work?.abort(),
    end: () => setWork(undefined),
    finish(texts, tried = []) {
      const next = new Map(done);
      for (const { id } of tried) if (!next.has(id)) next.set(id, undefined);
      for (const [id, text] of texts) next.set(id, text);
      // A post needs all of its lines, and some may have been there before.
      const wanted = allLines(project).flatMap((line) => {
        const text = isClipLine(line) ? next.get(line.id) : texts.get(line.id);
        return text && (isAgain || isMissing(line))
          ? [[line.id, text] as const]
          : [];
      });
      if (!apply(new Map(wanted))) return;
      setDone(next);
      if (!lines.every(({ id }) => next.has(id))) return;
      tellOutside("Your captions are translated", project.name);
      onClose();
    },
  };
  const saved = {
    ...{ project, isBusy, onDelete },
    first: runId,
    isOpen: isReviewing,
    onOpen: setReviewing,
    language: into,
    onLanguage: (into: LanguageName) => choose({ into }),
    onUse(run: TranslationRun) {
      if (apply(saidByRun(run, allLines(project)))) onClose();
    },
    onRestore: (run: TranslationRun) => setProblem(onRestore(run)),
  };
  return (
    <Dialog
      title="Translate captions"
      wide
      onClose={() => {
        // Closing it only stops what goes on, so that nothing is lost.
        if (work && !work.signal.aborted) work.abort();
        else onClose();
      }}
    >
      <p className="muted">
        What was said stays as it is. Your{" "}
        {written.length ? "clips" : "captions"} get one more language, and you
        choose what people see.
      </p>
      <div className={styles.choices}>
        <div>
          <LanguageField
            label="Translate into"
            value={into}
            disabled={isBusy}
            onChange={(into) => choose({ into })}
          />
        </div>
        <div>
          <span className="field-label">People see</span>
          <Choice
            label="People see"
            value={both ? "both" : "one"}
            disabled={isBusy}
            options={[
              { value: "one", label: "Only this language" },
              { value: "both", label: "Both languages" },
            ]}
            onChange={(value) => choose({ both: value === "both" })}
          />
        </div>
      </div>
      <div className={styles.checks}>
        {inClips > 0 && inClips < all && (
          <label className="check-row">
            <input
              type="checkbox"
              checked={onlyClips}
              disabled={isBusy}
              onChange={(event) => setOnlyClips(event.target.checked)}
            />
            <span>
              Only what your clips say
              <small>
                {inClips.toLocaleString("en-US")} of {captionCount(all)}. The
                others can follow at any time.
              </small>
            </span>
          </label>
        )}
        {written.length > 0 && cues.length > 0 && (
          <label className="check-row">
            <input
              type="checkbox"
              checked={alsoTexts}
              disabled={isBusy}
              onChange={(event) => setAlsoTexts(event.target.checked)}
            />
            <span>
              Titles, texts and posts, too
              <small>
                {amountOf(written)} on your clips, so that people see one
                language throughout.
              </small>
            </span>
          </label>
        )}
        {translated.length > 0 && (
          <label className="check-row">
            <input
              type="checkbox"
              checked={isAgain}
              disabled={isBusy}
              onChange={(event) => {
                setAgain(event.target.checked);
                setDone(new Map());
              }}
            />
            <span>
              Translate everything again
              <small>
                {translated.length < said.captions.length
                  ? `${amountOf(translated)} have ${into} already, and keep it otherwise.`
                  : `All of them have ${into} already.`}
              </small>
            </span>
          </label>
        )}
      </div>
      {problem && (
        <p className="error-text" role="alert">
          {problem}
        </p>
      )}
      {lines.length ? (
        <div className={styles.ways}>
          <span className="field-label">Who translates</span>
          <Choice
            label="Who translates"
            value={by}
            disabled={isBusy}
            options={[
              { value: "device", label: "This device" },
              { value: "ai", label: "AI" },
              { value: "hand", label: "Copy and paste" },
            ]}
            onChange={(by) => choose({ by })}
          />
          {by === "device" ? (
            <TranslateHere task={task} from={from} onFrom={setFrom} />
          ) : by === "ai" ? (
            <TranslateWithAi
              {...{ task, project, saved, apiKey, model, keeper }}
              all={[...written, ...cues]}
              onSettings={() => onSettings(into)}
            />
          ) : (
            <TranslateByHand
              task={task}
              cues={cues}
              onWrite={() => onWrite(into)}
            />
          )}
        </div>
      ) : (
        <>
          {!!project.translations?.length && (
            <div className={styles.ways}>
              <SavedTranslations {...saved} runs={project.translations} />
            </div>
          )}
          <Footer>
            <button
              className="button primary"
              onClick={() => {
                if (apply(new Map())) onClose();
              }}
            >
              <Eye size={16} aria-hidden="true" />{" "}
              {both ? "Show both languages" : `Show ${into}`}
            </button>
          </Footer>
        </>
      )}
    </Dialog>
  );
}
