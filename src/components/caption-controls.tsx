"use client";
import { BookmarkPlus, Check, Sparkles, Wand2 } from "lucide-react";
import { captionFontFace } from "@/lib/caption-fonts";
import type { LanguageName } from "@/lib/languages";
import type { CaptionStyle, Project, VisualSettings } from "@/lib/types";
import { CaptionDetails } from "./caption-details";
import { CaptionLanguages } from "./caption-languages";
import { CaptionSample } from "./caption-sample";
import { CaptionSpeakers } from "./caption-speakers";
import { ColorRow } from "./controls";
import { Section } from "./section";
import styles from "./inspector.module.css";
const STYLES: { id: CaptionStyle; name: string; sample: string }[] = [
  { id: "pop", name: "Spotlight", sample: "MAKE IT HAPPEN" },
  { id: "clean", name: "Clean", sample: "Keep it simple." },
  { id: "boxed", name: "Block", sample: "Tell your story" },
  { id: "serif", name: "Editorial", sample: "A new perspective." },
  { id: "karaoke", name: "Word highlight", sample: "One word at a time" },
  { id: "highlight", name: "Word box", sample: "Follow along" },
  { id: "impact", name: "Impact", sample: "STOP SCROLLING" },
  { id: "wordpop", name: "Word pop", sample: "POP" },
  { id: "glow", name: "Neon glow", sample: "After dark" },
  { id: "typewriter", name: "Typewriter", sample: "Word by word" },
  { id: "none", name: "No captions", sample: "Just the moment" },
];
const ACCENTS = ["#d4f77d", "#ffffff", "#ffd166", "#f9a8d4", "#93c5fd"].map(
  (value) => ({ value, name: `Use ${value} accent` }),
);
export type EmphasisControls = {
  /** Captions in scope (selected clip, else all) that have keywords or emoji. */
  keywordCount: number;
  emojiCount: number;
  busy: boolean;
  canUseAi: boolean;
  onQuick: () => void;
  onAi: () => void;
};
export function CaptionControls({
  project,
  update,
  onSaveStyle,
  onSpeakers,
  onTranslate,
  emphasis,
}: {
  project: Project;
  update: (changes: Partial<VisualSettings>) => void;
  onSaveStyle: () => void;
  /** Goes to the names and colors of those who talk. */
  onSpeakers: () => void;
  /** Adds a language, or what is missing of it. */
  onTranslate: (language?: LanguageName) => void;
  emphasis?: EmphasisControls;
}) {
  /** These styles already mark the spoken word, so key words would compete. */
  const marksWord =
    project.captionStyle === "karaoke" || project.captionStyle === "highlight";
  const followsWords = marksWord || project.captionStyle === "typewriter";
  const { captionFont = "auto", captionKeywords, captionEmoji } = project;
  const marks = [
    captionKeywords && !marksWord && "Key words",
    captionEmoji && "Emoji",
  ].filter((mark) => !!mark);
  return (
    <>
      <div className="style-grid">
        {STYLES.map((style) => (
          <button
            key={style.id}
            aria-pressed={project.captionStyle === style.id}
            className={`style-option ${project.captionStyle === style.id ? "selected" : ""}`}
            onClick={() => update({ captionStyle: style.id })}
          >
            <span>
              {style.id === "none" ? (
                style.sample
              ) : (
                <CaptionSample
                  project={project}
                  style={style.id}
                  text={style.sample}
                />
              )}
            </span>
            <small>
              {style.name}
              {project.captionStyle === style.id && <Check size={12} />}
            </small>
          </button>
        ))}
      </div>
      <Section id="captions.look" title="Color, size and place">
        <label className="field-label" htmlFor="caption-color">
          Accent color
        </label>
        <ColorRow
          id="caption-color"
          colors={ACCENTS}
          value={project.accent}
          onChange={(accent) => update({ accent })}
        />
        <div className="range-heading">
          <label htmlFor="caption-size">Text size</label>
          <span>{project.fontSize}%</span>
        </div>
        <input
          id="caption-size"
          type="range"
          min={3}
          max={12}
          step={0.1}
          value={project.fontSize}
          onChange={(e) => update({ fontSize: Number(e.target.value) })}
        />
        <div className="range-heading">
          <label htmlFor="caption-position">Vertical position</label>
          <span>{project.captionPosition}%</span>
        </div>
        <input
          id="caption-position"
          type="range"
          min={10}
          max={90}
          value={project.captionPosition}
          onChange={(e) => update({ captionPosition: Number(e.target.value) })}
        />
        <p className="hint">You can also drag captions on the picture.</p>
        {followsWords && (
          <p className="hint">
            Words light up as they are said. In captions that you edit or
            import, these moments are estimated.
          </p>
        )}
      </Section>
      <Section
        id="captions.letters"
        title="Font, animation and more"
        state={
          captionFont === "auto"
            ? undefined
            : captionFontFace(captionFont)?.name
        }
        changed
      >
        <CaptionDetails project={project} update={update} />
      </Section>
      {emphasis && project.captionStyle !== "none" && (
        <Section
          id="captions.emphasis"
          title="Key words and emoji"
          state={marks.join(", ") || "Off"}
          changed={marks.length > 0}
        >
          <div className="emphasis">
            <label className="check-row">
              <input
                type="checkbox"
                checked={!!project.captionKeywords}
                disabled={marksWord}
                onChange={(e) => {
                  update({ captionKeywords: e.target.checked });
                  if (e.target.checked && !emphasis.keywordCount)
                    emphasis.onQuick();
                }}
              />
              <span>
                Highlight key words
                <small>
                  {marksWord
                    ? "This style already follows the speaker"
                    : emphasis.keywordCount
                      ? `${emphasis.keywordCount} captions have highlights`
                      : "Picks the words that carry each line"}
                </small>
              </span>
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={!!project.captionEmoji}
                onChange={(e) => {
                  update({ captionEmoji: e.target.checked });
                  if (e.target.checked && !emphasis.emojiCount)
                    emphasis.onQuick();
                }}
              />
              <span>
                Add emoji
                <small>
                  {emphasis.emojiCount
                    ? `${emphasis.emojiCount} captions have an emoji`
                    : "One matching emoji now and then"}
                </small>
              </span>
            </label>
            <div className="button-row">
              <button
                className="button secondary compact"
                disabled={emphasis.busy}
                onClick={emphasis.onQuick}
              >
                <Wand2 size={14} /> Quick pick
              </button>
              <button
                className="button secondary compact"
                disabled={emphasis.busy || !emphasis.canUseAi}
                title={
                  emphasis.canUseAi
                    ? "Use your AI model for smarter picks"
                    : "Add your OpenRouter key in AI settings"
                }
                onClick={emphasis.onAi}
              >
                <Sparkles size={14} />{" "}
                {emphasis.busy ? "Picking…" : "Pick with AI"}
              </button>
            </div>
            <p className="hint">
              Quick pick runs on your device. AI picks send these captions to
              OpenRouter. You can edit any caption afterward.
            </p>
          </div>
        </Section>
      )}
      {!!project.cues.length && project.captionStyle !== "none" && (
        <>
          <CaptionLanguages
            project={project}
            update={update}
            onTranslate={onTranslate}
          />
          <CaptionSpeakers
            project={project}
            update={update}
            onSpeakers={onSpeakers}
          />
        </>
      )}
      <div className={styles.last}>
        <button className="text-link" onClick={onSaveStyle}>
          <BookmarkPlus size={14} aria-hidden="true" /> Save this style for
          other videos
        </button>
      </div>
    </>
  );
}
