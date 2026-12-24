"use client";
import { useEffect, useId, useState, type ReactNode } from "react";
import { SpellCheck } from "lucide-react";
import type { Difference } from "@/lib/correct-captions";
import { hasHindiLetters } from "@/lib/hindi";
import { keepNames, readNames } from "@/lib/known-names";
import { compareWithNames } from "@/lib/name-captions";
import { namesOf, withSpellings } from "@/lib/names";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import {
  compareWithScript,
  type ScriptComparison,
} from "@/lib/script-captions";
import type { Cue, Project } from "@/lib/types";
import { hasUnspacedWords } from "@/lib/word-likeness";
import { Choice } from "./controls";
import { Dialog } from "./dialog";
import { Differences, type Hearing } from "./differences";
import type { Corrected } from "./use-corrections";
import { NAME_LIST_CHARACTERS, useNameList } from "./use-name-list";

/** Nobody wants to wait after every letter. */
const PAUSE = 300;

/** Who knows better than the speech model: a list of names, or a text. */
export type CorrectionSource = "names" | "script";
export type Correction = Corrected & {
  /** How many words that are. */
  count: number;
  /** What was read. It belongs to the project from then on. */
  script?: string;
};

type Captioned = Pick<Project, "cues" | "words">;
/** Compares captions with a text, after somebody has finished typing it. */
function useComparison<C>(
  { cues, words }: Captioned,
  text: string,
  /** Has to stay the same function. */
  compare: (project: Captioned, text: string) => C | Promise<C>,
) {
  const [found, setFound] = useState<{
    text: string;
    cues: Cue[];
    comparison: C;
  }>();
  const isKnown = found?.text === text && found.cues === cues;
  const isFirst = !found;
  useEffect(() => {
    if (isKnown || !text.trim()) return;
    let isWanted = true;
    const timer = setTimeout(
      async () => {
        const comparison = await compare({ cues, words }, text);
        if (isWanted) setFound({ text, cues, comparison });
      },
      isFirst ? 0 : PAUSE,
    );
    return () => {
      isWanted = false;
      clearTimeout(timer);
    };
  }, [text, cues, words, compare, isKnown, isFirst]);
  return text.trim() ? { comparison: found?.comparison, isKnown } : {};
}
/** What somebody has ticked, or not. */
function useDecisions() {
  const [decided, setDecided] = useState<ReadonlyMap<string, boolean>>(
    new Map(),
  );
  return {
    decided,
    isChosen: ({ key, same }: Difference) => decided.get(key) ?? same,
    choose: (items: readonly Difference[], chosen: boolean) =>
      setDecided(
        new Map([
          ...decided,
          ...items.map(({ key }) => [key, chosen] as const),
        ]),
      ),
  };
}
const countOf = (items: readonly Difference[]) =>
  items.reduce((sum, { count }) => sum + count, 0);
const areHindi = (texts: readonly { text: string }[]) =>
  texts.some(({ text }) => hasHindiLetters(text));

type Part = {
  project: Project;
  hearing: Hearing;
  onApply: (correction: Correction) => void;
  /** Writes captions in Hindi with Latin letters. */
  onLatin: () => void;
};
/** Nothing in Hindi letters is ever like something in Latin ones. */
const ToLatin = ({
  children,
  onLatin,
}: Pick<Part, "onLatin"> & { children: ReactNode }) => (
  <p className="hint">
    {children}{" "}
    <button className="text-link" onClick={onLatin}>
      Write your captions in Latin letters, too
    </button>
  </p>
);
export function CorrectDialog({
  first,
  onLeave,
  onClose,
  ...part
}: Part & {
  /** What captions are compared with at first. */
  first: CorrectionSource;
  /** Nothing is a name, which is remembered. */
  onLeave: () => void;
  onClose: () => void;
}) {
  const [source, setSource] = useState(first);
  const [script, setScript] = useState(part.project.script ?? "");
  return (
    <Dialog title="Correct misheard words" wide onClose={onClose}>
      <Choice
        label="Compare with"
        value={source}
        options={[
          { value: "names", label: "Names and terms" },
          { value: "script", label: "What was read" },
        ]}
        onChange={setSource}
      />
      {source === "names" ? (
        <WithNames {...part} onLeave={onLeave} />
      ) : (
        <WithScript {...part} text={script} onChange={setScript} />
      )}
    </Dialog>
  );
}

const Footer = ({ children }: { children: ReactNode }) => (
  <div className="dialog-footer">
    <div className="dialog-actions">{children}</div>
  </div>
);

const compareNames = (project: Captioned, text: string) =>
  compareWithNames(project, { ...readNames(), names: namesOf(text) });
/** Finds the names that somebody uses in all of their videos. */
function WithNames({
  project,
  hearing,
  onApply,
  onLatin,
  onLeave,
}: Part & { onLeave: () => void }) {
  const field = useId();
  const { text, change } = useNameList();
  const { comparison, isKnown } = useComparison(project, text, compareNames);
  const { decided, isChosen, choose } = useDecisions();
  const differences = comparison?.differences ?? [];
  const chosen = differences.filter(isChosen);
  /** Whether there is an answer that nobody has given before. */
  const isAnswered = differences.some(
    (item) => !item.isKnown || isChosen(item) !== item.same,
  );
  const lists = { isChosen, onChoose: choose, hearing };
  const isLatin =
    areHindi(project.cues) &&
    namesOf(text).some((name) => !hasHindiLetters(name));
  const reason =
    isLatin &&
    "Your captions have Hindi letters, so names in Latin ones are not found in them.";
  return (
    <>
      <p className="muted">
        Speech models write your product, your guests and your jargon the way
        they sound. List them here once, and ClipRune writes them right: in this
        video, and in every new one.
      </p>
      <label className="field-label" htmlFor={field}>
        Names and terms
      </label>
      <textarea
        id={field}
        dir="auto"
        rows={5}
        value={text}
        maxLength={NAME_LIST_CHARACTERS}
        placeholder={"ClipRune\nAnna Kowalski\nNext.js"}
        onChange={(event) => change(event.target.value)}
      />
      <p className="hint" role="status">
        {!text.trim()
          ? "One on each line. They stay on this device."
          : !comparison || !isKnown
            ? "Comparing…"
            : !project.cues.length
              ? "They will be written right as soon as there are captions."
              : !differences.length
                ? reason ||
                  "Nothing else in your captions sounds like one of them."
                : "What you tick is remembered for all of your videos."}
      </p>
      {isLatin && (
        <ToLatin onLatin={onLatin}>{!!differences.length && reason}</ToLatin>
      )}
      <Differences
        {...lists}
        title="Misheard names"
        hint="These are your names, only written in another way."
        items={differences.filter(({ same }) => same)}
      />
      <Differences
        {...lists}
        title="Maybe names"
        hint="Other words can sound like names. Tick those that are meant."
        items={differences.filter(({ same, isKnown }) => !same && !isKnown)}
      />
      <Differences
        {...lists}
        title="Something else"
        hint="You have said that these are none of your names."
        items={differences.filter(({ same, isKnown }) => !same && isKnown)}
      />
      <Footer>
        <button
          className="button primary"
          disabled={!comparison || !isKnown || !(chosen.length || isAnswered)}
          onClick={() => {
            if (!comparison) return;
            keepNames((known) =>
              withSpellings(
                known,
                differences
                  // Nobody has to remember what is found anyway.
                  .filter((item) => !(item.same && isChosen(item)))
                  .map((item) => ({
                    said: item.said,
                    name: item.name,
                    isName: isChosen(item),
                  })),
              ),
            );
            if (chosen.length)
              onApply({
                captions: comparison.correct(decided),
                corrected: chosen,
                count: countOf(chosen),
              });
            else onLeave();
          }}
        >
          <SpellCheck size={16} aria-hidden="true" />{" "}
          {chosen.length || !isAnswered
            ? "Correct captions"
            : "None of these are names"}
        </button>
      </Footer>
    </>
  );
}

/** Says in a sentence or two how captions and a text go together. */
function describe(
  { share, signs, differences }: ScriptComparison,
  text: string,
) {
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
/** A script in Hindi can have other letters than captions of the same words. */
async function compareScript(project: Captioned, text: string) {
  const letters =
    hasHindiLetters(text) &&
    !areHindi(project.cues) &&
    (await import("@/lib/latin-captions").catch(() => undefined));
  return compareWithScript(project, letters ? letters.latinScript(text) : text);
}
/** Compares captions with something that was read. */
function WithScript({
  project,
  text,
  onChange,
  hearing,
  onApply,
  onLatin,
}: Part & { text: string; onChange: (text: string) => void }) {
  const field = useId();
  const { comparison, isKnown } = useComparison(project, text, compareScript);
  const { decided, isChosen, choose } = useDecisions();
  const differences = comparison?.differences ?? [];
  const chosen = differences.filter(isChosen);
  const lists = { isChosen, onChoose: choose, hearing };
  const isLatin =
    !!text.trim() && areHindi(project.cues) && !hasHindiLetters(text);
  const reason =
    isLatin &&
    "Your captions have Hindi letters, but this text has Latin ones.";
  return (
    <>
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
        onChange={(event) => onChange(event.target.value)}
      />
      <p className="hint" role="status">
        {!text.trim()
          ? "It stays on this device."
          : comparison && isKnown
            ? (!comparison.share && reason) || describe(comparison, text)
            : "Comparing…"}
      </p>
      {isLatin && (
        <ToLatin onLatin={onLatin}>{!!comparison?.share && reason}</ToLatin>
      )}
      <Differences
        {...lists}
        title="Misheard words"
        hint="They sound the same, so the text knows how to write them."
        items={differences.filter(({ same }) => same)}
      />
      <Differences
        {...lists}
        title="Said in other words"
        hint="These stay like they were said. Tick what should be as in the text."
        items={differences.filter(({ same }) => !same)}
      />
      <Footer>
        <button
          className="button primary"
          disabled={
            !comparison || !isKnown || !(chosen.length || comparison.signs)
          }
          onClick={() =>
            comparison &&
            onApply({
              script: text,
              captions: comparison.correct(decided),
              corrected: chosen,
              count: countOf(chosen),
            })
          }
        >
          <SpellCheck size={16} aria-hidden="true" /> Correct captions
        </button>
      </Footer>
    </>
  );
}
