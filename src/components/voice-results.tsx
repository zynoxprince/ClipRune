"use client";
import { useSyncExternalStore } from "react";
import { Play, Trash2 } from "lucide-react";
import type { OwnSound, VoiceOver } from "@/lib/overdub";
import type { ReadTake } from "@/lib/take-sound";
import { formatTime } from "@/lib/transcript";
import type { VoiceSession } from "@/lib/voice-session";
import { rangeOf } from "@/lib/voice-takes";
import { Choice, Slider } from "./controls";
import player from "./player.module.css";
import styles from "./voice-dialog.module.css";

/** How a voice is heard in a video. */
export type VoiceSettings = Omit<VoiceOver, "takes" | "loudness"> & {
  /** Without most of the noise behind it. */
  clean: boolean;
};

const OWN_SOUND: { value: OwnSound; label: string; hint: string }[] = [
  {
    value: "quieter",
    label: "Quieter",
    hint: "It makes room while you talk, and comes back when you stop.",
  },
  {
    value: "keep",
    label: "As before",
    hint: "It stays as loud as it is, also while you talk.",
  },
  {
    value: "off",
    label: "Off",
    hint: "Only your voice is heard, and whatever you added to this clip.",
  },
];

/** What was said so far, and what becomes of everything else meanwhile. */
export function VoiceResults({
  session,
  takes,
  settings,
  word,
  note,
  disabled,
  onSettings,
  onHear,
  onMove,
}: {
  session: VoiceSession;
  takes: readonly ReadTake[];
  settings: VoiceSettings;
  /** What the source is called. */
  word: string;
  /** What else changes, if there is anything. */
  note?: string;
  disabled: boolean;
  onSettings: (changes: Partial<VoiceSettings>) => void;
  onHear: (take: ReadTake) => void;
  /** Lets it begin at the playhead. */
  onMove: (take: ReadTake) => void;
}) {
  const { subscribe, removed } = session;
  const deleted = useSyncExternalStore(subscribe, removed, removed);
  const { own, left, volume, clean } = settings;
  if (!takes.length && !deleted) return null;
  return (
    <fieldset className={player.below} disabled={disabled}>
      <div>
        <h3>What you said</h3>
        <ul className={styles.takes} aria-label="What you said">
          {takes.map((take) => {
            const [from, to] = rangeOf(take);
            return (
              <li key={take.id}>
                <button
                  className="icon-button"
                  aria-label={`Hear ${take.name}`}
                  title="Hear it in the clip"
                  onClick={() => onHear(take)}
                >
                  <Play size={15} fill="currentColor" />
                </button>
                <p>
                  <strong>{take.name}</strong>
                  <span>
                    {formatTime(from, true)} – {formatTime(to, true)}
                  </span>
                </p>
                <button
                  className="text-link"
                  aria-label={`Move ${take.name} to the playhead`}
                  title="Lets it begin at the playhead"
                  onClick={() => onMove(take)}
                >
                  To the playhead
                </button>
                <button
                  className="icon-button"
                  aria-label={`Delete ${take.name}`}
                  title="Delete it"
                  onClick={() => session.remove(take.id)}
                >
                  <Trash2 size={15} />
                </button>
              </li>
            );
          })}
        </ul>
        {deleted && (
          <p className={styles.deleted} role="status">
            Deleted “{deleted.name}”.{" "}
            <button className="text-link" onClick={session.bringBack}>
              Bring it back
            </button>
          </p>
        )}
        {takes.length > 0 && (
          <label className="check-row">
            <input
              type="checkbox"
              checked={clean}
              onChange={(event) => onSettings({ clean: event.target.checked })}
            />
            <span>
              Turn down the noise behind your voice
              <small>A fan, hiss, hum, or a street</small>
            </span>
          </label>
        )}
      </div>
      {takes.length > 0 && (
        <div>
          <h3>The {word}’s own sound</h3>
          <Choice
            label={`The ${word}’s own sound`}
            value={own}
            options={OWN_SOUND}
            onChange={(own) => onSettings({ own })}
          />
          {own === "quieter" && (
            <Slider
              label="What is left of it while you talk"
              value={left}
              min={0}
              max={80}
              step={5}
              onChange={(left) => onSettings({ left })}
            />
          )}
          <p className="hint">
            {OWN_SOUND.find(({ value }) => value === own)?.hint}
          </p>
          <Slider
            label="Your voice"
            value={volume}
            min={25}
            max={200}
            step={5}
            onChange={(volume) => onSettings({ volume })}
          />
        </div>
      )}
      {note && <p className={player.note}>{note}</p>}
    </fieldset>
  );
}
