"use client";
import {
  CLIP_SPEED,
  keptSeconds,
  outputDuration,
  speedLabel,
  speedOf,
} from "@/lib/cuts";
import { formatLength } from "@/lib/transcript";
import type { Clip } from "@/lib/types";
import { Choice, Slider } from "./controls";
import styles from "./clip-speed.module.css";

/** What people choose most, for a finger or a single click. */
export const COMMON_SPEEDS = [0.75, 1, 1.1, 1.25, 1.5] as const;
/** Finer steps cannot be told apart. */
const STEP = 0.05;

/** Plays a clip faster or slower than it was recorded. */
export function ClipSpeed({
  clip,
  others,
  onChange,
  onAll,
}: {
  clip: Clip;
  others: readonly Clip[];
  onChange: (speed: number) => void;
  /** Gives all clips the speed of this one. */
  onAll: () => void;
}) {
  const speed = speedOf(clip);
  const alike = others.every((other) => speedOf(other) === speed);
  return (
    <div className={styles.speed}>
      <h4>Clip speed</h4>
      <Choice
        label="Clip speed"
        value={`${speed}`}
        options={COMMON_SPEEDS.map((value) => ({
          value: `${value}`,
          label: speedLabel(value),
        }))}
        onChange={(value) => onChange(Number(value))}
      />
      <Slider
        label="Exact speed"
        value={speed}
        {...CLIP_SPEED}
        step={STEP}
        text={speedLabel(speed)}
        onChange={(value) => onChange(Number(value.toFixed(2)))}
      />
      <p className="hint">
        {speed === 1
          ? "Play it faster or slower. Voices stay as high as they are."
          : `${formatLength(keptSeconds(clip))} play in ${formatLength(outputDuration(clip))}. Voices stay as high as they are, and music keeps its tempo.`}
        {!alike && (
          <>
            {" "}
            <button className="text-link" onClick={onAll}>
              Use this speed for all clips
            </button>
          </>
        )}
      </p>
    </div>
  );
}
