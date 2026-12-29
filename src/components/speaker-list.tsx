"use client";
import { useMemo, useRef, useState } from "react";
import {
  Captions,
  Merge,
  Pause,
  Play,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import {
  describeSpeaker,
  givenName,
  joinSpeakers,
  knownSpeakers,
  longestTurn,
  newSpeaker,
  sameNames,
  speakerColor,
  speakerName,
} from "@/lib/speakers";
import type { Project, SpeakerInfo } from "@/lib/types";
import styles from "./speakers.module.css";

/** The list below, for links that lead to it. */
export const SPEAKERS_ID = "who-is-talking";
/** What somebody is called there. */
export const speakerNameId = (speaker: number) => `speaker-name-${speaker}`;

/** Who talks in a project, with a name and a color for each of them. */
export function SpeakerList({
  project,
  time,
  playing,
  update,
  notify,
  onPlayFrom,
  onStop,
  onCaptions,
  onClose,
}: {
  project: Project;
  time: number;
  playing: boolean;
  update: (changes: Partial<Project>) => void;
  notify: (message: string, undoLabel?: string) => void;
  /** Plays the recording from one moment to another. */
  onPlayFrom: (start: number, end: number) => void;
  onStop: () => void;
  /** Goes to where captions get these names and colors. */
  onCaptions: () => void;
  onClose: () => void;
}) {
  const { cues, speakers } = project;
  const known = useMemo(
    () => knownSpeakers({ cues, speakers }),
    [cues, speakers],
  );
  const turns = useMemo(
    () =>
      new Map(known.map((speaker) => [speaker, longestTurn(cues, speaker)])),
    [cues, known],
  );
  /** Whoever was edited last stays here, even without any name. */
  const [edited, setEdited] = useState<number>();
  const people =
    edited === undefined || known.includes(edited)
      ? known
      : [...known, edited].sort((a, b) => a - b);
  const twins = sameNames(project);
  const section = useRef<HTMLElement>(null);
  /** A button that goes away must not take the focus with it. */
  const focus = () => section.current?.focus({ preventScroll: true });

  const describe = (speaker: number, changes: SpeakerInfo) =>
    update({ speakers: describeSpeaker(speakers, speaker, changes) });
  function add() {
    const speaker = newSpeaker(project);
    setEdited(speaker);
    // There may be a row already that waits for a name.
    if (speaker !== undefined)
      document.getElementById(speakerNameId(speaker))?.focus();
  }
  return (
    <section
      ref={section}
      id={SPEAKERS_ID}
      className={styles.list}
      aria-label="Who is talking"
      tabIndex={-1}
    >
      <header>
        <h3>Who is talking</h3>
        {!!known.length && (
          <button className="text-link" onClick={onCaptions}>
            <Captions size={13} aria-hidden="true" /> Show in captions
          </button>
        )}
        <button
          className="icon-button"
          aria-label="Add a person"
          title="Add a person"
          disabled={known.length >= PROJECT_LIMITS.speakers}
          onClick={add}
        >
          <UserPlus size={15} />
        </button>
        <button
          className="icon-button"
          aria-label="Close the list of people"
          title="Close"
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </header>
      {people.length ? (
        <ul>
          {people.map((speaker) => {
            const name = speakerName(project, speaker);
            const turn = turns.get(speaker);
            const heard =
              playing && turn && time >= turn.start && time < turn.end;
            return (
              <li key={speaker} onFocus={() => setEdited(speaker)}>
                <input
                  type="color"
                  aria-label={`Color of ${name}`}
                  value={speakerColor(project, speaker)}
                  onChange={(event) =>
                    describe(speaker, { color: event.target.value })
                  }
                />
                <input
                  id={speakerNameId(speaker)}
                  aria-label={`Name of speaker ${speaker + 1}`}
                  placeholder={speakerName({}, speaker)}
                  value={speakers?.[speaker]?.name ?? ""}
                  maxLength={PROJECT_LIMITS.speakerNameCharacters}
                  autoComplete="off"
                  // Everybody else had a row before.
                  autoFocus={!known.includes(speaker)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                  onChange={(event) =>
                    describe(speaker, { name: event.target.value })
                  }
                />
                {turn ? (
                  <button
                    className="icon-button"
                    aria-label={heard ? `Stop ${name}` : `Hear ${name}`}
                    title={heard ? "Stop" : "Hear this voice"}
                    onClick={() =>
                      heard ? onStop() : onPlayFrom(turn.start, turn.end)
                    }
                  >
                    {heard ? <Pause size={14} /> : <Play size={14} />}
                  </button>
                ) : (
                  <button
                    className="icon-button"
                    aria-label={`Remove ${name}`}
                    title="Nothing is said by them: remove from this list"
                    onClick={() => {
                      setEdited(undefined);
                      if (speakers?.[speaker])
                        describe(speaker, {
                          name: undefined,
                          color: undefined,
                        });
                      focus();
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p>
          Next to each caption, choose who is talking. It counts from there
          until somebody else does. Cloud transcription tells people apart by
          itself.
        </p>
      )}
      {twins && (
        <p>
          “{givenName(project, twins[0])}” is here twice.{" "}
          <button
            className="text-link"
            onClick={() => {
              const [one, other] = twins;
              setEdited(undefined);
              update(joinSpeakers(project, other, one));
              notify(
                `“${givenName(project, one)}” is one person now.`,
                "Keep them apart",
              );
              focus();
            }}
          >
            <Merge size={13} aria-hidden="true" /> Make them one person
          </button>
        </p>
      )}
    </section>
  );
}
