"use client";
import type { Ref } from "react";
import { AudioLines, LoaderCircle, Mic, Plus, X } from "lucide-react";
import { RECORDED_FILES } from "@/lib/dropped-file";
import {
  isReady,
  isWorking,
  shareOf,
  type OwnSoundState,
  type PlacedItem,
  type ReadyItem,
  type SeparateItem,
} from "@/lib/separate-session";
import { describeFits } from "@/lib/separate-sound";
import { SecondsField } from "./controls";
import { goOnAt } from "./go-on-at";
import player from "./player.module.css";
import styles from "./separate-dialog.module.css";

/** Something of a recording has to be heard. */
const LEAST_SECONDS = 0.1;
/** Where one can begin in a video that is so long, in whole hundredths. */
export const limitsOf = ({ duration }: ReadyItem, seconds: number) => ({
  min: Math.ceil((LEAST_SECONDS - duration) * 100) / 100,
  max: Math.floor((seconds - LEAST_SECONDS) * 100) / 100,
});

/** Every recording, and what ClipRune has found out about it. */
export function SeparateList({
  items,
  own,
  placed,
  seconds,
  word,
  disabled,
  onPlace,
  onRemove,
  onChoose,
}: {
  items: readonly SeparateItem[];
  own: OwnSoundState;
  placed: readonly PlacedItem[];
  /** How long the video is. */
  seconds: number;
  /** What people call it. */
  word: string;
  disabled: boolean;
  /** Lets one begin somewhere, or puts it back to where it was found. */
  onPlace: (item: ReadyItem, begins: number | undefined) => void;
  onRemove: (id: string) => void;
  /** Lets somebody choose more files. */
  onChoose: () => void;
}) {
  function remove(index: number) {
    const next = items[index + 1] ?? items[index - 1];
    onRemove(items[index].id);
    goOnAt(next ? `remove-${next.id}` : "add-recordings");
  }
  return (
    <fieldset className={player.side} disabled={disabled}>
      <ul className={styles.list} aria-label="Separate recordings">
        {items.map((item, index) => {
          const { id, name } = item;
          return (
            // The focus goes on here when its buttons change.
            <li key={id} id={`recording-${id}`} tabIndex={-1}>
              {isWorking(item) ? (
                <LoaderCircle size={16} className="spin" aria-hidden="true" />
              ) : (
                <AudioLines size={16} aria-hidden="true" />
              )}
              <div>
                <strong title={name}>{name}</strong>
                {isReady(item) ? (
                  <Placed
                    item={item}
                    fits={placed.find((one) => one.id === id)?.fits ?? []}
                    seconds={seconds}
                    word={word}
                    onPlace={(begins) => {
                      onPlace(item, begins);
                      goOnAt(`recording-${id}`);
                    }}
                    onType={(begins) => onPlace(item, begins)}
                  />
                ) : (
                  <p data-problem={!isWorking(item) || undefined}>
                    {isWorking(item)
                      ? describeWork(item, own, seconds)
                      : item.problem}
                  </p>
                )}
              </div>
              <button
                id={`remove-${id}`}
                className="icon-button"
                aria-label={`Remove ${name}`}
                title="Remove it"
                onClick={() => remove(index)}
              >
                <X size={16} />
              </button>
            </li>
          );
        })}
      </ul>
      <button id="add-recordings" className="text-link" onClick={onChoose}>
        <Plus size={15} aria-hidden="true" /> Add another recording
      </button>
    </fieldset>
  );
}

/** What happens with a recording before anybody knows where it belongs. */
function describeWork(
  item: Parameters<typeof shareOf>[0],
  own: OwnSoundState,
  seconds: number,
) {
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  if (item.stage === "reading")
    return item.share > 0
      ? `Getting it ready… ${percent(item.share)}`
      : "Looking into it…";
  const share = shareOf(item, own, seconds);
  return share < 1
    ? `Listening… ${percent(share)}`
    : "Looking where it belongs…";
}

/** Where a recording is, and what somebody can do about that. */
function Placed({
  item,
  fits,
  seconds,
  word,
  onPlace,
  onType,
}: {
  item: ReadyItem;
  /** Where it is heard now. */
  fits: PlacedItem["fits"];
  seconds: number;
  word: string;
  onPlace: (begins: number | undefined) => void;
  onType: (begins: number) => void;
}) {
  const { name, found, begins } = item;
  const { min, max } = limitsOf(item, seconds);
  if (begins === undefined)
    return (
      <p>
        {describeFits(fits, seconds, word)}{" "}
        <button
          className="text-link"
          onClick={() => {
            // It stays where it was found, until somebody moves it.
            const [first] = found;
            onPlace(first ? first.start - first.from / first.pace : 0);
          }}
        >
          Place it by hand
        </button>
      </p>
    );
  return (
    <>
      <label>
        Begins at
        <SecondsField
          label={`${name} start seconds`}
          value={begins}
          min={min}
          max={max}
          valid={(value) => value >= min && value <= max}
          onChange={onType}
        />
        seconds
      </label>
      {found.length > 0 && (
        <button className="text-link" onClick={() => onPlace(undefined)}>
          Back to where it fits
        </button>
      )}
    </>
  );
}

/** What there is to see before anybody has chosen a recording. */
export const NoRecordings = ({
  word,
  dragging,
  onChoose,
}: {
  word: string;
  /** Somebody holds a file over it. */
  dragging: boolean;
  onChoose: () => void;
}) => (
  <button
    // Where somebody goes on who has removed the last one.
    id="add-recordings"
    className={`drop-zone ${styles.empty} ${dragging ? "dragging" : ""}`}
    onClick={onChoose}
  >
    <span className="upload-icon">
      <Mic size={25} />
    </span>
    <strong>Choose a recording, or drop it here</strong>
    <span>
      {word === "video"
        ? "From a recorder, a phone or a wireless microphone that was on while you filmed."
        : "From a recorder, a phone or a microphone that was on at the same time."}{" "}
      ClipRune finds out by itself where it belongs.
    </span>
  </button>
);

/** Takes files that somebody has recorded somewhere else, after a click on it. */
export const RecordingInput = ({
  ref,
  onFiles,
}: {
  ref: Ref<HTMLInputElement>;
  onFiles: (files: readonly File[]) => void;
}) => (
  <input
    ref={ref}
    type="file"
    multiple
    accept={RECORDED_FILES}
    className="sr-only"
    tabIndex={-1}
    aria-label="Recordings"
    onChange={(event) => {
      const files = [...(event.target.files ?? [])];
      // Choosing the same file again has to count as well.
      event.target.value = "";
      onFiles(files);
    }}
  />
);
