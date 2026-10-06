"use client";
import { Check } from "lucide-react";
import type { Project, VisualSettings, CaptionStyle } from "@/lib/types";
import { BrandPresets } from "./brand-presets";
const STYLES: { id: CaptionStyle; name: string; sample: string }[] = [
  { id: "pop", name: "Spotlight", sample: "MAKE IT HAPPEN" },
  { id: "clean", name: "Clean", sample: "Keep it simple." },
  { id: "boxed", name: "Block", sample: "Tell your story" },
  { id: "serif", name: "Editorial", sample: "A new perspective." },
  { id: "karaoke", name: "Word highlight", sample: "One word at a time" },
  { id: "none", name: "No captions", sample: "Just the moment" },
];
export function CaptionControls({
  project,
  update,
  notify,
}: {
  project: Project;
  update: (changes: Partial<VisualSettings>) => void;
  notify: (message: string) => void;
}) {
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
            className={`style-option style-${style.id} ${project.captionStyle === style.id ? "selected" : ""}`}
            onClick={() => update({ captionStyle: style.id })}
          >
            <span>{style.sample}</span>
            <small>
              {style.name}
              {project.captionStyle === style.id && <Check size={12} />}
            </small>
          </button>
        ))}
      </div>
      <BrandPresets project={project} onApply={update} onNotify={notify} />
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
        step={0.5}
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
      {project.captionStyle === "karaoke" && (
        <p className="hint">
          Word highlighting uses estimated timing within each caption segment.
        </p>
      )}
    </>
  );
}
