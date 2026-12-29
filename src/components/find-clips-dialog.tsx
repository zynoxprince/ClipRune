"use client";
import { useState } from "react";
import { LoaderCircle, Sparkles } from "lucide-react";
import {
  CLIP_COUNTS,
  CLIP_LENGTHS,
  finderPlace,
  lengthProblem,
  type FinderOptions,
  type FinderPlace,
} from "@/lib/clip-finder";
import { knowsFillers, knowsPauses } from "@/lib/cuts";
import { hasTwoViews, nothingToDirect } from "@/lib/direct-views";
import { excerptOf, uncaptioned } from "@/lib/excerpts";
import { nothingToFollow } from "@/lib/follow-faces";
import type { FinishOptions } from "@/lib/finish-clips";
import { idiomOf, knownLanguages } from "@/lib/idiom";
import type { Range } from "@/lib/moves";
import { nameStretches } from "@/lib/project-videos";
import { hasScreen } from "@/lib/screen-recordings";
import { speechSizeProblem } from "@/lib/speech-limits";
import {
  isCloudSpeechModel,
  speechModelFor,
  timesWords,
  workingSpeechModel,
  type TranscriptionModelId,
} from "@/lib/speech-models";
import { STYLE_TEMPLATES, type Style } from "@/lib/style-templates";
import { sourceWord, type Project } from "@/lib/types";
import { Choice } from "./controls";
import { Dialog } from "./dialog";
import { MoreOptions } from "./more-options";
import { SpeechOptions, type SpeechChoice } from "./speech-options";
import { StyleOptions } from "./starting-style";
import { whatItDoes } from "./view-director";
import styles from "./find-clips-dialog.module.css";

const PLACES: { value: FinderPlace; label: string }[] = [
  { value: "device", label: "On this device" },
  { value: "ai", label: "With AI" },
];

/** Everything between a raw video and a set of clips, in one place. */
export function FindClipsDialog({
  project,
  mediaBytes,
  own,
  options,
  onOptions,
  speech,
  aiModel,
  hasKey,
  busy,
  error,
  onFind,
  onTranscript,
  onSettings,
  onClose,
}: {
  project: Project;
  /** Size of the attached video; absent when there is none. */
  mediaBytes?: number;
  /** Styles that somebody saved. */
  own: readonly Style[];
  options: FinderOptions;
  onOptions: (changes: Partial<FinderOptions>) => void;
  speech: SpeechChoice;
  aiModel: string;
  hasKey: boolean;
  /** What is happening right now, if anything. */
  busy?: string;
  error: string;
  /** Start looking; the model is only for videos without captions. */
  onFind: (
    place: FinderPlace,
    model: TranscriptionModelId,
    /** The videos to listen to first, unless those are all of them. */
    only?: readonly Range[],
  ) => void;
  onTranscript: () => void;
  onSettings: () => void;
  onClose: () => void;
}) {
  const place = finderPlace(options, hasKey);
  const { minDuration, maxDuration, finish } = options;
  const length = CLIP_LENGTHS.find(
    (entry) =>
      entry.minDuration === minDuration && entry.maxDuration === maxDuration,
  );
  const [custom, setCustom] = useState(!length);

  // Without captions, listening comes first. Start from a model that can.
  const silent = !project.cues.length;
  /** What has come in after all the rest got its captions. */
  const waiting = uncaptioned(project);
  const late = nameStretches(project, waiting);
  const [leavesOut, setLeavesOut] = useState(false);
  const only =
    waiting.length && !leavesOut && mediaBytes !== undefined
      ? waiting
      : undefined;
  const listens = silent || !!only;
  const source = sourceWord(project);
  const [picked, setPicked] = useState<TranscriptionModelId>();
  const { language } = speech;
  const model = picked
    ? speechModelFor(picked, language)
    : workingSpeechModel(speech.model, hasKey, language);
  /** Why this video cannot be transcribed yet. */
  const obstacle = (() => {
    if (mediaBytes === undefined)
      return `Attach the source ${source} to transcribe it, or import captions.`;
    const { duration } = project;
    const tooLarge = speechSizeProblem(
      { duration, bytes: mediaBytes },
      only && excerptOf(project, only).duration,
    );
    if (tooLarge) return `${tooLarge} You can still import captions.`;
    if (isCloudSpeechModel(model) && !hasKey)
      return "This speech model needs your OpenRouter key. Add it in AI settings, or choose one that runs on this device.";
  })();
  const lengths = lengthProblem(options, project.duration);
  /** Whether the words of this video tell ClipRune more than their number. */
  const understands = silent || idiomOf(project.cues).isKnown;
  // Pauses can be heard in the video itself; fillers need every word's timing.
  const canTighten = mediaBytes !== undefined || knowsPauses(project);
  const fillers = (listens && timesWords(model)) || knowsFillers(project);
  const canLevel =
    mediaBytes !== undefined || !!project.waveform?.loudness?.length;
  const canFollow = mediaBytes !== undefined && !nothingToFollow(project);
  const twoViews = hasTwoViews(project);
  /** Why nobody can decide what new clips show when, if so. */
  const nothingToSee =
    mediaBytes === undefined
      ? `Attach the source ${source}, so ClipRune can see what happens`
      : nothingToDirect(project);

  /** Whether there is something to look closer at, or a view to switch to. */
  const hasViews = (twoViews || hasScreen(project)) && !project.audioOnly;
  const look = [...own, ...STYLE_TEMPLATES].find(
    ({ id }) => id === finish.template,
  );
  /** All that new clips get, for whoever does not look at every choice. */
  const touches = [
    options.faces && canFollow && !project.screenOnly && "follows faces",
    options.views && hasViews && !nothingToSee && "switches views",
    finish.title && "title",
    finish.keywords && "key words",
    finish.tighten && canTighten && "tight cuts",
    finish.loudness && canLevel && "loudness",
    finish.noise && canLevel && "less noise",
    finish.post && "post",
  ].filter((touch) => !!touch);
  const setFinish = (changes: Partial<FinishOptions>) =>
    onOptions({ finish: { ...finish, ...changes } });
  return (
    <Dialog title="Find the moments that matter" onClose={onClose}>
      <p className="muted">
        ClipRune looks for stories with a strong hook and a natural ending
        {project.clips.length > 0 && ", and adds them to the clips you have"}.
      </p>
      {(silent || waiting.length > 0) && (
        <section className={styles.first}>
          <h3>First, the words</h3>
          {silent ? (
            <p className="hint">
              This {source} has no captions yet, so ClipRune listens to it
              before it looks for clips. You can also{" "}
              <button className="text-link" onClick={onTranscript}>
                import captions
              </button>
              .
            </p>
          ) : (
            <label className="check-row">
              <input
                type="checkbox"
                checked={!!only}
                disabled={mediaBytes === undefined}
                onChange={(event) => setLeavesOut(!event.target.checked)}
              />
              <span>
                Listen to {late.names} first
                <small>
                  {mediaBytes === undefined
                    ? `Attach the source ${source}, so ClipRune can listen`
                    : `Without captions, no clips are found in ${late.isOne ? "it" : "them"}`}
                </small>
              </span>
            </label>
          )}
          {listens && (
            <>
              <SpeechOptions
                {...speech}
                model={model}
                onModelChange={(next) => {
                  setPicked(next);
                  speech.onModelChange(next);
                }}
              />
              {obstacle && <p className="error-text">{obstacle}</p>}
            </>
          )}
        </section>
      )}
      <span className="field-label">Clip length</span>
      <Choice
        label="Clip length"
        value={custom || !length ? "custom" : length.id}
        options={[
          ...CLIP_LENGTHS.map((entry) => ({
            value: entry.id as string,
            label: `${entry.minDuration}–${entry.maxDuration} s`,
          })),
          { value: "custom", label: "Custom" },
        ]}
        onChange={(id) => {
          const next = CLIP_LENGTHS.find((entry) => entry.id === id);
          setCustom(!next);
          if (next)
            onOptions({
              minDuration: next.minDuration,
              maxDuration: next.maxDuration,
            });
        }}
      />
      {(custom || !length) && (
        <div className="two-columns">
          <div>
            <label className="field-label" htmlFor="min-duration">
              Minimum length (seconds)
            </label>
            <input
              id="min-duration"
              type="number"
              min={5}
              max={120}
              value={minDuration}
              onChange={(event) =>
                onOptions({ minDuration: Number(event.target.value) })
              }
            />
          </div>
          <div>
            <label className="field-label" htmlFor="max-duration">
              Maximum length (seconds)
            </label>
            <input
              id="max-duration"
              type="number"
              min={10}
              max={180}
              value={maxDuration}
              onChange={(event) =>
                onOptions({ maxDuration: Number(event.target.value) })
              }
            />
          </div>
        </div>
      )}
      {lengths && <p className="error-text">{lengths}</p>}
      <label className="field-label" htmlFor="focus">
        What are you looking for? <span className="muted">Optional</span>
      </label>
      <textarea
        id="focus"
        rows={1}
        maxLength={1000}
        value={options.focus}
        onChange={(event) => onOptions({ focus: event.target.value })}
        placeholder="Practical advice, funny moments…"
      />
      <MoreOptions
        title="Where and how many"
        state={`${place === "device" ? "On this device" : "With AI"} · up to ${options.count} · ${look?.name ?? "current look"}`}
        opens={place === "ai" && !hasKey}
      >
        <span className="field-label">Look for clips</span>
        <Choice
          label="Look for clips"
          value={place}
          options={PLACES}
          onChange={(next) => onOptions({ place: next })}
        />
        <p className="hint">
          {place === "device" ? (
            understands ? (
              `Free, private and instant. Goes by strong openings, complete thoughts and pace, in ${knownLanguages()}.`
            ) : (
              "Free, private and instant. ClipRune does not know this language, so it goes by questions, numbers and pauses. AI understands it better."
            )
          ) : (
            <>
              {aiModel} reads for meaning and finds subtler moments.{" "}
              {!hasKey && (
                <button className="text-link" onClick={onSettings}>
                  Add your key
                </button>
              )}
            </>
          )}
        </p>
        <div className="two-columns">
          <div>
            <label className="field-label" htmlFor="clip-count">
              Number of suggestions
            </label>
            <select
              id="clip-count"
              value={options.count}
              onChange={(event) =>
                onOptions({ count: Number(event.target.value) })
              }
            >
              {CLIP_COUNTS.map((count) => (
                <option key={count} value={count}>
                  Up to {count} clips
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="clip-look">
              Give them a look
            </label>
            <select
              id="clip-look"
              value={finish.template ?? ""}
              onChange={(event) =>
                setFinish({ template: event.target.value || undefined })
              }
            >
              <option value="">Keep the current look</option>
              <StyleOptions own={own} />
            </select>
          </div>
        </div>
      </MoreOptions>
      <MoreOptions
        title="Ready to post"
        state={touches.join(", ") || "Nothing extra"}
      >
        <div className={styles.finish} role="group" aria-label="Ready to post">
          {/* Faces on a screen are part of what somebody shows. */}
          {!project.screenOnly && (
            <label className="check-row">
              <input
                type="checkbox"
                checked={options.faces && canFollow}
                disabled={!canFollow}
                onChange={(event) => onOptions({ faces: event.target.checked })}
              />
              <span>
                Keep people in the picture
                <small>
                  {canFollow
                    ? "The crop follows faces, and turns to whoever talks"
                    : mediaBytes === undefined
                      ? `Attach the source ${source}, so ClipRune can look for faces`
                      : project.audioOnly
                        ? "For videos. A recording has nobody to follow"
                        : "This layout shows all of the video already"}
                </small>
              </span>
            </label>
          )}
          {hasViews && (
            <label className="check-row">
              <input
                type="checkbox"
                checked={options.views && !nothingToSee}
                disabled={!!nothingToSee}
                onChange={(event) => onOptions({ views: event.target.checked })}
              />
              <span>
                {twoViews
                  ? "Switch between both views"
                  : "Zoom in where something happens"}
                <small>{nothingToSee ?? whatItDoes(project)}</small>
              </span>
            </label>
          )}
          <label className="check-row">
            <input
              type="checkbox"
              checked={finish.title}
              onChange={(event) => setFinish({ title: event.target.checked })}
            />
            <span>
              Show the title on screen
              <small>Over the first seconds of every new clip</small>
            </span>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={finish.keywords}
              onChange={(event) =>
                setFinish({ keywords: event.target.checked })
              }
            />
            <span>
              Highlight key words
              <small>Colors a strong word here and there</small>
            </span>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={finish.tighten && canTighten}
              disabled={!canTighten}
              onChange={(event) => setFinish({ tighten: event.target.checked })}
            />
            <span>
              {fillers ? "Cut filler words and long pauses" : "Cut long pauses"}
              <small>
                {!canTighten
                  ? `Attach the source ${source}, so ClipRune can listen for silence`
                  : fillers
                    ? "Removes “um”, “uh” and dead air"
                    : "Removes dead air. Cutting “um” and “uh” needs a speech model that times every word"}
              </small>
            </span>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={finish.loudness && canLevel}
              disabled={!canLevel}
              onChange={(event) =>
                setFinish({ loudness: event.target.checked })
              }
            />
            <span>
              Even out loudness
              <small>
                {canLevel
                  ? "Quiet voices get louder, and clips as loud as other posts"
                  : `Attach the source ${source}, so ClipRune can measure it`}
              </small>
            </span>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={finish.noise && canLevel}
              disabled={!canLevel}
              onChange={(event) => setFinish({ noise: event.target.checked })}
            />
            <span>
              Turn background noise down
              <small>
                {canLevel
                  ? "Only in clips where people would hear a fan, hiss or hum"
                  : `Attach the source ${source}, so ClipRune can listen for it`}
              </small>
            </span>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={finish.post}
              onChange={(event) => setFinish({ post: event.target.checked })}
            />
            <span>
              Draft a post
              <small>
                Title, caption and hashtags in the words of the clip
              </small>
            </span>
          </label>
        </div>
      </MoreOptions>
      <div className="dialog-footer">
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
        {place === "ai" && (
          <p className="hint">
            Your transcript is sent to OpenRouter and billed to your key.
          </p>
        )}
        <button
          className="button primary full"
          disabled={!!busy || !!lengths || (listens && !!obstacle)}
          onClick={() => onFind(place, model, only)}
        >
          {busy ? (
            <LoaderCircle size={17} className="spin" />
          ) : (
            <Sparkles size={17} />
          )}{" "}
          {busy ?? (listens ? "Transcribe and find my clips" : "Find my clips")}
        </button>
      </div>
    </Dialog>
  );
}
