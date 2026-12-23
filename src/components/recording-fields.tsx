"use client";
import { useId, useState } from "react";
import { NO_MICROPHONE } from "@/lib/capture";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import { READING_SPEED, readingSeconds, wordsIn } from "@/lib/recording";
import type { RecordingChoices } from "@/lib/recording-choices";
import { formatTime } from "@/lib/transcript";
import { Choice, Slider } from "./controls";
import styles from "./recording.module.css";

type Change = (changes: Partial<RecordingChoices>) => void;

/** Which camera or microphone somebody uses. */
export function DeviceField({
  label,
  value,
  devices,
  none,
  onChange,
}: {
  label: string;
  value?: string;
  devices: readonly MediaDeviceInfo[];
  /** What it is called to go without one. */
  none?: string;
  onChange: (id: string) => void;
}) {
  const id = useId();
  return (
    <div>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value)}
      >
        {!devices.some(({ deviceId }) => deviceId === value) &&
          value !== NO_MICROPHONE && (
            <option value={value ?? ""}>The usual one</option>
          )}
        {devices.map(({ deviceId, label: name }, index) => (
          <option key={deviceId} value={deviceId}>
            {name || `${label} ${index + 1}`}
          </option>
        ))}
        {none && <option value={NO_MICROPHONE}>{none}</option>}
      </select>
    </div>
  );
}

const COUNTDOWNS: { value: "0" | "3" | "10"; label: string }[] = [
  { value: "0", label: "Off" },
  { value: "3", label: "3 seconds" },
  { value: "10", label: "10 seconds" },
];
/** How long somebody has to get ready. */
export function CountdownField({
  seconds,
  onChange,
}: {
  seconds: RecordingChoices["countdown"];
  onChange: (seconds: RecordingChoices["countdown"]) => void;
}) {
  return (
    <div>
      <span className="field-label">Time to get ready</span>
      <Choice
        label="Time to get ready"
        value={`${seconds}`}
        options={COUNTDOWNS}
        onChange={(value) =>
          onChange(Number(value) as RecordingChoices["countdown"])
        }
      />
    </div>
  );
}

/** A script that somebody reads while they record. */
export function ScriptControls({
  choices: { script, speed },
  hint,
  wasRead = false,
  change,
}: {
  choices: RecordingChoices;
  /** What to do with it, and where it is seen then. */
  hint: string;
  /** Something else matters more now. */
  wasRead?: boolean;
  change: Change;
}) {
  const id = useId();
  // From here on, whoever opens or closes it decides.
  const [open] = useState(!!script && !wasRead);
  const words = wordsIn(script);
  return (
    <details className={styles.script} open={open}>
      <summary>Read from a script</summary>
      <label className="sr-only" htmlFor={id}>
        Script
      </label>
      <textarea
        id={id}
        rows={5}
        value={script}
        maxLength={PROJECT_LIMITS.scriptCharacters}
        placeholder={hint}
        onChange={(event) => change({ script: event.target.value })}
      />
      {words > 0 && (
        <>
          <Slider
            label="Reading speed"
            value={speed}
            min={READING_SPEED.min}
            max={READING_SPEED.max}
            step={5}
            text={`${speed} words a minute`}
            onChange={(speed) => change({ speed })}
          />
          <p className="hint">
            {words} {words === 1 ? "word takes" : "words take"} about{" "}
            {formatTime(Math.ceil(readingSeconds(script, speed)))}. Scroll by
            hand whenever you want to.
          </p>
        </>
      )}
    </details>
  );
}

/** Makes it scroll faster or slower while somebody reads. */
export function ReadingSpeed({
  speed,
  change,
}: {
  speed: number;
  change: Change;
}) {
  const by = (step: number) =>
    change({
      speed: Math.min(
        READING_SPEED.max,
        Math.max(READING_SPEED.min, speed + step),
      ),
    });
  return (
    <div className={styles.reading} role="group" aria-label="Reading speed">
      <button
        className="button secondary compact"
        disabled={speed <= READING_SPEED.min}
        onClick={() => by(-10)}
      >
        Slower
      </button>
      <button
        className="button secondary compact"
        disabled={speed >= READING_SPEED.max}
        onClick={() => by(10)}
      >
        Faster
      </button>
    </div>
  );
}
