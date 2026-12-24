"use client";
import { useEffect, useState } from "react";
import { Languages, LoaderCircle } from "lucide-react";
import {
  askTranslator,
  hasTranslator,
  isRespelling,
  respell,
  translateHere,
  TranslatorError,
  type Readiness,
} from "@/lib/device-translator";
import type { LanguageName } from "@/lib/languages";
import { sharedAmong } from "@/lib/translate-captions";
import { amountOf } from "@/lib/translate-clips";
import {
  Footer,
  LanguageField,
  Progress,
  type TranslationTask,
} from "./translation-parts";

/** What the browser says that it can do for two languages. */
function useReadiness(
  from: LanguageName,
  into: LanguageName,
): Readiness | undefined {
  const pair = `${from}>${into}`;
  const [answer, setAnswer] = useState<{
    pair: string;
    readiness: Readiness;
  }>();
  useEffect(() => {
    let isWanted = true;
    void askTranslator(from, into).then((readiness) => {
      if (isWanted) setAnswer({ pair, readiness });
    });
    return () => {
      isWanted = false;
    };
  }, [from, into, pair]);
  return answer?.pair === pair ? answer.readiness : undefined;
}

const describe = (
  readiness: Readiness,
  from: LanguageName,
  into: LanguageName,
) =>
  from === into
    ? `Your captions are in ${into} already. Choose another language.`
    : isRespelling(from, into)
      ? "Free and private: ClipRune writes Hindi with Latin letters by itself, and nothing leaves this device."
      : {
          ready:
            "Free and private: your browser translates by itself, and nothing leaves this device.",
          download: `Free and private: your browser gets ${into} once, and nothing that is said leaves this device.`,
          impossible: `Your browser cannot translate from ${from} into ${into} by itself. Another way can.`,
        }[readiness];

/** Lets the browser translate: that is free, and nothing leaves the device. */
export function TranslateHere({
  task,
  from,
  onFrom,
}: {
  task: TranslationTask;
  /** The language of the captions. */
  from: LanguageName;
  onFrom: (language: LanguageName) => void;
}) {
  const { into, passages, lines, isBusy } = task;
  const readiness = useReadiness(from, into);
  /** How much is done, or how much of a language has come before that. */
  const [now, setNow] = useState({ isLoading: true, share: 0 });
  const [problem, setProblem] = useState<string>();
  const canStart =
    readiness !== undefined && readiness !== "impossible" && from !== into;
  async function write() {
    task.begin();
    setProblem(undefined);
    let texts: Map<string, string> | undefined;
    try {
      texts = await respell(lines);
    } catch {
      setProblem("ClipRune could not load what it needs for this. Try again.");
    }
    task.end();
    if (texts) task.finish(texts, lines);
  }
  async function translate() {
    const signal = task.begin();
    setProblem(undefined);
    setNow({ isLoading: true, share: 0 });
    const letters = passages.reduce((sum, { text }) => sum + text.length, 0);
    const texts: string[] = [];
    let done = 0;
    let failure: string | undefined;
    try {
      await translateHere(
        passages.map(({ text }) => text),
        {
          ...{ from, into, signal },
          onLoading: (share) => setNow({ isLoading: true, share }),
          onText(text, index) {
            texts.push(text);
            done += passages[index].text.length;
            setNow({ isLoading: false, share: done / letters });
          },
        },
      );
    } catch (error) {
      if (!signal.aborted)
        failure =
          error instanceof TranslatorError
            ? error.message
            : "Your browser could not translate this. Choose another way.";
    }
    setProblem(failure);
    task.end();
    // Whatever is done is worth something, also if somebody stops the rest.
    if (texts.length)
      task.finish(
        sharedAmong(passages, texts, into),
        passages.slice(0, texts.length).flatMap(({ captions }) => captions),
      );
  }
  if (!hasTranslator() && !isRespelling(from, into))
    return (
      <p className="hint">
        This browser has no translator of its own. Chrome and Edge have one, on
        a computer. Here, choose one of the other ways.
      </p>
    );
  return (
    <>
      <LanguageField
        label="Your captions are in"
        value={from}
        disabled={isBusy}
        onChange={onFrom}
      />
      <p className="hint" role="status">
        {readiness
          ? describe(readiness, from, into)
          : "Asking your browser what it can do…"}
      </p>
      <Footer
        note={
          problem ? (
            <p className="error-text" role="alert">
              {problem}
            </p>
          ) : (
            isBusy && (
              <Progress
                share={now.share}
                text={
                  now.isLoading
                    ? `Getting ${into} ready… ${Math.round(now.share * 100)}%`
                    : `Translating… ${Math.round(now.share * 100)}%`
                }
              />
            )
          )
        }
      >
        {isBusy ? (
          <button className="button secondary" onClick={task.stop}>
            Stop
          </button>
        ) : (
          <button
            className="button primary"
            disabled={!canStart}
            onClick={() =>
              void (isRespelling(from, into) ? write() : translate())
            }
          >
            {readiness ? (
              <Languages size={16} aria-hidden="true" />
            ) : (
              <LoaderCircle size={16} className="spin" aria-hidden="true" />
            )}
            Translate {amountOf(lines)}
          </button>
        )}
      </Footer>
    </>
  );
}
