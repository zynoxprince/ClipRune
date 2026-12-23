"use client";
import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { Pause, Play } from "lucide-react";
import { projectForClip } from "@/lib/appearance";
import type { Devices } from "@/lib/capture";
import { outputClock, outputDuration, sourceClock } from "@/lib/cuts";
import type { VoiceOver } from "@/lib/overdub";
import { besidesVoice } from "@/lib/talked-over";
import { formatTime } from "@/lib/transcript";
import { ASPECTS, sourceWord, type Clip, type Project } from "@/lib/types";
import { createVoiceSession } from "@/lib/voice-session";
import { rangeOf } from "@/lib/voice-takes";
import { Dialog } from "./dialog";
import type { Drops } from "./join-list";
import { Preview } from "./preview";
import type { Playback } from "./use-playback";
import { useRecordedSeconds, useRecordingChoices } from "./use-recordings";
import { useClipSound, useOverdub, type VoicePreview } from "./use-voice-over";
import { useWakeLock } from "./use-wake-lock";
import { useWorkTitle } from "./use-work-title";
import { VoiceResults, type VoiceSettings } from "./voice-results";
import {
  RecordButton,
  VoiceNews,
  VoiceScript,
  VoiceSetup,
} from "./voice-setup";
import { VoiceStrip } from "./voice-strip";
import recording from "./recording.module.css";
import styles from "./voice-dialog.module.css";

const USUAL: VoiceSettings = {
  ...{ own: "quieter", left: 20, volume: 100 },
  clean: true,
};
/** So close to the end of a clip, there is nothing left to talk about. */
const LEAST_SECONDS = 0.5;
/** A clip that has not begun to play by then does not do that anymore. */
const PATIENCE_MS = 2_500;

/** Talks over a clip while it plays, and makes that a part of the video. */
export function VoiceDialog({
  project,
  clip,
  media,
  voice,
  playback,
  videoRef,
  mediaFrame,
  drops,
  busy,
  onTalking,
  onAdd,
  onClose,
}: {
  project: Project;
  clip: Clip;
  media: Blob;
  voice: VoicePreview;
  playback: Playback;
  videoRef: RefObject<HTMLVideoElement | null>;
  mediaFrame: number;
  drops: Drops;
  /** The project is on its way to have it. */
  busy: boolean;
  /** Nothing else should keep this device busy meanwhile. */
  onTalking: (talking: boolean) => void;
  /** Resolves to whether the project has it now. Rejects if there is no room. */
  onAdd: (voiceOver: VoiceOver, written: Blob) => Promise<boolean>;
  onClose: () => void;
}) {
  const [session] = useState(createVoiceSession);
  const { subscribe } = session;
  const state = useSyncExternalStore(subscribe, session.state, session.state);
  const takes = useSyncExternalStore(subscribe, session.takes, session.takes);
  const [choices, change] = useRecordingChoices();
  const [settings, setSettings] = useState(USUAL);
  const { share, failure, write, cancel } = useOverdub();
  const [problem, setProblem] = useState("");
  /** Somebody was told that they leave without their voice in the video. */
  const [leaving, setLeaving] = useState(false);
  /** Where the last recording began, in seconds of the finished clip. */
  const [begins, setBegins] = useState(0);
  const { stage } = state;
  const isRecording = stage === "recording";
  const isTalking = isRecording || stage === "countdown";
  /** What was said is in the list, or about to be. */
  const hasTalked = takes.length > 0 || stage === "reading";
  const working = share !== undefined || busy;
  const seconds = useRecordedSeconds(session, isRecording);
  const word = sourceWord(project);

  // The microphone is on for as long as this is open.
  const turnOn = useEffectEvent(() => void session.open(choices.devices));
  useEffect(() => {
    turnOn();
    return () => void session.close();
  }, [session]);
  const { sound, loudness, findOut } = useClipSound(
    project,
    clip,
    media,
    isTalking,
  );
  const draft = useMemo<VoiceOver | undefined>(() => {
    if (!takes.length) return;
    const { clean, ...wanted } = settings;
    return {
      ...wanted,
      loudness,
      takes: takes.map(({ recorded, quieted, ...take }) => ({
        ...take,
        samples: clean ? quieted : recorded,
      })),
    };
  }, [takes, settings, loudness]);
  const { heard, setDraft, watch } = voice;
  // Nobody can say something while they listen to what they have said before.
  const listenedTo = isTalking ? undefined : draft;
  useEffect(() => setDraft(listenedTo), [setDraft, listenedTo]);
  useEffect(() => () => setDraft(undefined), [setDraft]);
  useEffect(() => {
    watch(session.saw);
    return () => watch(undefined);
  }, [watch, session]);
  useEffect(() => {
    onTalking(isTalking);
    return () => onTalking(false);
  }, [onTalking, isTalking]);

  const { playing, seek, stop, toggle, playFrom, setMuted } = playback;
  const { duration, clipTime, sourceTime } = useMemo(
    () => ({
      duration: outputDuration(clip),
      clipTime: outputClock(clip),
      sourceTime: sourceClock(clip),
    }),
    [clip],
  );
  const time = Math.min(duration, clipTime(playback.time));
  /** Where a voice begins that comes next. */
  const next = time > duration - LEAST_SECONDS ? 0 : time;
  const goTo = (time: number) => seek(sourceTime(time));
  usePlainPlayback(playback, isTalking && !choices.headphones);
  // A clip that is over ends the recording as well.
  const hasPlayed = useRef(false);
  useEffect(() => {
    if (!isRecording) hasPlayed.current = false;
    else if (playing) hasPlayed.current = true;
    else if (hasPlayed.current) session.ended();
  }, [isRecording, playing, session]);
  // Then it is what somebody wants to listen to.
  const player = useRef<HTMLDivElement>(null);
  const showTake = useEffectEvent(() => {
    goTo(begins);
    void player.current?.scrollIntoView({ block: "nearest" });
  });
  useEffect(() => {
    if (isRecording) return () => showTake();
  }, [isRecording]);
  const isStuck = useStuck(isRecording && !playing);
  useImperativeHandle(drops.ref, () => ([file]) => {
    if (file && !working) void session.addFile(file, next);
  });

  const seen = useMemo(
    () => projectForClip(heard.project ?? project, heard.clip),
    [heard.project, heard.clip, project],
  );

  function record() {
    setBegins(next);
    setLeaving(false);
    goTo(next);
    // Microphones hear a video that is heard, so it is silent before it plays.
    flushSync(() => setMuted(!choices.headphones));
    session.record({
      countdown: choices.countdown,
      begins: next,
      play: () => playFrom(sourceTime(next)),
    });
  }
  function takeOther(devices: Devices) {
    change({ devices });
    void session.open(devices);
  }
  async function add() {
    if (!draft) return;
    stop();
    setProblem("");
    const ready = findOut().then((loudness) => ({ ...draft, loudness }));
    const written = await write(project, clip, media, ready);
    if (!written) return;
    try {
      if (!(await onAdd(draft, written))) return;
      // The video has it now, so it does not have to stay anywhere else.
      void session.forget();
      onClose();
    } catch (error) {
      setProblem((error as Error).message);
    }
  }
  /** What was said is worth another thought before somebody leaves. */
  function close() {
    if (share !== undefined) cancel();
    else if (isRecording) void session.finish();
    else if (stage === "countdown") session.cancelCountdown();
    else if (busy) return;
    else if (hasTalked && !leaving) setLeaving(true);
    else onClose();
  }
  useWakeLock(isTalking || working);
  useWorkTitle(
    isRecording
      ? `● ${formatTime(seconds)} Recording`
      : share !== undefined
        ? `${Math.round(share * 100)}% Adding your voice`
        : undefined,
  );
  useLastWarning(isTalking || working || takes.length > 0);

  const isReading = isTalking && !!choices.script.trim();
  const hint = drops.hovering
    ? "Drop a file with your voice here. It begins at the playhead."
    : isTalking
      ? choices.headphones
        ? "Your microphone only hears you, as long as you wear headphones."
        : `The ${word} is silent while you talk, so that your microphone only hears you.`
      : takes.length
        ? "Drag what you said to where it belongs, or move the playhead and go on."
        : "Your voice begins at the playhead. It ends with the clip, or when you press Stop.";
  const trouble = failure || problem;
  return (
    <Dialog title="Record a voice-over" wide onClose={close}>
      <div
        className={[
          styles.work,
          ...(isTalking ? [styles.talks] : []),
          ...(isReading ? [styles.reads] : []),
          ...(hasTalked ? [styles.said] : []),
          ...(drops.hovering ? [styles.hovering] : []),
        ].join(" ")}
      >
        <div
          className={`${styles.picture} ${isRecording ? styles.live : ""}`}
          style={{ "--ratio": ASPECTS[seen.aspect] } as CSSProperties}
        >
          <Preview
            project={seen}
            clip={heard.clip}
            time={playback.time}
            videoRef={videoRef}
            playing={playing}
            speed={playback.speed}
            mediaFrame={mediaFrame}
          />
          {isRecording && (
            <span
              className={recording.clock}
              role="timer"
              aria-label="Recording"
            >
              {formatTime(seconds)}
            </span>
          )}
          {stage === "countdown" && (
            <span
              className={`${recording.countdown} ${styles.countdown}`}
              role="timer"
              key={state.left}
            >
              {state.left}
            </span>
          )}
        </div>
        <div ref={player} className={styles.player}>
          <VoiceStrip
            duration={duration}
            sound={sound}
            voiceOver={draft}
            time={time}
            recordsFrom={isRecording ? begins : undefined}
            resting={isTalking || working}
            onSeek={goTo}
            onMove={(id, time) => session.move(id, time, duration)}
          />
          <div className={styles.transport}>
            <button
              className={`icon-button ${styles.play}`}
              aria-label={playing ? "Pause" : "Play"}
              disabled={isTalking || working}
              onClick={toggle}
            >
              {playing ? (
                <Pause size={18} fill="currentColor" />
              ) : (
                <Play size={18} fill="currentColor" />
              )}
            </button>
            <span className={styles.time}>
              {formatTime(time, true)}{" "}
              <span>/ {formatTime(duration, true)}</span>
            </span>
            <RecordButton
              state={state}
              isFirst={!takes.length}
              disabled={working}
              onRecord={record}
              onStop={() => {
                if (!isRecording) session.cancelCountdown();
                // The second half of a double click is no wish to stop.
                else if (session.seconds() > 0.5) void session.finish();
              }}
            />
          </div>
          <VoiceNews state={state} isStuck={isStuck} hint={hint} />
        </div>
        {isReading ? (
          <VoiceScript state={state} choices={choices} change={change} />
        ) : (
          <VoiceSetup
            state={state}
            choices={choices}
            change={change}
            hasTalked={hasTalked}
            disabled={isTalking || working}
            word={word}
            onDevices={takeOther}
            onFile={(file) => void session.addFile(file, next)}
          />
        )}
        <VoiceResults
          session={session}
          takes={takes}
          settings={settings}
          disabled={isTalking || working}
          word={word}
          note={draft && besidesVoice(project, clip, draft)}
          onSettings={(changes) => setSettings({ ...settings, ...changes })}
          onHear={(take) => playFrom(sourceTime(rangeOf(take)[0]))}
          onMove={(take) => session.move(take.id, time, duration)}
        />
      </div>
      <div className="dialog-footer">
        {trouble && (
          <p className="error-text" role="alert">
            {trouble}
          </p>
        )}
        {share !== undefined && <Progress share={share} word={word} />}
        {leaving && !working ? (
          <>
            <p role="alert">
              Your voice is not in the {word} yet.
              {session.stays() &&
                " What you recorded stays with your recordings, where you can save it as a file."}
            </p>
            <div className="dialog-actions">
              <button className="button secondary" onClick={onClose}>
                Close without it
              </button>
              <button
                className="button primary"
                onClick={() => setLeaving(false)}
              >
                Go on here
              </button>
            </div>
          </>
        ) : (
          <div className="dialog-actions">
            <button
              className="button secondary"
              disabled={busy}
              onClick={close}
            >
              Cancel
            </button>
            <button
              className="button primary"
              disabled={!draft || isTalking || working || stage === "reading"}
              onClick={() => void add()}
            >
              {busy ? "Saving it on this device…" : `Add to the ${word}`}
            </button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** Plays a clip once and as it is meant to be, and then goes back to before. */
function usePlainPlayback(
  { muted, speed, loop, setMuted, setSpeed, setLoop }: Playback,
  /** Somebody talks who should not be heard together with it. */
  isSilent: boolean,
) {
  const [before] = useState({ muted, speed, loop });
  useEffect(() => {
    setSpeed(1);
    setLoop(false);
    return () => {
      setSpeed(before.speed);
      setLoop(before.loop);
      setMuted(before.muted);
    };
  }, [before, setSpeed, setLoop, setMuted]);
  useEffect(() => setMuted(isSilent), [isSilent, setMuted]);
}

/** Whether something takes longer than anybody would wait for it. */
function useStuck(isWaiting: boolean): boolean {
  const [isStuck, setStuck] = useState(false);
  useEffect(() => {
    if (!isWaiting) return;
    const timer = setTimeout(() => setStuck(true), PATIENCE_MS);
    return () => {
      clearTimeout(timer);
      setStuck(false);
    };
  }, [isWaiting]);
  return isStuck;
}

/** Browsers ask whether somebody really wants to leave. */
function useLastWarning(isAtRisk: boolean) {
  useEffect(() => {
    if (!isAtRisk) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [isAtRisk]);
}

function Progress({ share, word }: { share: number; word: string }) {
  const percent = `${Math.round(share * 100)}%`;
  return (
    <div className="export-progress" role="status">
      <div className="progress-track">
        <div style={{ width: percent }} />
      </div>
      <div>
        <span>
          Putting your voice into the {word}… {percent}
        </span>
      </div>
    </div>
  );
}
