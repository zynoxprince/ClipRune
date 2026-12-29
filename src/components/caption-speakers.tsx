"use client";
import { Users } from "lucide-react";
import {
  givenName,
  knownSpeakers,
  speakerColor,
  speakerName,
} from "@/lib/speakers";
import type { Project, VisualSettings } from "@/lib/types";
import { Section } from "./section";
import styles from "./speakers.module.css";

/** The first of these settings, for links that lead to them. */
export const CAPTION_SPEAKERS_ID = "caption-speakers";

/** Lets captions show who talks, once that is known. */
export function CaptionSpeakers({
  project,
  update,
  onSpeakers,
}: {
  project: Project;
  update: (changes: Partial<VisualSettings>) => void;
  /** Goes to where they get their names and colors. */
  onSpeakers: () => void;
}) {
  const known = knownSpeakers(project);
  if (!known.length)
    return (
      <Section id="captions.speakers" title="Speakers">
        <p className="hint">
          Give several people a name and a color, and captions can show both.
        </p>
        <button className="text-link" onClick={onSpeakers}>
          <Users size={13} aria-hidden="true" /> Say who is talking
        </button>
      </Section>
    );
  const named = known.some((speaker) => givenName(project, speaker));
  const shown = [
    project.captionSpeakers && "colors",
    project.captionNames && "names",
  ].filter((part) => !!part);
  const people = known.length === 1 ? "One person" : `${known.length} people`;
  return (
    <Section
      id="captions.speakers"
      title="Speakers"
      state={shown.length ? `With ${shown.join(" and ")}` : people}
      changed={shown.length > 0}
    >
      <div className="emphasis">
        <label className="check-row">
          <input
            id={CAPTION_SPEAKERS_ID}
            type="checkbox"
            checked={!!project.captionSpeakers}
            onChange={(event) =>
              update({ captionSpeakers: event.target.checked })
            }
          />
          <span>
            A color for each speaker
            <small className={styles.colors}>
              {known.map((speaker) => (
                <span key={speaker}>
                  <i style={{ background: speakerColor(project, speaker) }} />
                  {speakerName(project, speaker)}
                </span>
              ))}
            </small>
          </span>
        </label>
        <label className="check-row">
          <input
            type="checkbox"
            checked={!!project.captionNames}
            onChange={(event) => update({ captionNames: event.target.checked })}
          />
          <span>
            Show their names
            <small>
              {named
                ? "Above what they say"
                : "Nobody has a name yet. Give them one first"}
            </small>
          </span>
        </label>
        <button className="text-link" onClick={onSpeakers}>
          <Users size={13} aria-hidden="true" /> Change names and colors
        </button>
      </div>
    </Section>
  );
}
