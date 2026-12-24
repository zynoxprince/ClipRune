"use client";
import { useId, useMemo } from "react";
import { hasWords, nameOfLanguage } from "@/lib/caption-languages";
import { languagesIn } from "@/lib/clip-languages";
import { languageCode } from "@/lib/languages";
import type { CaptionLanguage, Project } from "@/lib/types";
import styles from "./words-language.module.css";

/** Everything that somebody can read in a project, besides what was said. */
export const useLanguages = ({
  cues,
  clips,
}: Pick<Project, "cues" | "clips">) =>
  useMemo(() => languagesIn({ cues, clips }), [cues, clips]);

/** Lets people choose what they write in, once there are several languages. */
export function WordsLanguage({
  label,
  project,
  value,
  onChange,
}: {
  label: string;
  project: Pick<Project, "cues" | "clips">;
  value: CaptionLanguage;
  onChange: (language: CaptionLanguage) => void;
}) {
  const id = useId();
  const all = new Set<CaptionLanguage>(["original", ...useLanguages(project)]);
  // One that is chosen has to be there, even if nothing is written in it.
  all.add(value);
  if (all.size < 2) return null;
  return (
    <div className={styles.language}>
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value as CaptionLanguage)}
      >
        {[...all].map((language) => (
          <option key={language} value={language}>
            {language === "original"
              ? "As it was written"
              : nameOfLanguage(language)}
          </option>
        ))}
      </select>
    </div>
  );
}

/** What a field says first of all, for whoever writes it in another language. */
export const FirstWords = ({ children = "" }: { children?: string }) =>
  hasWords({ text: children }) ? (
    <p className={styles.first} dir="auto">
      {children}
    </p>
  ) : null;

/** What a field needs to know about the language that is written in it. */
export const wordsIn = (
  language: CaptionLanguage | undefined,
  /** What it says first of all. */
  first = "",
  /** What is there as long as nobody has written anything. */
  empty?: string,
) =>
  language && language !== "original"
    ? {
        lang: languageCode(language),
        placeholder: hasWords({ text: first })
          ? `Not in ${language} yet`
          : first.trim() || empty,
      }
    : { placeholder: empty };
