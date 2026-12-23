"use client";
import { useId, useMemo, useState } from "react";
import { VolumeX } from "lucide-react";
import { dragHidden } from "@/lib/bleep-edits";
import { hiddenInClip, isHidden, type Hidden } from "@/lib/bleep-times";
import { leavesOut, readWords } from "@/lib/bleeps";
import { outputTimeAt } from "@/lib/cuts";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import { LANGUAGE_COUNT } from "@/lib/swear-words";
import { clipWords, removedPieces } from "@/lib/text-cuts";
import { formatTime } from "@/lib/transcript";
import type { BleepChoice, Clip, Project, SoundSettings } from "@/lib/types";
import { Choice, Slider } from "./controls";
import { ItemControls } from "./item-controls";
import { bleepKey, bleepName, type BleepTools } from "./use-bleeps";
import { RUN_UP, WordPicker, type PlaceInClip } from "./word-picker";
import list from "./clip-items.module.css";
import styles from "./bleep-controls.module.css";

/** Where the command menu goes. */
export const BLEEPS_ID = "bleep-words";
const NO_WORDS: readonly string[] = [];
/** More of them at once would only be in the way of everything else. */
const FEW = 4;
/** Sliders for the edges go this many seconds away from the word. */
const REACH = 0.5;
const hundredths = (seconds: number) => Math.round(seconds * 100) / 100;

/** What nobody gets to hear: swear words, names, or a word chosen by hand. */
export function BleepControls({
  project,
  clip,
  tools,
  place,
  update,
  onShow,
  onPlayFrom,
  onTranscribe,
}: {
  /** With the clip's own settings applied. */
  project: Project;
  clip?: Clip;
  tools: BleepTools;
  place: PlaceInClip;
  update: (changes: Partial<SoundSettings>) => void;
  /** Opens one of them and goes to its moment. */
  onShow: (item: Hidden) => void;
  onPlayFrom: (time: number) => void;
  onTranscribe: () => void;
}) {
  const { bleep = "keep", bleepSound = "beep", bleepShown, cues } = project;
  const { hidden } = tools;
  const [picking, setPicking] = useState(false);
  return (
    <>
      <span className={`field-label ${styles.first}`}>Swear words</span>
      <Choice<BleepChoice>
        label="Swear words"
        value={bleep}
        options={[
          { value: "keep", label: "None" },
          { value: "strong", label: "Strong ones" },
          { value: "all", label: "All" },
        ]}
        onChange={(bleep) => update({ bleep })}
      />
      <p className="hint">
        {cues.length ? (
          <Found bleep={bleep} tools={tools} />
        ) : (
          <>
            ClipRune finds swear words and names in captions.{" "}
            <button className="text-link" onClick={onTranscribe}>
              Get captions
            </button>
          </>
        )}
      </p>
      <OwnWords
        words={project.bleepList ?? NO_WORDS}
        onChange={(bleepList) => update({ bleepList })}
      />
      {clip && (
        <>
          {cues.length > 0 && (
            <details
              className={styles.words}
              onToggle={(event) => setPicking(event.currentTarget.open)}
            >
              <summary>Choose words in the text</summary>
              {picking && (
                <BleepPicker project={project} tools={tools} place={place} />
              )}
            </details>
          )}
          <p className="hint">
            <span className={styles.keys}>
              While you listen, the key B bleeps the word you have just
              heard.{" "}
            </span>
            {cues.length > 0 && "Is something missing in the text? "}
            <button className="text-link" onClick={() => tools.hideHere()}>
              Bleep the moment at the playhead
            </button>
          </p>
        </>
      )}
      {clip && hidden.length > 0 && (
        <Bleeped
          clip={clip}
          tools={tools}
          onShow={onShow}
          onPlayFrom={onPlayFrom}
          onTranscribe={onTranscribe}
        />
      )}
      {leavesOut(project) && (
        <>
          <span className="field-label">What is heard instead</span>
          <Choice
            label="What is heard instead"
            value={bleepSound}
            options={[
              { value: "beep", label: "Beep" },
              { value: "silence", label: "Silence" },
            ]}
            onChange={(bleepSound) => update({ bleepSound })}
          />
          <label className={`check-row ${styles.stars}`}>
            <input
              type="checkbox"
              checked={!bleepShown}
              onChange={(event) =>
                update({ bleepShown: !event.target.checked })
              }
            />
            <span>
              Stars in captions and titles
              <small>
                “Damn” is written “D***”, and nothing is left of names
              </small>
            </span>
          </label>
        </>
      )}
    </>
  );
}

const counted = (count: number, one: string, many: string) =>
  count === 1 ? `One ${one}` : `${count.toLocaleString("en-US")} ${many}`;
/** What the chosen list finds in the clip, or could find. */
function Found({
  bleep,
  tools: { said, range, hidden },
}: {
  bleep: BleepChoice;
  tools: BleepTools;
}) {
  const isOff = bleep === "keep";
  const swearing = useMemo(
    () =>
      isOff && said && range
        ? hiddenInClip(
            { ...said, bleep: "all", bleepList: undefined, bleeps: undefined },
            range,
          ).length
        : 0,
    [isOff, said, range],
  );
  if (!range) return "Select a clip to see what is bleeped in it.";
  const count = hidden.length;
  const about = count
    ? `${counted(count, "word is", "words are")} bleeped in this clip.`
    : swearing
      ? `${counted(swearing, "swear word is", "swear words are")} said in this clip.`
      : "No swear words were found in this clip.";
  return isOff
    ? about
    : `${about} Listen to it before you post it: ClipRune knows common swear words in ${LANGUAGE_COUNT} languages, but not all of them.`;
}

const LONGEST = PROJECT_LIMITS.bleepWordCharacters;
/** As many of the typed words as a project can hold. */
const wordsIn = (text: string) =>
  readWords(text)
    .filter((word) => word.length <= LONGEST)
    .slice(0, PROJECT_LIMITS.bleepWords);
/** Words are typed freely. One that is not finished yet does no harm. */
function OwnWords({
  words,
  onChange,
}: {
  words: readonly string[];
  onChange: (words: string[]) => void;
}) {
  const id = useId();
  const [text, setText] = useState(() => words.join(", "));
  const [seen, setSeen] = useState(words);
  if (words !== seen) {
    setSeen(words);
    // Changed from outside, by undo or another clip; typing got there first.
    if (wordsIn(text).join() !== words.join()) setText(words.join(", "));
  }
  const typed = readWords(text);
  const long = typed.find((word) => word.length > LONGEST);
  return (
    <>
      <label className="field-label" htmlFor={id}>
        Names and other words
      </label>
      <input
        id={id}
        dir="auto"
        value={text}
        autoComplete="off"
        spellCheck={false}
        placeholder="Acme, Anna Smith"
        aria-describedby={`${id}-hint`}
        onChange={(event) => {
          setText(event.target.value);
          onChange(wordsIn(event.target.value));
        }}
        onBlur={() => !long && setText(words.join(", "))}
      />
      {long || typed.length > PROJECT_LIMITS.bleepWords ? (
        <p id={`${id}-hint`} className="error-text">
          {long
            ? `“${long.slice(0, 24)}…” is too long to look for. Up to ${LONGEST} letters are possible.`
            : `Only the first ${PROJECT_LIMITS.bleepWords} words are bleeped.`}
        </p>
      ) : (
        <p id={`${id}-hint`} className="hint">
          Put commas between them. A star stands for any ending: “Acme*”.
        </p>
      )}
    </>
  );
}

/** Everything that is left out of a clip, to listen to it and to change it. */
function Bleeped({
  clip,
  tools,
  onShow,
  onPlayFrom,
  onTranscribe,
}: {
  clip: Clip;
  tools: BleepTools;
  onShow: (item: Hidden) => void;
  onPlayFrom: (time: number) => void;
  onTranscribe: () => void;
}) {
  const { hidden, opened, open } = tools;
  const [all, setAll] = useState(false);
  const isLate = hidden.findIndex((item) => bleepKey(item) === opened) >= FEW;
  const shown = all || isLate ? hidden : hidden.slice(0, FEW);
  const rest = hidden.length - shown.length;
  return (
    <>
      <ul className={list.list} aria-label="Bleeped in this clip">
        {shown.map((item, index) => {
          const isOpen = bleepKey(item) === opened;
          return (
            <li
              key={`${bleepKey(item)} ${index}`}
              className={isOpen ? list.open : ""}
            >
              <button
                className={list.item}
                aria-expanded={isOpen}
                onClick={() => (isOpen ? open(undefined) : onShow(item))}
              >
                <i aria-hidden="true">
                  <VolumeX size={17} />
                </i>
                <span>
                  <strong dir="auto">{bleepName(item)}</strong>
                  <small>
                    {item.estimated && "about "}
                    {formatTime(outputTimeAt(clip, item.start), true)} ·{" "}
                    {(item.end - item.start).toFixed(1)} s
                  </small>
                </span>
              </button>
              {isOpen && (
                <BleepedWord
                  item={item}
                  clip={clip}
                  tools={tools}
                  onPlayFrom={onPlayFrom}
                />
              )}
            </li>
          );
        })}
      </ul>
      {rest > 0 && (
        <p className="hint">
          <button className="text-link" onClick={() => setAll(true)}>
            Show {rest.toLocaleString("en-US")} more
          </button>
        </p>
      )}
      {hidden.some(({ estimated }) => estimated) && (
        <p className="hint">
          These captions do not say when each word is heard, so ClipRune leaves
          out a little more around it. Listen to every one, and move its edges
          if something can still be heard.{" "}
          <button className="text-link" onClick={onTranscribe}>
            Transcribe with a cloud model
          </button>{" "}
          to have exact times.
        </p>
      )}
    </>
  );
}

const describeEdge = (seconds: number) =>
  Math.abs(seconds) < 0.005
    ? "with the word"
    : `${Math.abs(seconds).toFixed(2)} s ${seconds < 0 ? "early" : "late"}`;
function BleepedWord({
  item,
  clip,
  tools,
  onPlayFrom,
}: {
  item: Hidden;
  clip: Clip;
  tools: BleepTools;
  onPlayFrom: (time: number) => void;
}) {
  const edges = [
    { edge: "start", label: "Begins", word: item.of[0] },
    { edge: "end", label: "Ends", word: item.of[1] },
  ] as const;
  return (
    <ItemControls>
      {edges.map(({ edge, label, word }) => {
        const away = hundredths(item[edge] - word);
        return (
          <Slider
            key={edge}
            label={label}
            value={away}
            min={Math.min(-REACH, away)}
            max={Math.max(REACH, away)}
            step={0.01}
            text={describeEdge(away)}
            onChange={(away) =>
              tools.move(item, dragHidden(item, edge, word + away, clip))
            }
          />
        );
      })}
      <div className={list.actions}>
        <button
          className="text-link"
          onClick={() => onPlayFrom(Math.max(clip.start, item.start - RUN_UP))}
        >
          Play it in the clip
        </button>
        <button className="text-link" onClick={() => tools.show(item)}>
          Let it be heard
        </button>
      </div>
    </ItemControls>
  );
}

/** The words of a clip. Pressing one here leaves it out of the sound. */
export function BleepPicker({
  project,
  tools: { said, range, hidden, press },
  place: { time, playing, seek },
}: {
  project: Pick<Project, "accent" | "speakers">;
  tools: BleepTools;
  place: PlaceInClip;
}) {
  const words = useMemo(
    () => (said && range ? clipWords(said, range) : []),
    [said, range],
  );
  const visible = useMemo(() => {
    const cut = range && removedPieces({ pieces: words, exact: true }, range);
    return words.flatMap((_, index) => (cut?.[index] ? [] : [index]));
  }, [words, range]);
  const chosen = useMemo(
    () => words.map((word) => isHidden(word, hidden)),
    [words, hidden],
  );
  if (!visible.length || !range)
    return <p className="hint">Nobody says anything in this clip.</p>;
  return (
    <WordPicker
      project={project}
      pieces={words}
      chosen={chosen}
      visible={visible}
      purpose="bleep"
      label="Words to bleep in this clip"
      hint="Press a word to bleep it in every clip, and again to hear it. Drag across words to bleep a whole phrase."
      time={time}
      playing={playing}
      onChange={(first, final, isLeftOut) => {
        if (!press(words.slice(first, final + 1), isLeftOut)) return;
        // Play then starts just before the change, to hear how it sounds.
        if (!playing) seek(Math.max(range.start, words[first].start - RUN_UP));
      }}
    />
  );
}
