"use client";
import { useMemo, useState } from "react";
import { Captions, ChevronDown, Play } from "lucide-react";
import {
  DEFAULT_MAX_PAUSE,
  findCuts,
  knowsFillers,
  keptSeconds,
  knowsPauses,
  removedSeconds,
  tightenedCuts,
  withSpeed,
  type CutOptions,
  type Sound,
} from "@/lib/cuts";
import { exampleSounds } from "@/lib/hesitations";
import { shorten } from "@/lib/local-suggestions";
import { languagesIn } from "@/lib/spoken-language";
import { clipText, wordsInCut } from "@/lib/text-cuts";
import { formatTime } from "@/lib/transcript";
import { sourceWord, type Clip, type Cut, type Project } from "@/lib/types";
import { BleepPicker } from "./bleep-controls";
import { ClipSpeed } from "./clip-speed";
import { Choice } from "./controls";
import { TextCuts } from "./text-cuts";
import type { BleepTools } from "./use-bleeps";
import type { Listening } from "./use-listening";
import type { PlaceInClip } from "./word-picker";
import styles from "./tighten-panel.module.css";

const PAUSE_CHOICES = [
  { value: 0.35, label: "Aggressive (over 0.35 s)" },
  { value: DEFAULT_MAX_PAUSE, label: "Balanced (over 0.55 s)" },
  { value: 0.9, label: "Gentle (over 0.9 s)" },
  { value: 1.5, label: "Only long gaps (over 1.5 s)" },
];
/** Heard before a cut when somebody checks how it sounds. */
const RUN_UP = 1.5;

/** Listening is possible with a source at hand and nothing else using it. */
export type ListeningControls = Listening & {
  available: boolean;
  blocked: boolean;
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
      <h4>Tighten this clip</h4>
      <AutomaticCuts
        clip={clip}
        sound={project}
        listening={listening}
        onChange={onChange}
        onTranscribe={onTranscribe}
      />
      <CutSummary
        clip={clip}
        label={(cut) =>
          cut.kind === "pause"
            ? "Pause"
            : shorten(wordsInCut(text, cut), 60) || "Cut"
        }
        onPlayFrom={onPlayFrom}
        onChange={onChange}
      />
      <ClipSpeed
        clip={clip}
        others={project.clips}
        onChange={(speed) => onChange({ speed: withSpeed(clip, speed).speed })}
        onAll={onSpeedToAll}
      />
      <h4>Edit by text</h4>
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
  const apply = (changes: Partial<typeof options>, known: Sound = sound) => {
    const next = { ...options, ...changes };
    const automatic = next.fillers || next.pauses;
    onChange({
      tighten: automatic ? next : undefined,
      cuts: tightenedCuts(clip, known, next),
    });
  };
  async function togglePauses(pauses: boolean) {
    if (!pauses || knowsPauses(sound, clip)) return apply({ pauses });
    const heard = await listening.start();
    if (heard?.quiet) apply({ pauses }, { ...sound, waveform: heard });
  }
  const fillers = knowsFillers(sound, clip);
  const pauses = knowsPauses(sound, clip);
  const sounds = exampleSounds(languagesIn(words?.length ? words : cues));
  /** Somebody waits for what it hears. */
  const waits = listening.busy && !listening.canWait;
  return (
    <>
      <label className="check-row">
        <input
          type="checkbox"
          checked={options.pauses || waits}
          disabled={
            !pauses && (!listening.available || waits || listening.blocked)
          }
          onChange={(event) => void togglePauses(event.target.checked)}
        />
        <span>
          Shorten long pauses
          <small>
            {pauses
              ? found.pauses
                ? `${found.pauses} pause${found.pauses === 1 ? "" : "s"}, silent edges included`
                : "No long pauses in this clip"
              : listening.busy
                ? `Listening for silence… ${Math.round(listening.share * 100)}%`
                : listening.available
                  ? "ClipRune listens for silence first, on this device"
                  : `Attach the source ${sourceWord(sound)}, so ClipRune can listen for silence`}
          </small>
        </span>
      </label>
      {!pauses && !listening.busy && listening.error && (
        <p className="error-text">{listening.error}</p>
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
              ? "Needs the word timing of a cloud transcription"
              : found.fillers
                ? `${found.fillers} found in this clip`
                : "None found in this clip"}
          </small>
        </span>
      </label>
      {!fillers && (
        <button className="text-link" onClick={onTranscribe}>
          Transcribe with a cloud model
        </button>
      )}
    </>
  );
}

function CutSummary({
  clip,
  label,
  onPlayFrom,
  onChange,
}: {
  clip: Clip;
  label: (cut: Cut) => string;
  onPlayFrom: (time: number) => void;
  onChange: (changes: Partial<Clip>) => void;
}) {
  const cuts = clip.cuts ?? [];
  if (!cuts.length)
    return (
      <p className="hint" role="status">
        Nothing is cut from this clip yet.
      </p>
    );
  const restore = (index: number) => {
    const rest = cuts.filter((_, at) => at !== index);
    onChange({
      cuts: rest.length ? rest : undefined,
      // An automatic cut would be found again, so the search has to stop.
      ...(cuts[index].kind !== "manual" && { tighten: undefined }),
    });
  };
  return (
    <details className={styles.summary}>
      <summary>
        <span role="status">
          {cuts.length} cut{cuts.length === 1 ? "" : "s"} ·{" "}
          {(clip.end - clip.start).toFixed(1)} s →{" "}
          <strong>{keptSeconds(clip).toFixed(1)} s</strong>
          <small>saves {removedSeconds(clip).toFixed(1)} s</small>
        </span>
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      <ul aria-label="Cuts in this clip">
        {cuts.map((cut, index) => (
          <li key={`${cut.start}-${index}`}>
            <span>
              {label(cut)}
              <small>
                {formatTime(cut.start, true)} ·{" "}
                {(cut.end - cut.start).toFixed(2)} s
              </small>
            </span>
            <button
              className="icon-button"
              aria-label="Listen to this cut"
              title="Listen to this cut"
              onClick={() =>
                onPlayFrom(Math.max(clip.start, cut.start - RUN_UP))
              }
            >
              <Play size={14} />
            </button>
            <button className="text-link" onClick={() => restore(index)}>
              Restore
            </button>
          </li>
        ))}
      </ul>
      <button
        className="text-link"
        onClick={() => onChange({ tighten: undefined, cuts: undefined })}
      >
        Remove all cuts
      </button>
    </details>
  );
}
