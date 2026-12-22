"use client";
import type { ReactNode } from "react";
import { HEADLINE_DEFAULTS } from "@/lib/overlay-render";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import type { Clip, HeadlineStyle, Project, VisualSettings } from "@/lib/types";
import { Choice, Slider } from "./controls";
import styles from "./inspector.module.css";

const TITLE_SECONDS = [
  { value: 2, label: "First 2 seconds" },
  { value: 4, label: "First 4 seconds" },
  { value: 7, label: "First 7 seconds" },
  { value: 0, label: "Whole clip" },
];
/** For how long a title is there, in words. */
export function titleStay({ headlineSeconds }: Project): string {
  const seconds = headlineSeconds ?? HEADLINE_DEFAULTS.seconds;
  return (
    TITLE_SECONDS.find(({ value }) => value === seconds)?.label ??
    `First ${seconds} seconds`
  );
}

/** The title that a clip begins with. */
export function TitleControls({
  project,
  clip,
  update,
  updateClip,
  scope,
}: {
  /** With the clip's own settings applied. */
  project: Project;
  clip: Clip;
  update: (changes: Partial<VisualSettings>) => void;
  updateClip: (changes: Partial<Clip>) => void;
  /** Chooses for which clips the look of the title changes. */
  scope: ReactNode;
}) {
  const suggestions = [
    { label: "Use hook", text: clip.hook },
    { label: "Use clip title", text: clip.title },
  ].filter(
    (entry): entry is { label: string; text: string } =>
      !!entry.text && entry.text !== clip.headline,
  );
  const seconds = project.headlineSeconds ?? HEADLINE_DEFAULTS.seconds;
  return (
    <>
      <label className="sr-only" htmlFor="clip-headline">
        On-screen title
      </label>
      <textarea
        id="clip-headline"
        dir="auto"
        rows={2}
        maxLength={PROJECT_LIMITS.headlineCharacters}
        placeholder="A line that stops the scroll"
        value={clip.headline ?? ""}
        onChange={(event) =>
          updateClip({ headline: event.target.value || undefined })
        }
      />
      {suggestions.length > 0 && (
        <div className={styles.links}>
          {suggestions.map((entry) => (
            <button
              key={entry.label}
              className="text-link"
              onClick={() =>
                updateClip({
                  headline: entry.text.slice(
                    0,
                    PROJECT_LIMITS.headlineCharacters,
                  ),
                })
              }
            >
              {entry.label}
            </button>
          ))}
        </div>
      )}
      {clip.headline && (
        <>
          {scope}
          <Choice<HeadlineStyle>
            label="Title style"
            value={project.headlineStyle ?? HEADLINE_DEFAULTS.style}
            options={[
              { value: "banner", label: "White" },
              { value: "accent", label: "Accent" },
              { value: "outline", label: "Outline" },
            ]}
            onChange={(headlineStyle) => update({ headlineStyle })}
          />
          <label className="field-label" htmlFor="headline-seconds">
            Show the title for
          </label>
          <select
            id="headline-seconds"
            value={seconds}
            onChange={(event) =>
              update({ headlineSeconds: Number(event.target.value) })
            }
          >
            {TITLE_SECONDS.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
          <Slider
            label="Title size"
            value={project.headlineSize ?? HEADLINE_DEFAULTS.size}
            min={3}
            max={12}
            step={0.1}
            onChange={(headlineSize) => update({ headlineSize })}
          />
          <Slider
            label="Title height"
            value={project.headlinePosition ?? HEADLINE_DEFAULTS.position}
            min={5}
            max={90}
            onChange={(headlinePosition) => update({ headlinePosition })}
          />
        </>
      )}
    </>
  );
}
