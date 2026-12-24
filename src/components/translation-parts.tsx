"use client";
import { useId, type ReactNode } from "react";
import { LANGUAGES, languageLabel, type LanguageName } from "@/lib/languages";
import type { Passage } from "@/lib/translate-captions";
import type { Cue } from "@/lib/types";
import { useWorkTitle } from "./use-work-title";

/** What there is to do, for whoever translates. */
export type TranslationTask = {
  into: LanguageName;
  /** Whole sentences with captions that nobody has translated yet. */
  passages: readonly Passage[];
  /** These captions. */
  captions: readonly Cue[];
  /** Even those that have one already get another one. */
  isAgain: boolean;
  isBusy: boolean;
  /** Nothing else can be chosen from here on, until it ends or is stopped. */
  begin: () => AbortSignal;
  stop: () => void;
  end: () => void;
  /** Gives captions what they say, by their ids. */
  finish: (
    texts: ReadonlyMap<string, string>,
    /** Those that somebody has tried to translate, also if that gave nothing. */
    tried?: readonly Cue[],
  ) => void;
};

export const captionCount = (count: number) =>
  `${count.toLocaleString("en-US")} caption${count === 1 ? "" : "s"}`;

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
