"use client";
import type {
  CaptionAnimation,
  CaptionCase,
  Project,
  VisualSettings,
} from "@/lib/types";
import { Choice, FontChoice, Slider } from "./controls";
import styles from "./inspector.module.css";

/** Typeface, casing, motion and outline: useful, but not needed every time. */
export function CaptionDetails({
  project,
  update,
}: {
  project: Project;
  update: (changes: Partial<VisualSettings>) => void;
}) {
  const style = project.captionStyle;
  const limit = project.captionWordLimit ?? 0;
  return (
    <details className={styles.details}>
      <summary>Font, animation and more</summary>
      <FontChoice
        value={project.captionFont ?? "auto"}
        other={{ value: "auto", label: "Style default" }}
        onChange={(captionFont) => update({ captionFont })}
      />
      <span className="field-label">Letter case</span>
      <Choice<CaptionCase>
        label="Letter case"
        value={project.captionCase ?? "auto"}
        options={[
          { value: "auto", label: "Auto" },
          { value: "typed", label: "Typed" },
          { value: "upper", label: "ABC" },
          { value: "lower", label: "abc" },
        ]}
        onChange={(captionCase) => update({ captionCase })}
      />
      <span className="field-label">Entrance</span>
      <Choice<CaptionAnimation>
        label="Caption entrance"
        value={project.captionAnimation ?? "none"}
        options={[
          { value: "none", label: "None" },
          { value: "pop", label: "Pop" },
          { value: "fade", label: "Fade" },
          { value: "rise", label: "Rise" },
        ]}
        onChange={(captionAnimation) => update({ captionAnimation })}
      />
      {style !== "wordpop" && (
        <Slider
          label="Words on screen"
          value={limit}
          min={0}
          max={8}
          text={
            limit
              ? `Up to ${limit} ${limit === 1 ? "word" : "words"}`
              : "Whole caption"
          }
          onChange={(captionWordLimit) => update({ captionWordLimit })}
        />
      )}
      {style !== "glow" && (
        <Slider
          label="Outline"
          value={project.captionOutline ?? 100}
          min={0}
          max={200}
          step={10}
          onChange={(captionOutline) => update({ captionOutline })}
        />
      )}
      {style !== "pop" && (
        <div className="background-color">
          <label htmlFor="caption-text-color">Text color</label>
          <input
            id="caption-text-color"
            type="color"
            value={project.captionColor ?? "#ffffff"}
            onChange={(event) => update({ captionColor: event.target.value })}
          />
        </div>
      )}
    </details>
  );
}
