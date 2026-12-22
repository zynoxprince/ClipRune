"use client";
import { Check, Sparkles, Wand2 } from "lucide-react";
import type {
  BrandPreset,
  CaptionStyle,
  Project,
  VisualSettings,
} from "@/lib/types";
import { BrandPresets } from "./brand-presets";
import { CaptionDetails } from "./caption-details";
import { CaptionSample } from "./caption-sample";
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
  onPreset,
  notify,
  emphasis,
}: {
  project: Project;
  update: (changes: Partial<VisualSettings>) => void;
  onPreset: (preset: BrandPreset) => void;
  notify: (message: string) => void;
  emphasis?: EmphasisControls;
}) {
  /** These styles already mark the spoken word, so key words would compete. */
  const marksWord =
    project.captionStyle === "karaoke" || project.captionStyle === "highlight";
  const followsWords = marksWord || project.captionStyle === "typewriter";
  return (
    <>
      <div className="control-heading">
        <h3>Make every word count.</h3>
        <p>A style for every kind of story.</p>
      </div>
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
      <label className="field-label" htmlFor="caption-color">
        Accent color
      </label>
      <div className="color-row">
        {["#d4f77d", "#ffffff", "#ffd166", "#f9a8d4", "#93c5fd"].map(
          (color) => (
            <button
              key={color}
              className={
                project.accent === color
                  ? "color-swatch selected"
                  : "color-swatch"
              }
              style={{ background: color }}
              aria-label={`Use ${color} accent`}
              aria-pressed={project.accent === color}
              onClick={() => update({ accent: color })}
            >
              {project.accent === color && <Check size={14} />}
            </button>
          ),
        )}
        <input
          id="caption-color"
          type="color"
          value={project.accent}
          onChange={(e) => update({ accent: e.target.value })}
        />
      </div>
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
          Words follow the exact timing from cloud transcription, and estimated
          timing for captions you have edited or imported.
        </p>
      )}
      <CaptionDetails project={project} update={update} />
      {emphasis && project.captionStyle !== "none" && (
        <div className="emphasis">
          <h4>Make captions pop</h4>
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
      )}
      <BrandPresets project={project} onApply={onPreset} onNotify={notify} />
    </>
  );
}
