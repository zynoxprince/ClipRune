"use client";
import type { OwnSound } from "@/lib/overdub";
import type { SoundWishes } from "@/lib/separate-sound";
import { Choice, Slider } from "./controls";
import player from "./player.module.css";

const OWN_SOUND: { value: OwnSound; label: string; hint: string }[] = [
  {
    value: "quieter",
    label: "Quieter",
    hint: "A little of the room stays, behind the recording.",
  },
  {
    value: "keep",
    label: "As before",
    hint: "Both are heard, which can sound like an echo.",
  },
  {
    value: "off",
    label: "Off",
    hint: "Only the recording is heard, wherever there is one.",
  },
];
/** Whoever stands far away from a camera is heard later there. */
const MOST_LATER = 200;

/** How a video sounds where there is a separate recording. */
export function SeparateSettings({
  wishes,
  change,
  isMono,
  several,
  isSilent,
  hasPicture,
  added,
  disabled,
}: {
  wishes: SoundWishes;
  change: (changes: Partial<SoundWishes>) => void;
  /** All of them are heard on both sides. */
  isMono: boolean;
  /** There is more than one. */
  several: boolean;
  /** The video has no sound of its own. */
  isSilent: boolean;
  /** There is something to see in it, too. */
  hasPicture: boolean;
  /** What ClipRune has added to its sound before. */
  added: string;
  disabled: boolean;
}) {
  const { own, left, volume, later } = wishes;
  const title = hasPicture ? "The video’s own sound" : "The sound it has now";
  return (
    <fieldset className={player.below} disabled={disabled}>
      {!isSilent && (
        <div>
          <h3>{title}</h3>
          <Choice
            label={title}
            value={own}
            options={OWN_SOUND}
            onChange={(own) => change({ own })}
          />
          {own === "quieter" && (
            <Slider
              label="What is left of it"
              value={left}
              min={5}
              max={80}
              step={5}
              onChange={(left) => change({ left })}
            />
          )}
          <p className="hint">
            {OWN_SOUND.find(({ value }) => value === own)?.hint}
          </p>
        </div>
      )}
      <div>
        <h3>{several ? "The recordings" : "The recording"}</h3>
        <Slider
          label="The new sound"
          value={volume}
          min={25}
          max={200}
          step={5}
          onChange={(volume) => change({ volume })}
        />
        <Slider
          label="Later or earlier"
          value={later}
          min={-MOST_LATER}
          max={MOST_LATER}
          step={10}
          text={
            later
              ? `${Math.abs(later)} ms ${later > 0 ? "later" : "earlier"}`
              : "In step"
          }
          onChange={(later) => change({ later })}
        />
        <label className="check-row">
          <input
            type="checkbox"
            checked={isMono}
            onChange={(event) => change({ isMono: event.target.checked })}
          />
          <span>
            Same sound on both sides
            <small>For a microphone that is only heard left or right</small>
          </span>
        </label>
      </div>
      {added && own !== "keep" && (
        <p className={player.note}>
          The sound it has now has {added} in it. That{" "}
          {own === "off" ? "goes" : "gets quieter"} as well, wherever the new
          one is heard.
        </p>
      )}
    </fieldset>
  );
}
