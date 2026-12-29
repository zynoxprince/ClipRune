"use client";
import { RotateCcw } from "lucide-react";
import { sourceWord, type Project, type VisualSettings } from "@/lib/types";
import { wavePosition } from "@/lib/wave-render";
import {
  ACCENT,
  lacksLevels,
  WAVE_SIZE,
  waveColor,
  waveStyle,
  type ShownWave,
} from "@/lib/wave-settings";
import { Choice, Slider } from "./controls";
import { NotHeard } from "./not-heard";
import { PlaceByItself } from "./place-by-itself";
import { Section } from "./section";
import type { ListeningControls } from "./tighten-panel";
import styles from "./inspector.module.css";

const WAVES: { value: ShownWave; label: string; hint: string }[] = [
  {
    value: "none",
    label: "Off",
    hint: "Shows the voice as it speaks. Made for podcasts, and for videos where little moves.",
  },
  {
    value: "bars",
    label: "Bars",
    hint: "Bars that jump with every syllable.",
  },
  {
    value: "memo",
    label: "Memo",
    hint: "Passes by like a voice message, with what comes next already in view.",
  },
  {
    value: "ribbon",
    label: "Ribbon",
    hint: "Soft waves that swell with the voice.",
  },
  {
    value: "blocks",
    label: "Blocks",
    hint: "Stacks of blocks, as on an old stereo.",
  },
];

/** A picture of the sound that moves with it. */
export function WaveControls({
  project,
  listening,
  update,
}: {
  /** With the clip's own settings applied. */
  project: Project;
  listening: ListeningControls;
  update: (changes: Partial<VisualSettings>) => void;
}) {
  const style = waveStyle(project);
  const { waveColor: chosen = ACCENT } = project;
  return (
    <Section
      id="effects.wave"
      title="Sound wave"
      state={WAVES.find(({ value }) => value === style)?.label}
      changed={style !== "none"}
      problem={
        lacksLevels(project) && !listening.busy && listening.failure
          ? "Does not move"
          : undefined
      }
    >
      <Choice<ShownWave>
        label="Sound wave"
        value={style}
        options={WAVES}
        onChange={(waveStyle) => update({ waveStyle })}
      />
      <p className="hint">{WAVES.find(({ value }) => value === style)?.hint}</p>
      {lacksLevels(project) && (
        <WaitingForSound listening={listening} source={sourceWord(project)} />
      )}
      {style !== "none" && (
        <>
          <Slider
            label="Wave size"
            value={project.waveSize ?? WAVE_SIZE}
            min={6}
            max={30}
            onChange={(waveSize) => update({ waveSize })}
          />
          <Slider
            label="Wave position"
            value={wavePosition(project)}
            min={5}
            max={95}
            onChange={(wavePosition) => update({ wavePosition })}
          />
          <PlaceByItself
            places={[project.wavePosition]}
            onChoose={() => update({ wavePosition: "auto" })}
          />
          <div className="background-color">
            <label htmlFor="wave-color">Wave color</label>
            <input
              id="wave-color"
              type="color"
              value={waveColor(project)}
              onChange={(event) => update({ waveColor: event.target.value })}
            />
          </div>
          {chosen !== ACCENT && (
            <button
              className={`text-link ${styles.nextRow}`}
              onClick={() => update({ waveColor: ACCENT })}
            >
              <RotateCcw size={12} aria-hidden="true" /> Use the accent color
            </button>
          )}
        </>
      )}
    </Section>
  );
}

/** Why the wave is flat, while it is. */
function WaitingForSound({
  listening,
  source,
}: {
  listening: ListeningControls;
  source: string;
}) {
  const { available, busy, share, failure } = listening;
  if (!busy && failure) return <NotHeard listening={listening} />;
  return (
    <p className="hint">
      {busy
        ? `It moves as soon as ClipRune has listened to the sound… ${Math.round(share * 100)}%`
        : available
          ? "It moves as soon as ClipRune has listened to the sound."
          : `Attach the source ${source}, so ClipRune can listen to it.`}
    </p>
  );
}
