"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  Circle,
  LoaderCircle,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Square,
  SwitchCamera,
} from "lucide-react";
import { NO_MICROPHONE, type Capture, type Devices } from "@/lib/capture";
import { PROJECT_LIMITS } from "@/lib/project-limits";
import {
  READING_SPEED,
  readingSeconds,
  secondsThatFit,
  usesCamera,
  usesScreen,
  videoBitrate,
  VOICE_BITRATE,
  wordsIn,
  type RecordingKind,
} from "@/lib/recording";
import type { RecordingChoices } from "@/lib/recording-choices";
import type { RecordingSession, RecordingState } from "@/lib/recording-session";
import { formatTime } from "@/lib/transcript";
import { Choice, Slider } from "./controls";
import { LiveWave, MicrophoneLevel } from "./microphone-level";
import { Teleprompter } from "./teleprompter";
import {
  useDeviceList,
  useFreeSpace,
  useRecordedSeconds,
} from "./use-recordings";
import styles from "./recording.module.css";

export type LiveState = Extract<
  RecordingState,
  { stage: "opening" | "ready" | "countdown" | "recording" }
>;
type Change = (changes: Partial<RecordingChoices>) => void;

/** From the first look at yourself to the end of a recording. */
export function LiveRecording({
  session,
  state,
  choices,
  change,
}: {
  session: RecordingSession;
  state: LiveState;
  choices: RecordingChoices;
  change: Change;
}) {
  const { stage, kind } = state;
  const capture = stage === "opening" ? undefined : state.capture;
  const recording = stage === "recording";
  const paused = recording && state.paused;
  const seconds = useRecordedSeconds(session, recording);
  // Whoever shows another window cannot see a script in this one.
  const reads = !usesScreen(kind);
  const script = reads ? choices.script.trim() : "";
  const prompter = script && capture && (
    <Teleprompter
      key={stage === "ready" ? "ready" : "reading"}
      script={script}
      speed={choices.speed}
      running={recording && !paused}
    />
  );
  const overlays = (
    <>
      {recording && (
        <span
          className={`${styles.clock} ${paused ? styles.paused : ""}`}
          role="timer"
          aria-label={paused ? "Paused" : "Recording"}
        >
          {formatTime(seconds)}
        </span>
      )}
      {stage === "countdown" && (
        <span
          className={`${styles.countdown} ${script ? styles.below : ""}`}
          role="timer"
          key={state.left}
        >
          {state.left}
        </span>
      )}
    </>
  );
  function takeOther(devices: Devices) {
    change({ devices });
    void session.change(devices);
  }
  const main = {
    opening: { label: "Start recording", Icon: Circle, run: () => {} },
    ready: {
      label: "Start recording",
      Icon: Circle,
      run: () => session.record({ countdown: choices.countdown, script }),
    },
    countdown: {
      label: "Cancel",
      Icon: Square,
      run: () => session.cancelCountdown(),
    },
    recording: {
      label: "Finish",
      Icon: Square,
      run: () => {
        // The second half of a double click is no wish to stop.
        if (session.seconds() > 0.5) void session.finish();
      },
    },
  }[stage];
  return (
    <>
      {kind === "voice" ? (
        <div className={styles.sound}>
          {prompter}
          {capture?.level ? <LiveWave level={capture.level} /> : <Opening />}
          {overlays}
        </div>
      ) : (
        <LivePicture
          kind={kind}
          capture={capture}
          busy={!!script && stage !== "ready"}
        >
          {prompter}
          {overlays}
        </LivePicture>
      )}
      {stage === "ready" && state.problem && (
        <p className="error-text" role="alert">
          {state.problem}
        </p>
      )}
      {stage === "ready" ? (
        <ReadyControls
          {...{ kind, capture: state.capture, choices, change, reads }}
          onDevices={takeOther}
        />
      ) : (
        capture?.level && (
          <div className={styles.meanwhile}>
            <Mic size={15} aria-hidden="true" />
            <MicrophoneLevel level={capture.level} />
            {script && recording && (
              <ReadingSpeed speed={choices.speed} change={change} />
            )}
          </div>
        )
      )}
      <div className="dialog-footer">
        <div className={`dialog-actions ${styles.actions}`}>
          {recording ? (
            <>
              <button
                className="button secondary"
                onClick={() => void session.startOver()}
              >
                <RotateCcw size={15} /> Start over
              </button>
              <button
                className="button secondary"
                onClick={() => (paused ? session.goOn() : session.pause())}
              >
                {paused ? <Play size={15} /> : <Pause size={15} />}
                {paused ? "Go on" : "Pause"}
              </button>
            </>
          ) : (
            <button className="button secondary" onClick={session.back}>
              Back
            </button>
          )}
          {/* One button for all of it, so that it never loses the focus. */}
          <button
            key="main"
            className={`button primary ${styles.main}`}
            disabled={stage === "opening"}
            onClick={main.run}
          >
            <main.Icon size={14} fill="currentColor" /> {main.label}
          </button>
        </div>
      </div>
    </>
  );
}

const Opening = () => (
  <p className={styles.opening}>
    <LoaderCircle size={18} className="spin" /> Waiting for your permission…
  </p>
);

/** What the camera or the screen shows, with something on top of it. */
function LivePicture({
  kind,
  capture,
  busy,
  children,
}: {
  kind: RecordingKind;
  capture?: Capture;
  /** Whoever reads needs nothing else to look at. */
  busy: boolean;
  children: ReactNode;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [ratio, setRatio] = useState(16 / 9);
  const stream = capture?.stream;
  useEffect(() => {
    const element = video.current;
    if (!element || !stream) return;
    element.srcObject = stream;
    void element.play().catch(() => {});
    return () => {
      element.srcObject = null;
    };
  }, [stream]);
  // People know themselves from mirrors. The recording is not mirrored.
  const mirrored = kind === "camera" && capture?.used.facing !== "environment";
  return (
    <div
      className={styles.picture}
      style={{ "--ratio": ratio } as React.CSSProperties}
    >
      {!capture && <Opening />}
      <video
        ref={video}
        className={mirrored ? styles.mirrored : undefined}
        aria-label="What is being recorded"
        hidden={!capture}
        muted
        playsInline
        onResize={({ currentTarget: { videoWidth, videoHeight } }) =>
          videoHeight && setRatio(videoWidth / videoHeight)
        }
      />
      {kind === "camera" && capture && ratio > 1 && !busy && (
        <div className={styles.upright}>
          <span>Vertical clips show this part</span>
        </div>
      )}
      {children}
    </div>
  );
}

const COUNTDOWNS: { value: "0" | "3" | "10"; label: string }[] = [
  { value: "0", label: "Off" },
  { value: "3", label: "3 seconds" },
  { value: "10", label: "10 seconds" },
];
function ReadyControls({
  kind,
  capture,
  choices,
  change,
  reads,
  onDevices,
}: {
  kind: RecordingKind;
  capture: Capture;
  choices: RecordingChoices;
  change: Change;
  /** Somebody could read a script meanwhile. */
  reads: boolean;
  onDevices: (devices: Devices) => void;
}) {
  const { devices } = choices;
  const found = useDeviceList(true);
  const { camera, microphone, facing } = capture.used;
  const cameras = found.filter(({ kind }) => kind === "videoinput");
  const microphones = found.filter(({ kind }) => kind === "audioinput");
  const optional = kind === "screen";
  const space = useSpace(capture);
  return (
    <div className={styles.controls}>
      {usesCamera(kind) && (
        <div className={styles.device}>
          <DeviceField
            label="Camera"
            value={camera}
            devices={cameras}
            onChange={(camera) => onDevices({ ...devices, camera })}
          />
          {facing && cameras.length > 1 && (
            <button
              className="button secondary compact"
              onClick={() =>
                onDevices({
                  ...devices,
                  camera: undefined,
                  facing: facing === "environment" ? "user" : "environment",
                })
              }
            >
              <SwitchCamera size={15} /> Turn around
            </button>
          )}
        </div>
      )}
      <div className={styles.device}>
        <DeviceField
          label="Microphone"
          value={microphone ?? (optional ? NO_MICROPHONE : undefined)}
          devices={microphones}
          none={optional ? "None" : undefined}
          onChange={(microphone) => onDevices({ ...devices, microphone })}
        />
        {capture.level ? (
          <MicrophoneLevel level={capture.level} />
        ) : (
          <p className="hint">
            {capture.silent ?? "Only the sound of what you share is recorded."}
          </p>
        )}
      </div>
      {reads && <ScriptControls choices={choices} change={change} />}
      <div>
        <span className="field-label">Time to get ready</span>
        <Choice
          label="Time to get ready"
          value={`${choices.countdown}`}
          options={COUNTDOWNS}
          onChange={(value) =>
            change({
              countdown: Number(value) as RecordingChoices["countdown"],
            })
          }
        />
      </div>
      {usesScreen(kind) && (
        <p className="hint">
          Go to what you want to show once it has started. It ends when you
          press Finish here, or when you stop sharing.
        </p>
      )}
      {space !== undefined && (
        <p className="hint">
          {space < 1
            ? "This device is almost full. Free some space before you record."
            : `About ${space} ${space === 1 ? "minute fits" : "minutes fit"} on this device.`}
        </p>
      )}
    </div>
  );
}

const PLENTY_MINUTES = 60;
/** Minutes that fit on this device, if that is something to think about. */
function useSpace({ stream }: Capture): number | undefined {
  const free = useFreeSpace();
  if (free === undefined) return;
  const [picture] = stream.getVideoTracks();
  const { width = 1920, height = 1080 } = picture?.getSettings() ?? {};
  const rate = VOICE_BITRATE + (picture ? videoBitrate(width, height) : 0);
  const minutes = Math.floor(secondsThatFit(free, rate) / 60);
  return minutes < PLENTY_MINUTES ? minutes : undefined;
}

function DeviceField({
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

function ScriptControls({
  choices: { script, speed },
  change,
}: {
  choices: RecordingChoices;
  change: Change;
}) {
  const id = useId();
  // From here on, whoever opens or closes it decides.
  const [open] = useState(!!script);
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
        placeholder="Write or paste what you want to say. It scrolls near the camera while you record."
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

function ReadingSpeed({ speed, change }: { speed: number; change: Change }) {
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
