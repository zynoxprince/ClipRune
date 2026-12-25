"use client";
import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { projectForClip } from "@/lib/appearance";
import type { Devices } from "@/lib/capture";
import { outputClock, outputDuration, sourceClock } from "@/lib/cuts";
import type { VoiceOver } from "@/lib/overdub";
import { besidesVoice } from "@/lib/talked-over";
import { describeProgress } from "@/lib/time-left";
import { formatTime } from "@/lib/transcript";
import { sourceWord, type Clip, type Project } from "@/lib/types";
import { createVoiceSession } from "@/lib/voice-session";
import { rangeOf } from "@/lib/voice-takes";
import { Dialog } from "./dialog";
import type { Drops } from "./join-list";
import { Picture, Transport, type Screen } from "./player";
import { useJob } from "./use-job";
import { useLastWarning } from "./use-last-warning";
import { usePlainPlayback } from "./use-playback";
import { usePreparing } from "./use-preparing";
import { useRecordedSeconds, useRecordingChoices } from "./use-recordings";
import { useClipSound, type VoicePreview } from "./use-voice-over";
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
import { WorkProgress } from "./work-progress";
import player from "./player.module.css";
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
  screen,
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
  screen: Screen;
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
  const { progress, failure, run, cancel } = useJob();
  const preparing = usePreparing();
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
  const working = !!progress || busy;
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

  const { playback } = screen;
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
  const box = useRef<HTMLDivElement>(null);
  const showTake = useEffectEvent(() => {
    goTo(begins);
    void box.current?.scrollIntoView({ block: "nearest" });
  });
  useEffect(() => {
    if (isRecording) return () => showTake();
  }, [isRecording]);
  const isStuck = useStuck(isRecording && !playing);
  function addFile(file: File) {
    // One after the other, and nothing while somebody talks.
    if (working || isTalking || stage === "reading") return;
    void preparing.run(({ converting }) =>
      session.addFile(file, next, converting(file)),
    );
  }
  useImperativeHandle(drops.ref, () => ([file]) => {
    if (file) addFile(file);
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
    const written = await run(async (options) => {
      const { overdubSource } = await import("@/lib/overdub-source");
      const voiceOver = { ...draft, loudness: await findOut() };
      return overdubSource(project, clip, voiceOver, media, options);
    });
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
    if (progress) cancel();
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
      : progress && `${Math.round(progress.share * 100)}% Adding your voice`,
  );
  useLastWarning(() => isTalking || working || takes.length > 0);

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
          player.work,
          ...(isTalking ? [styles.talks] : []),
          ...(isReading ? [styles.reads] : []),
          ...(hasTalked ? [styles.said] : []),
          ...(drops.hovering ? [player.hovering] : []),
        ].join(" ")}
      >
        <Picture
          project={seen}
          clip={heard.clip}
          screen={screen}
          className={`${styles.seen} ${isRecording ? styles.live : ""}`}
        >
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
        </Picture>
        <div ref={box} className={player.player}>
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
          <Transport
            playing={playing}
            time={time}
            duration={duration}
            disabled={isTalking || working}
            onToggle={toggle}
          >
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
          </Transport>
          <VoiceNews
            state={state}
            preparing={preparing}
            isStuck={isStuck}
            hint={hint}
          />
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
            onFile={addFile}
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
        {progress && (
          <WorkProgress share={progress.share}>
            <span>
              Putting your voice into the {word}… {describeProgress(progress)}
            </span>
          </WorkProgress>
        )}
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
