"use client";
import { useMemo, useState } from "react";
import { Check, Download, KeyRound, Languages, RotateCw } from "lucide-react";
import { amountOf, outOf } from "@/lib/translate-clips";
import { saidByRun } from "@/lib/translation";
import { downloadTranslation } from "@/lib/translation-file";
import {
  askModel,
  goingOn,
  newRun,
  sourceOf,
  usefulRun,
  type RunKeeper,
} from "@/lib/translation-run";
import type { Cue, Project, TranslationRun } from "@/lib/types";
import {
  SavedTranslations,
  type SavedTranslationsProps,
} from "./saved-translations";
import { Footer, Progress, type TranslationTask } from "./translation-parts";

/** Lets a model translate, which costs something. No answer of it is lost. */
export function TranslateWithAi({
  task,
  project,
  all,
  saved,
  apiKey,
  model,
  keeper,
  onSettings,
}: {
  task: TranslationTask;
  project: Project;
  /** Everything that can say something in another language. */
  all: readonly Cue[];
  /** What can be done with translations that are there already. */
  saved: Omit<SavedTranslationsProps, "runs">;
  apiKey: string;
  model: string;
  keeper: RunKeeper;
  onSettings: () => void;
}) {
  const { into, passages, lines, isAgain, isBusy } = task;
  /** The translation that was begun here. It may not even be saved. */
  const [latest, setLatest] = useState<TranslationRun>();
  const [isUnsaved, setUnsaved] = useState(false);
  const source = useMemo(() => {
    const open = new Set(lines);
    return sourceOf(passages, (line) => open.has(line));
  }, [passages, lines]);
  const kept = project.translations ?? [];
  const runs =
    !latest || kept.some(({ id }) => id === latest.id)
      ? kept.map((run) => (run.id === latest?.id ? latest : run))
      : [...kept, latest];
  const useful = usefulRun(
    // Whoever wants something new does not get what is there already.
    isAgain ? runs.filter((run) => run === latest) : runs,
    into,
    lines,
  );
  const hasMore = !!useful?.open.length;
  const needsKey = !apiKey && (!useful || hasMore);

  async function ask(run: TranslationRun) {
    const signal = task.begin();
    setUnsaved(false);
    let done: TranslationRun | undefined;
    try {
      done = await askModel(run, {
        ...{ key: apiKey, signal, keeper },
        onProgress: setLatest,
      });
    } catch {
      setUnsaved(true);
    }
    task.end();
    if (done?.status === "complete")
      task.finish(saidByRun(done, all), done.source);
  }
  const begin = () => void ask(newRun({ model, language: into, source }));

  const problem = isUnsaved
    ? "This translation could not be saved on your device. Download it, so that what is done is not lost."
    : useful?.run.error;
  const hint = !useful
    ? !source.length
      ? "These captions are too long for one request. Split them first."
      : source.length < lines.length &&
        `A request takes up to ${amountOf(source)}. The rest can follow.`
    : hasMore
      ? `${outOf(useful.texts.size, lines)} are done and kept. Only the others are asked for.`
      : `You have a translation of ${useful.texts.size === lines.length ? "them" : amountOf(lines.filter(({ id }) => useful.texts.has(id)))} already. Using it costs nothing.`;
  return (
    <>
      <p className="hint">
        Your captions go to OpenRouter with your own key, which costs a little.{" "}
        {model} translates them.{" "}
        <button className="text-link" disabled={isBusy} onClick={onSettings}>
          {apiKey ? "Use another model" : "Settings"}
        </button>
      </p>
      {!!runs.length && (
        <SavedTranslations
          {...saved}
          runs={runs}
          onDelete={async (id) => {
            await saved.onDelete(id);
            if (id === latest?.id) setLatest(undefined);
          }}
        />
      )}
      <Footer
        note={
          isBusy && latest ? (
            <Progress
              share={latest.translated.length / latest.source.length}
              text={[
                outOf(latest.translated.length, latest.source),
                ...(latest.cost ? [`$${latest.cost.toFixed(4)}`] : []),
              ].join(" · ")}
            />
          ) : (
            <>
              {problem && (
                <p className="error-text" role="alert">
                  {problem}
                </p>
              )}
              {hint && <p className="muted">{hint}</p>}
            </>
          )
        }
      >
        {isBusy ? (
          <button className="button secondary" onClick={task.stop}>
            Stop translation
          </button>
        ) : (
          <>
            {isUnsaved && latest && (
              <button
                className="button secondary"
                onClick={() => downloadTranslation(project, latest)}
              >
                <Download size={16} aria-hidden="true" /> Download it
              </button>
            )}
            {useful &&
              (hasMore ? (
                !!useful.texts.size && (
                  <button
                    className="button secondary"
                    onClick={() => task.finish(useful.texts)}
                  >
                    Use the {useful.texts.size} that are done
                  </button>
                )
              ) : (
                <button
                  className="button secondary"
                  onClick={apiKey ? begin : onSettings}
                >
                  Translate again
                </button>
              ))}
            {needsKey ? (
              <button className="button primary" onClick={onSettings}>
                <KeyRound size={16} aria-hidden="true" /> Add your OpenRouter
                key
              </button>
            ) : !useful ? (
              <button
                className="button primary"
                disabled={!source.length}
                onClick={begin}
              >
                <Languages size={16} aria-hidden="true" /> Translate{" "}
                {amountOf(source)}
              </button>
            ) : hasMore ? (
              <button
                className="button primary"
                onClick={() => void ask(goingOn(useful))}
              >
                <RotateCw size={16} aria-hidden="true" /> Resume translation
              </button>
            ) : (
              <button
                className="button primary"
                onClick={() => task.finish(useful.texts)}
              >
                <Check size={16} aria-hidden="true" /> Use the saved translation
              </button>
            )}
          </>
        )}
      </Footer>
    </>
  );
}
