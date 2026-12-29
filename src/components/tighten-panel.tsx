"use client";
import { useMemo, useState } from "react";
import { Captions } from "lucide-react";
import {
  DEFAULT_MAX_PAUSE,
  findCuts,
  knowsFillers,
  knowsPauses,
  speedLabel,
  speedOf,
  tightenedCuts,
  withSpeed,
  type CutOptions,
  type Sound,
} from "@/lib/cuts";
import { exampleSounds } from "@/lib/hesitations";
import { languagesIn } from "@/lib/spoken-language";
import { clipText } from "@/lib/text-cuts";
import { sourceWord, type Clip, type Project } from "@/lib/types";
import { BleepPicker } from "./bleep-controls";
import { ClipSpeed } from "./clip-speed";
import { Choice } from "./controls";
import { CutSummary } from "./cut-list";
import { isWorthTelling, NotHeard, type Hearing } from "./not-heard";
import { Section } from "./section";
import { TextCuts } from "./text-cuts";
import type { BleepTools } from "./use-bleeps";
import type { usePauses } from "./use-pauses";
import type { PlaceInClip } from "./word-picker";

const PAUSE_CHOICES = [
  { value: 0.35, label: "Aggressive (over 0.35 s)" },
  { value: DEFAULT_MAX_PAUSE, label: "Balanced (over 0.55 s)" },
  { value: 0.9, label: "Gentle (over 0.9 s)" },
  { value: 1.5, label: "Only long gaps (over 1.5 s)" },
];

/** Listening is possible with a source at hand and nothing else using it. */
export type ListeningControls = Hearing & {
  available: boolean;
  blocked: boolean;
  /** For pauses that nobody knows yet. */
  pauses: ReturnType<typeof usePauses>;
};

export function TightenPanel({
  project,
  clip,
  place,
  bleeps,
  listening,
  onPlayFrom,
  onChange,
  onSpeedToAll,
  onFindBleeps,
  onTranscribe,
}: {
  project: Project;
  clip?: Clip;
  place: PlaceInClip;
  bleeps: BleepTools;
  listening: ListeningControls;
  onPlayFrom: (time: number) => void;
  onChange: (changes: Partial<Clip>) => void;
  onSpeedToAll: () => void;
  /** Goes to where lists of words are chosen. */
  onFindBleeps: () => void;
  onTranscribe: () => void;
}) {
  const { cues, words, waveform, parts, unwritten } = project;
  const start = clip?.start ?? 0;
  const end = clip?.end ?? 0;
  const text = useMemo(
    () => clipText({ cues, words, waveform, parts, unwritten }, { start, end }),
    [cues, words, waveform, parts, unwritten, start, end],
  );
  const [purpose, setPurpose] = useState<"cut" | "bleep">("cut");
  if (!clip)
    return (
      <p className="hint">
        Select a clip to cut words, filler sounds and dead air from it, or to
        change its speed.
      </p>
    );
  return (
    <div className="tighten">
      <AutomaticCuts
        clip={clip}
        sound={project}
        listening={listening}
        onChange={onChange}
        onTranscribe={onTranscribe}
      />
      <CutSummary
        clip={clip}
        text={text}
        time={place.time}
        onPlayFrom={onPlayFrom}
        onChange={onChange}
      />
      <div>
        <Section id="tighten.words" title="Edit by text">
          {text.pieces.length ? (
            <div>
              <Choice
                label="What pressing a word does"
                value={purpose}
                options={[
                  { value: "cut", label: "Cut" },
                  { value: "bleep", label: "Bleep" },
                ]}
                onChange={setPurpose}
              />
              {purpose === "cut" ? (
                <TextCuts
                  key={clip.id}
                  project={project}
                  clip={clip}
                  text={text}
                  place={place}
                  onChange={onChange}
                />
              ) : (
                <>
                  <BleepPicker
                    key={clip.id}
                    project={project}
                    tools={bleeps}
                    place={place}
                  />
                  <button className="text-link" onClick={onFindBleeps}>
                    Find swear words and names for me
                  </button>
                </>
              )}
            </div>
          ) : cues.length ? (
            <p className="hint">Nobody says anything in this clip.</p>
          ) : (
            <>
              <p className="hint">
                With captions, you can cut or bleep words by pressing them here.
              </p>
              <button className="button secondary" onClick={onTranscribe}>
                <Captions size={15} /> Get captions
              </button>
            </>
          )}
        </Section>
        <Section
          id="tighten.speed"
          title="Clip speed"
          state={speedLabel(speedOf(clip))}
          changed={speedOf(clip) !== 1}
        >
          <ClipSpeed
            clip={clip}
            others={project.clips}
            onChange={(speed) =>
              onChange({ speed: withSpeed(clip, speed).speed })
            }
            onAll={onSpeedToAll}
          />
        </Section>
      </div>
    </div>
  );
}

function AutomaticCuts({
  clip,
  sound,
  listening,
  onChange,
  onTranscribe,
}: {
  clip: Clip;
  sound: Sound & Pick<Project, "audioOnly" | "cues">;
  listening: ListeningControls;
  onChange: (changes: Partial<Clip>) => void;
  onTranscribe: () => void;
}) {
  const { cues, words, waveform, parts, unwritten } = sound;
  const { start, end } = clip;
  const options = clip.tighten ?? {
    fillers: false,
    pauses: false,
    maxPause: DEFAULT_MAX_PAUSE,
  };
  const { maxPause } = options;
  const found = useMemo(() => {
    const count = (choice: CutOptions) =>
      findCuts(
        { words, waveform, parts, unwritten },
        { start, end },
        { ...choice, maxPause },
      ).length;
    return {
      fillers: count({ fillers: true, pauses: false }),
      pauses: count({ fillers: false, pauses: true }),
    };
  }, [words, waveform, parts, unwritten, start, end, maxPause]);
  const apply = (changes: Partial<typeof options>) => {
    const next = { ...options, ...changes };
    const automatic = next.fillers || next.pauses;
    onChange({
      tighten: automatic ? next : undefined,
      cuts: tightenedCuts(clip, sound, next),
    });
  };
  const fillers = knowsFillers(sound, clip);
  const pauses = knowsPauses(sound, clip);
  const sounds = exampleSounds(languagesIn(words?.length ? words : cues));
  /** Other tools listen as well, which says nothing about this clip. */
  const waits = !pauses && listening.pauses.isWaiting(clip.id);
  return (
    <>
      <label className="check-row">
        <input
          type="checkbox"
          checked={options.pauses || waits}
          disabled={
            !pauses && (!listening.available || waits || listening.blocked)
          }
          onChange={({ target: { checked } }) =>
            checked && !pauses
              ? listening.pauses.shorten(clip.id)
              : apply({ pauses: checked })
          }
        />
        <span>
          Shorten long pauses
          <small>
            {pauses
              ? found.pauses
                ? `${found.pauses.toLocaleString("en-US")} pause${found.pauses === 1 ? "" : "s"}, silent edges included`
                : "No long pauses in this clip"
              : listening.busy
                ? `Listening for silence… ${Math.round(listening.share * 100)}%`
                : listening.available
                  ? "ClipRune listens for silence first, on this device"
                  : `Attach the source ${sourceWord(sound)}, so ClipRune can listen for silence`}
          </small>
        </span>
      </label>
      {!pauses && (listening.converting || isWorthTelling(listening)) && (
        <NotHeard listening={listening} />
      )}
      {options.pauses && (
        <div>
          <label className="field-label" htmlFor="pause-threshold">
            How strict
          </label>
          <select
            id="pause-threshold"
            value={maxPause}
            onChange={(event) =>
              apply({ maxPause: Number(event.target.value) })
            }
          >
            {PAUSE_CHOICES.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </div>
      )}
      <label className="check-row">
        <input
          type="checkbox"
          checked={options.fillers && fillers}
          disabled={!fillers}
          onChange={(event) => apply({ fillers: event.target.checked })}
        />
        <span>
          Remove filler words ({sounds})
          <small>
            {!fillers
              ? "Needs a transcription that times every word"
              : found.fillers
                ? `${found.fillers.toLocaleString("en-US")} found in this clip`
                : "None found in this clip"}
          </small>
        </span>
      </label>
      {!fillers && (
        <button className="text-link" onClick={onTranscribe}>
          Transcribe with word timing
        </button>
      )}
    </>
  );
}
