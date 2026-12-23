"use client";
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  assignSpeaker,
  endsOfTurns,
  knownSpeakers,
  newSpeaker,
  speakerColor,
  speakerName,
} from "@/lib/speakers";
import type { Project } from "@/lib/types";
import styles from "./speakers.module.css";

/** Somebody known, by number, or somebody new, or nobody can tell. */
type Who = number | "new" | undefined;
/** Instead of somebody, a menu can lead to what they are called. */
const NAMES = "names";
type Person = { speaker: number; name: string; color: string };

/** What the menus next to the captions offer, and what choosing does. */
export function useSpeakerMenus(
  project: Project,
  update: (changes: Partial<Project>) => void,
  /** Goes to where people get their names, and to one of them. */
  onNames: (speaker: number | undefined) => void,
) {
  const { accent, cues, speakers } = project;
  const known = useMemo(
    (): Person[] =>
      knownSpeakers({ cues, speakers }).map((speaker) => ({
        speaker,
        name: speakerName({ speakers }, speaker),
        color: speakerColor({ accent, speakers }, speaker),
      })),
    [accent, cues, speakers],
  );
  const ends = useMemo(() => endsOfTurns(cues), [cues]);
  /**
   * How far the open menu reaches. Trying one person after the other must not
   * take along what one of them says next.
   */
  const [held, setHeld] = useState<{ id: string; captions: number }>();
  const live = useRef({ project, update, onNames, ends, held });
  useLayoutEffect(() => {
    live.current = { project, update, onNames, ends, held };
  });
  const onOpen = useCallback((id: string) => {
    const { project, ends } = live.current;
    const first = project.cues.findIndex((cue) => cue.id === id);
    if (first >= 0) setHeld({ id, captions: ends[first] - first });
  }, []);
  const onLeave = useCallback(() => setHeld(undefined), []);
  const onChoose = useCallback((id: string, choice: string) => {
    const { project, update, onNames, ends, held } = live.current;
    const first = project.cues.findIndex((cue) => cue.id === id);
    if (first < 0) return;
    if (choice === NAMES) {
      onNames(project.cues[first].speaker);
      return;
    }
    const [whole, who] = choiceOf(choice);
    const reach = held?.id === id ? first + held.captions : ends[first];
    const end = whole ? reach : first + 1;
    const speaker = who === "new" ? newSpeaker(project) : who;
    const isSo = project.cues
      .slice(first, end)
      .every((cue) => cue.speaker === speaker);
    if (!isSo) update(assignSpeaker(project, first, end, speaker));
  }, []);
  return {
    known,
    /** Captions from this one to the next one of somebody else. */
    reachOf: (id: string, index: number) =>
      held?.id === id ? held.captions : ends[index] - index,
    /** Never change, so that menus are only drawn again when they have to. */
    actions: { onOpen, onLeave, onChoose },
  };
}

const TURN = "turn";
const ONE = "one";
const valueOf = (range: string, who: Who) => `${range}:${who ?? ""}`;
function choiceOf(value: string): [whole: boolean, who: Who] {
  const [range, who] = value.split(":");
  return [
    range === TURN,
    who === "new" ? who : who === "" ? undefined : Number(who),
  ];
}

/** Says who talks in a caption, and in the ones that belong to it. */
export const SpeakerMenu = memo(function SpeakerMenu({
  id,
  label,
  speaker,
  known,
  reach,
  onOpen,
  onLeave,
  onChoose,
}: {
  /** Of the caption. */
  id: string;
  label: string;
  speaker?: number;
  known: readonly Person[];
  /** Captions up to the next one of somebody else. */
  reach: number;
  onOpen: (id: string) => void;
  onLeave: () => void;
  onChoose: (id: string, choice: string) => void;
}) {
  const color = known.find((person) => person.speaker === speaker)?.color;
  const options = (range: string) => (
    <>
      {known.map((person) => (
        <option key={person.speaker} value={valueOf(range, person.speaker)}>
          {person.name}
        </option>
      ))}
      <option value={valueOf(range, "new")}>Somebody new</option>
      <option value={valueOf(range, undefined)}>Not known</option>
    </>
  );
  return (
    <span
      className={styles.menu}
      style={{ "--speaker": color ?? "transparent" } as CSSProperties}
    >
      <select
        aria-label={label}
        value={valueOf(TURN, speaker)}
        onFocus={() => onOpen(id)}
        onBlur={onLeave}
        onChange={(event) => onChoose(id, event.target.value)}
      >
        {reach > 1 ? (
          <>
            <optgroup label={`From here on (${reach} captions)`}>
              {options(TURN)}
            </optgroup>
            <optgroup label="Only this caption">{options(ONE)}</optgroup>
          </>
        ) : (
          options(TURN)
        )}
        <option value={NAMES}>Names and colors…</option>
      </select>
    </span>
  );
});
