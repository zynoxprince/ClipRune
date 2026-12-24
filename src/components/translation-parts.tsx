"use client";
import { useId, type ReactNode } from "react";
import { LANGUAGES, languageLabel, type LanguageName } from "@/lib/languages";
import type { Passage } from "@/lib/translate-captions";
import { amountOf, countOf } from "@/lib/translate-clips";
import type { Cue } from "@/lib/types";
import { useWorkTitle } from "./use-work-title";

/** What there is to do, for whoever translates. */
export type TranslationTask = {
  into: LanguageName;
  /** Whole sentences with something that nobody has translated yet. */
  passages: readonly Passage[];
  /** The captions in them, and what is written on clips. */
  lines: readonly Cue[];
  /** Even those that have a translation already get another one. */
  isAgain: boolean;
  isBusy: boolean;
  /** Nothing else can be chosen from here on, until it ends or is stopped. */
  begin: () => AbortSignal;
  stop: () => void;
  end: () => void;
  /** Gives captions and clips what they say, by the ids of their lines. */
  finish: (
    texts: ReadonlyMap<string, string>,
    /** Those that somebody has tried to translate, also if that gave nothing. */
    tried?: readonly Cue[],
  ) => void;
};

export const captionCount = (count: number) =>
  `${count.toLocaleString("en-US")} caption${count === 1 ? "" : "s"}`;

/** Says what is missing in a language, and offers to do something about it. */
export function NotTranslated({
  lines,
  language,
  where,
  onTranslate,
}: {
  /** Captions, or what is written on clips. */
  lines: readonly Pick<Cue, "id">[];
  language: LanguageName;
  where?: string;
  onTranslate?: (language: LanguageName) => void;
}) {
  const { captions, texts } = countOf(lines);
  const isOne = captions + texts === 1;
  if (!lines.length) return null;
  return (
    <>
      {[amountOf(lines), where].filter(Boolean).join(" ")}{" "}
      {isOne ? "has" : "have"} no {language} yet.{" "}
      {onTranslate && (
        <button className="text-link" onClick={() => onTranslate(language)}>
          Translate {isOne ? "it" : "them"}
        </button>
      )}
    </>
  );
}

export function LanguageField({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: LanguageName;
  disabled: boolean;
  onChange: (language: LanguageName) => void;
}) {
  const id = useId();
  return (
    <>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as LanguageName)}
      >
        {LANGUAGES.map((language) => (
          <option key={language} value={language}>
            {languageLabel(language)}
          </option>
        ))}
      </select>
    </>
  );
}

export const Footer = ({
  children,
  note,
}: {
  children: ReactNode;
  /** What is said above its buttons. */
  note?: ReactNode;
}) => (
  <div className="dialog-footer">
    {note}
    <div className="dialog-actions">{children}</div>
  </div>
);

/** How far a translation is, also in the title of the tab. */
export function Progress({ share, text }: { share: number; text: string }) {
  const percent = `${Math.round(share * 100)}%`;
  useWorkTitle(`${percent} Translating`);
  return (
    <div className="export-progress" role="status">
      <div className="progress-track">
        <div style={{ width: percent }} />
      </div>
      <div>
        <span>{text}</span>
      </div>
    </div>
  );
}
