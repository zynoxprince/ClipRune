"use client";
import { Languages, Trash2 } from "lucide-react";
import { nameOfLanguage, untranslated } from "@/lib/caption-languages";
import type { LanguageName } from "@/lib/languages";
import type { CaptionLanguage, Cue } from "@/lib/types";
import { NotTranslated } from "./translation-parts";
import styles from "./transcript-panel.module.css";

export const TRANSCRIPT_LANGUAGE_ID = "transcript-language";

/** Chooses the language in which captions are read and written here. */
export function TranscriptLanguage({
  cues,
  languages,
  language,
  onChange,
  onTranslate,
  onRemove,
}: {
  cues: Cue[];
  /** All that the project has something in, besides what was said. */
  languages: readonly LanguageName[];
  language: CaptionLanguage;
  onChange: (language: CaptionLanguage) => void;
  onTranslate: (language: LanguageName) => void;
  onRemove: (language: LanguageName) => void;
}) {
  // Whoever writes a translation begins with one that nothing is in.
  const all = new Set<CaptionLanguage>(["original", ...languages, language]);
  const missing = language === "original" ? [] : untranslated(cues, language);
  return (
    <div className={styles.language}>
      <Languages size={14} aria-hidden="true" />
      <select
        id={TRANSCRIPT_LANGUAGE_ID}
        aria-label="Language of the transcript"
        value={language}
        onChange={(event) => onChange(event.target.value as CaptionLanguage)}
      >
        {[...all].map((item) => (
          <option key={item} value={item}>
            {nameOfLanguage(item)}
          </option>
        ))}
      </select>
      {language !== "original" && (
        <button
          className="icon-button"
          aria-label={`Remove ${language}`}
          title={`Remove ${language} from all captions and clips`}
          onClick={() => onRemove(language)}
        >
          <Trash2 size={14} />
        </button>
      )}
      {language !== "original" && missing.length > 0 && (
        <p>
          <NotTranslated
            lines={missing}
            language={language}
            onTranslate={onTranslate}
          />
        </p>
      )}
    </div>
  );
}
