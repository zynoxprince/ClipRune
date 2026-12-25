"use client";
import { useEffect, useRef } from "react";
import { Circle, LoaderCircle, Mic, Square } from "lucide-react";
import type { Devices } from "@/lib/capture";
import { SOUND_FILES } from "@/lib/dropped-file";
import type { RecordingChoices } from "@/lib/recording-choices";
import type { VoiceState } from "@/lib/voice-session";
import { MicrophoneLevel } from "./microphone-level";
import {
  CountdownField,
  DeviceField,
  ReadingSpeed,
  ScriptControls,
} from "./recording-fields";
import { Teleprompter } from "./teleprompter";
import { describePreparation, type Preparing } from "./use-preparing";
import { useDeviceList } from "./use-recordings";
import player from "./player.module.css";
import recording from "./recording.module.css";
import styles from "./voice-dialog.module.css";

/** Everything to decide before somebody talks. */
export function VoiceSetup({
  state,
  choices,
  change,
  word,
  hasTalked,
  disabled,
  onDevices,
  onFile,
}: {
  state: VoiceState;
  choices: RecordingChoices;
  change: (changes: Partial<RecordingChoices>) => void;
  /** What the source is called. */
  word: string;
  /** So what they have said matters more now than what there is to read. */
  hasTalked: boolean;
  disabled: boolean;
  onDevices: (devices: Devices) => void;
  /** Uses what somebody has recorded elsewhere. */
  onFile: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const capture = "capture" in state ? state.capture : undefined;
  const found = useDeviceList(!!capture);
  const microphones = found.filter(({ kind }) => kind === "audioinput");
  const { devices } = choices;
  return (
    <fieldset className={`${player.side} ${styles.setup}`} disabled={disabled}>
      {capture && (
        <div>
          <DeviceField
            label="Microphone"
            value={capture.used.microphone}
            devices={microphones}
            onChange={(microphone) => onDevices({ ...devices, microphone })}
          />
          {capture.level && <MicrophoneLevel level={capture.level} />}
        </div>
      )}
      {state.stage === "opening" && (
        <p className={styles.waiting} role="status">
          <LoaderCircle size={16} className="spin" /> Waiting for your
          permission to use the microphone…
        </p>
      )}
      {state.stage === "closed" && (
        <div className={styles.missing}>
          <p className="error-text" role="alert">
            {state.problem}
          </p>
          <button
            className="button secondary compact"
            onClick={() => onDevices(devices)}
          >
            Try again
          </button>
        </div>
      )}
      <CountdownField
        seconds={choices.countdown}
        onChange={(countdown) => change({ countdown })}
      />
      <label className="check-row">
        <input
          type="checkbox"
          checked={choices.headphones}
          onChange={(event) => change({ headphones: event.target.checked })}
        />
        <span>
          I wear headphones
          <small>
            Then you hear the {word} while you talk. Without them, your
            microphone would hear it, too.
          </small>
        </span>
      </label>
      <ScriptControls
        choices={choices}
        hint="Write or paste what you want to say. It scrolls here while the clip plays."
        wasRead={hasTalked}
        change={change}
      />
      <input
        ref={input}
        className="sr-only"
        type="file"
        tabIndex={-1}
        accept={SOUND_FILES}
        aria-label="File with your voice"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onFile(file);
        }}
      />
      <button className="text-link" onClick={() => input.current?.click()}>
        Or use a file with your voice
      </button>
    </fieldset>
  );
}

/** What somebody reads while they talk, in the place of everything else. */
export function VoiceScript({
  state,
  choices: { script, speed },
  change,
}: {
  state: VoiceState;
  choices: RecordingChoices;
  change: (changes: Partial<RecordingChoices>) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // On a phone, somebody may have scrolled to where it was written.
  useEffect(() => void box.current?.scrollIntoView({ block: "nearest" }), []);
  const level = "capture" in state ? state.capture?.level : undefined;
  return (
    <div ref={box} className={`${player.side} ${styles.setup}`}>
      <div className={recording.sound}>
        <Teleprompter
          script={script}
          speed={speed}
          running={state.stage === "recording"}
        />
      </div>
      <div className={recording.meanwhile}>
        <Mic size={15} aria-hidden="true" />
        {level && <MicrophoneLevel level={level} />}
        <ReadingSpeed speed={speed} change={change} />
      </div>
    </div>
  );
}

/** One button for all of it, so that it never loses the focus. */
export function RecordButton({
  state: { stage },
  isFirst,
  disabled,
  onRecord,
  onStop,
}: {
  state: VoiceState;
  /** Nothing has been said so far, so this is what comes next. */
  isFirst: boolean;
  disabled: boolean;
  onRecord: () => void;
  onStop: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const isReady = stage === "ready";
  const isTalking = stage === "recording" || stage === "countdown";
  // The first thing that somebody wants to press, unless they are busy.
  useEffect(() => {
    if (!isReady || !isFirst) return;
    const { activeElement } = document;
    if (!activeElement?.matches("input, select, textarea, summary"))
      button.current?.focus({ preventScroll: true });
  }, [isReady, isFirst]);
  return (
    <button
      ref={button}
      className={`button ${isFirst || isTalking ? "primary" : "secondary"} ${styles.record}`}
      disabled={disabled || stage === "opening" || stage === "closed"}
      // What was said gets ready in a moment, and the focus stays here.
      aria-disabled={stage === "reading"}
      onClick={isReady ? onRecord : isTalking ? onStop : undefined}
    >
      {isTalking ? (
        <Square size={13} fill="currentColor" />
      ) : (
        <Circle size={13} fill="currentColor" />
      )}
      {isTalking ? "Stop" : "Record"}
    </button>
  );
}

/** What there is to know about the last thing that was said, or the next one. */
export function VoiceNews({
  state,
  preparing: { preparation, cancel },
  isStuck,
  hint,
}: {
  state: VoiceState;
  /** A file with a voice may have to be converted. */
  preparing: Preparing;
  /** The clip should play by now, but it does not. */
  isStuck: boolean;
  hint?: string;
}) {
  const { problem, note } = state.stage === "ready" ? state : {};
  if (state.stage === "reading")
    return (
      <p className={player.news} role="status">
        <LoaderCircle size={14} className="spin" />{" "}
        {preparation
          ? describePreparation(preparation)
          : "Getting your voice ready…"}{" "}
        {preparation && (
          <button className="text-link" onClick={cancel}>
            Cancel
          </button>
        )}
      </p>
    );
  if (isStuck || problem)
    return (
      <p className={`${player.news} error-text`} role="alert">
        {isStuck
          ? "This clip does not play. Press Stop, play it once, and record again."
          : problem}
      </p>
    );
  return (
    <p className={player.news} role={note ? "status" : undefined}>
      {note ?? hint}
    </p>
  );
}
