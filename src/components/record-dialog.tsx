"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { LoaderCircle } from "lucide-react";
import { tellOutside } from "@/lib/done-notice";
import {
  createRecordingSession,
  type RecordingSession,
  type Take,
} from "@/lib/recording-session";
import type { RecordingKind } from "@/lib/recording";
import type { StoredRecording } from "@/lib/recording-store";
import { formatTime } from "@/lib/transcript";
import { Dialog } from "./dialog";
import { LiveRecording } from "./recording-live";
import { RecordingReview } from "./recording-review";
import { RecordingSetup, UnusedRecordings } from "./recording-setup";
import {
  useRecordedSeconds,
  useRecordingChoices,
  useUnusedRecordings,
} from "./use-recordings";
import { useWakeLock } from "./use-wake-lock";
import { useWorkTitle } from "./use-work-title";

/** Records something new: a camera, a screen, both, or only a voice. */
export function RecordDialog({
  busy,
  onUse,
  onClose,
}: {
  /** A project is being made. */
  busy: boolean;
  /** Makes a project of a recording, and lets it switch between its views. */
  onUse: (take: Take, options: { views: boolean }) => void;
  onClose: () => void;
}) {
  const [session] = useState(createRecordingSession);
  const state = useSyncExternalStore(
    session.subscribe,
    session.state,
    session.state,
  );
  useEffect(() => () => void session.close(), [session]);
  const [choices, change] = useRecordingChoices();
  const unused = useUnusedRecordings();
  const { stage } = state;
  const shown = stage === "review" ? state.take.id : undefined;
  /** The recording that somebody knows will be lost. */
  const [warned, setWarned] = useState<string>();
  const recording = stage === "recording";
  useWakeLock(recording || stage === "countdown");
  useRecordingTitle(session, recording, recording && state.paused);
  useLastWarning(session);
  useNews(stage);
  /** Goes on, unless that would lose a recording nobody was warned about. */
  function leave(next: () => void) {
    if (busy) return;
    if (session.isAtRisk() && warned !== shown) setWarned(shown);
    else next();
  }
  /** What was recorded is worth another look before it is gone. */
  function close() {
    if (recording) void session.finish();
    else if (stage === "countdown") session.cancelCountdown();
    else if (stage !== "finishing") leave(onClose);
  }
  const choose = (kind: RecordingKind) =>
    leave(() => void session.choose(kind, choices.devices));
  const look = (recording: StoredRecording) =>
    leave(() => void session.look(recording));
  return (
    <Dialog title="Record something new" wide onClose={close}>
      {stage === "choose" ? (
        <>
          <RecordingSetup problem={state.problem} onChoose={choose} />
          <UnusedRecordings recordings={unused} onLook={look} />
        </>
      ) : stage === "finishing" ? (
        <p className="muted" role="status">
          <LoaderCircle size={16} className="spin" /> Getting your recording
          ready…
        </p>
      ) : stage === "review" ? (
        <>
          <RecordingReview
            key={state.take.id}
            take={state.take}
            note={
              warned === shown
                ? "This recording is gone once you leave it. Save the file first, or do the same again to go on without it."
                : state.note
            }
            busy={busy}
            switching={choices.views}
            onSwitching={(views) => change({ views })}
            onUse={() => onUse(state.take, choices)}
            onAgain={() => choose(state.take.kind)}
            onRemove={() => void session.remove()}
          />
          <UnusedRecordings
            recordings={unused.filter(({ id }) => id !== shown)}
            onLook={look}
          />
        </>
      ) : (
        <LiveRecording {...{ session, state, choices, change }} />
      )}
    </Dialog>
  );
}

/** Tells in the tab's title how long it is, for whoever shows another one. */
function useRecordingTitle(
  session: RecordingSession,
  recording: boolean,
  paused: boolean,
) {
  const seconds = useRecordedSeconds(session, recording);
  useWorkTitle(
    recording
      ? `${paused ? "❚❚" : "●"} ${formatTime(seconds)} ${paused ? "Paused" : "Recording"}`
      : undefined,
  );
}

/** Browsers ask whether somebody really wants to leave. */
function useLastWarning(session: RecordingSession) {
  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => {
      if (session.isAtRisk()) event.preventDefault();
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [session]);
}

/** Whoever stopped to share their screen may still be somewhere else. */
function useNews(stage: string) {
  const before = useRef(stage);
  useEffect(() => {
    if (before.current === "finishing" && stage === "review")
      tellOutside("Your recording is ready", "Have a look at it in ClipRune.");
    before.current = stage;
  }, [stage]);
}
