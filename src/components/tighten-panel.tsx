"use client";
import { Scissors, Mic } from "lucide-react";
import {
  DEFAULT_MAX_PAUSE,
  detectCuts,
  normalizeCuts,
  outputDuration,
  removedSeconds,
} from "@/lib/cuts";
import { formatTime } from "@/lib/transcript";
import type { Clip, Project } from "@/lib/types";

const PAUSE_CHOICES = [
  { value: 0.35, label: "Aggressive (over 0.35 s)" },
  { value: DEFAULT_MAX_PAUSE, label: "Balanced (over 0.55 s)" },
  { value: 0.9, label: "Gentle (over 0.9 s)" },
  { value: 1.5, label: "Only long gaps (over 1.5 s)" },
];

export function TightenPanel({
  project,
  clip,
  onChange,
  onTranscribe,
}: {
  project: Project;
  clip?: Clip;
  onChange: (changes: Partial<Clip>) => void;
  onTranscribe: () => void;
}) {
  if (!clip)
    return (
      <p className="hint">
        Select a clip to remove filler words and dead air from it.
      </p>
    );
  const words = project.words;
  if (!words?.length)
    return (
      <div className="tighten">
        <h4>Tighten this clip</h4>
        <p className="hint">
          Removing “um”, “uh” and dead air needs word-level timing. Transcribe
          with a cloud model (Scribe v2 or Gemini 3.5 Transcribe) to unlock it;
          on-device Whisper only times whole sentences.
        </p>
        <button className="button secondary" onClick={onTranscribe}>
          <Mic size={15} /> Transcribe with a cloud model
        </button>
      </div>
    );
  const options = clip.tighten ?? {
    fillers: false,
    pauses: false,
    maxPause: DEFAULT_MAX_PAUSE,
  };
  const apply = (next: typeof options) => {
    const manual = (clip.cuts ?? []).filter((cut) => cut.kind === "manual");
    const cuts = normalizeCuts(
      [
        ...manual,
        ...(next.fillers || next.pauses ? detectCuts(words, clip, next) : []),
      ],
      clip,
    );
    onChange({
      tighten: next.fillers || next.pauses ? next : undefined,
      cuts: cuts.length ? cuts : undefined,
    });
  };
  const fillerCount = detectCuts(words, clip, {
    fillers: true,
    pauses: false,
  }).length;
  const pauseCount = detectCuts(words, clip, {
    fillers: false,
    pauses: true,
    maxPause: options.maxPause,
  }).length;
  const cuts = clip.cuts ?? [];
  return (
    <div className="tighten">
      <h4>Tighten this clip</h4>
      <p className="hint">
        Cuts sit between words, so speech is never clipped. Captions and framing
        stay in sync.
      </p>
      <label className="check-row">
        <input
          type="checkbox"
          checked={options.fillers}
          onChange={(e) => apply({ ...options, fillers: e.target.checked })}
        />
        <span>
          Remove filler words (um, uh)
          <small>
            {fillerCount
              ? `${fillerCount} found in this clip`
              : "None found in this clip"}
          </small>
        </span>
      </label>
      <label className="check-row">
        <input
          type="checkbox"
          checked={options.pauses}
          onChange={(e) => apply({ ...options, pauses: e.target.checked })}
        />
        <span>
          Shorten long pauses
          <small>
            {pauseCount
              ? `${pauseCount} pause${pauseCount === 1 ? "" : "s"} and silent edges`
              : "No long pauses in this clip"}
          </small>
        </span>
      </label>
      {options.pauses && (
        <>
          <label className="field-label" htmlFor="pause-threshold">
            How strict
          </label>
          <select
            id="pause-threshold"
            value={options.maxPause}
            onChange={(e) =>
              apply({ ...options, maxPause: Number(e.target.value) })
            }
          >
            {PAUSE_CHOICES.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </>
      )}
      <div className="tighten-summary" role="status">
        <Scissors size={14} />
        {cuts.length ? (
          <span>
            {cuts.length} cut{cuts.length === 1 ? "" : "s"} · saves{" "}
            {removedSeconds(clip).toFixed(1)} s ·{" "}
            {(clip.end - clip.start).toFixed(1)} s →{" "}
            {outputDuration(clip).toFixed(1)} s
          </span>
        ) : (
          <span>No cuts yet. Turn an option on to preview the savings.</span>
        )}
      </div>
      {cuts.length > 0 && (
        <>
          <ul className="cut-list" aria-label="Cuts in this clip">
            {cuts.map((cut, index) => (
              <li key={`${cut.start}-${index}`}>
                <span>
                  {cut.kind === "filler"
                    ? "Filler"
                    : cut.kind === "pause"
                      ? "Pause"
                      : "Cut"}{" "}
                  · {formatTime(cut.start, true)} ·{" "}
                  {(cut.end - cut.start).toFixed(2)} s
                </span>
                <button
                  className="text-link"
                  onClick={() => {
                    const remaining = cuts.filter((_, i) => i !== index);
                    // Restoring one cut switches to manual mode so it stays restored.
                    onChange({
                      tighten: undefined,
                      cuts: remaining.length ? remaining : undefined,
                    });
                  }}
                >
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
        </>
      )}
    </div>
  );
}
