"use client";
import { Languages, Trash2 } from "lucide-react";
import { languagesOf, untranslated } from "@/lib/caption-languages";
import type { LanguageName } from "@/lib/languages";
import type { CaptionLanguage, Cue } from "@/lib/types";
import { nameOfLanguage } from "./caption-languages";
import { captionCount } from "./translation-parts";
import styles from "./transcript-panel.module.css";

export const TRANSCRIPT_LANGUAGE_ID = "transcript-language";

/** Chooses the language in which captions are read and written here. */
export function TranscriptLanguage({
  cues,
  language,
  onChange,
  onTranslate,
  onRemove,
}: {
  cues: Cue[];
  language: CaptionLanguage;
  onChange: (language: CaptionLanguage) => void;
  onTranslate: (language: LanguageName) => void;
  onRemove: (language: LanguageName) => void;
}) {
  // Whoever writes a translation begins with one that no caption has.
  const all = new Set<CaptionLanguage>([
    "original",
    ...languagesOf(cues),
    language,
  ]);
  const count =
    language === "original" ? 0 : untranslated(cues, language).length;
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
          title={`Remove ${language} from all captions`}
          onClick={() => onRemove(language)}
        >
          <Trash2 size={14} />
        </button>
      )}
      {language !== "original" && count > 0 && (
        <p>
          {captionCount(count)} {count === 1 ? "has" : "have"} no {language}{" "}
          yet.{" "}
          <button className="text-link" onClick={() => onTranslate(language)}>
            Translate {count === 1 ? "it" : "them"}
          </button>
        </p>
      )}
    </div>
  );
}
