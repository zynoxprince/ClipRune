"use client";
import { useId, useMemo } from "react";
import { Languages } from "lucide-react";
import { SECOND_SIZE } from "@/lib/caption-render";
import {
  languagesInUse,
  nameOfLanguage,
  untranslated,
} from "@/lib/caption-languages";
import { languagesIn } from "@/lib/clip-languages";
import type { LanguageName } from "@/lib/languages";
import { wordsIn } from "@/lib/translate-captions";
import { captionsIn } from "@/lib/translation-edits";
import type { CaptionLanguage, Project, VisualSettings } from "@/lib/types";
import { Choice, Slider } from "./controls";
import { Section } from "./section";
import { NotTranslated } from "./translation-parts";

const OWN = "#ffffff";

/** Lets people choose which languages of their captions are seen, and how. */
export function CaptionLanguages({
  project,
  update,
  onTranslate,
}: {
  /** With the settings of the selected clip, if it has its own. */
  project: Project;
  update: (changes: Partial<VisualSettings>) => void;
  onTranslate: (language?: LanguageName) => void;
}) {
  const id = useId();
  const {
    cues,
    clips,
    captionLanguage: first = "original",
    captionSecond: second = "none",
    captionSecondColor: color = "text",
  } = project;
  const said = useMemo(
    () => wordsIn({ cues, clips }, { onlyClips: true }).captions,
    [cues, clips],
  );
  // One that is chosen has to be there, even if nothing is in it anymore.
  const known = [
    ...new Set([
      ...languagesIn({ cues, clips }),
      ...languagesInUse({ ...project, clips: [] }),
    ]),
  ].sort();
  if (!known.length)
    return (
      <Section id="captions.languages" title="Languages">
        <p className="hint">
          Show captions in another language, or in two at once. What was said
          stays as it is.
        </p>
        <button className="text-link" onClick={() => onTranslate()}>
          <Languages size={13} aria-hidden="true" /> Add a language
        </button>
      </Section>
    );
  const missing = ([first, second] as const).flatMap((language) => {
    if (language === "original" || language === "none") return [];
    const lines = untranslated(said, language);
    return lines.length ? [{ language, lines }] : [];
  });
  const all: CaptionLanguage[] = ["original", ...known];
  const shown = [first, ...(second === first ? [] : [second])].filter(
    (language) => language !== "none",
  );
  return (
    <Section
      id="captions.languages"
      title="Languages"
      state={shown.map(nameOfLanguage).join(" + ")}
      changed={shown.some((language) => language !== "original")}
      problem={
        missing.length
          ? `${missing.reduce((sum, { lines }) => sum + lines.length, 0).toLocaleString("en-US")} not translated`
          : undefined
      }
    >
      <div className="emphasis">
        <div>
          <label className="field-label" htmlFor={`${id}-first`}>
            Captions in
          </label>
          <select
            id={`${id}-first`}
            value={first}
            onChange={(event) =>
              update(captionsIn(project, event.target.value as CaptionLanguage))
            }
          >
            {all.map((language) => (
              <option key={language} value={language}>
                {nameOfLanguage(language)}
              </option>
            ))}
          </select>
          <label className="field-label" htmlFor={`${id}-second`}>
            Below them
          </label>
          <select
            id={`${id}-second`}
            value={second === first ? "none" : second}
            onChange={(event) =>
              update({
                captionSecond: event.target.value as CaptionLanguage | "none",
              })
            }
          >
            <option value="none">Nothing</option>
            {all
              .filter((language) => language !== first)
              .map((language) => (
                <option key={language} value={language}>
                  {nameOfLanguage(language)}
                </option>
              ))}
          </select>
        </div>
        {second !== "none" && second !== first && (
          <div>
            <Slider
              label="Size of the second line"
              value={project.captionSecondSize ?? SECOND_SIZE}
              min={40}
              max={100}
              step={5}
              onChange={(captionSecondSize) => update({ captionSecondSize })}
            />
            <span className="field-label">Its color</span>
            <Choice
              label="Color of the second line"
              value={color === "text" || color === "accent" ? color : "own"}
              options={[
                { value: "text", label: "Same" },
                { value: "accent", label: "Accent" },
                { value: "own", label: "Own" },
              ]}
              onChange={(next) =>
                update({ captionSecondColor: next === "own" ? OWN : next })
              }
            />
            {color !== "text" && color !== "accent" && (
              <div className="background-color">
                <label htmlFor={`${id}-color`}>Own color</label>
                <input
                  id={`${id}-color`}
                  type="color"
                  value={color}
                  onChange={(event) =>
                    update({ captionSecondColor: event.target.value })
                  }
                />
              </div>
            )}
          </div>
        )}
        {missing.map((which) => (
          <p className="hint" key={which.language}>
            <NotTranslated
              {...which}
              where="in your clips"
              onTranslate={onTranslate}
            />
          </p>
        ))}
        <button className="text-link" onClick={() => onTranslate()}>
          <Languages size={13} aria-hidden="true" /> Add a language
        </button>
      </div>
    </Section>
  );
}
