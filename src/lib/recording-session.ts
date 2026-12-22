import {
  chooseScreen,
  openCapture,
  type Capture,
  type Devices,
} from "./capture";
import { safeName } from "./media";
import { startRecorder, type Recorder } from "./recorder";
import {
  deviceProblem,
  MAX_RECORDING_BYTES,
  recordingExtension,
  recordingName,
  recordingType,
  screenProblem,
  usesScreen,
  videoBitrate,
  VOICE_BITRATE,
  type RecordingKind,
} from "./recording";
import {
  beginRecording,
  readRecording,
  removeRecording,
  type OpenRecording,
  type StoredRecording,
} from "./recording-store";
import { readSourceFile } from "./source-file";

/** A finished recording, to look at before it becomes a project. */
export type Take = Omit<StoredRecording, "type"> & {
  /** What a project with it could be called. */
  name: string;
  file: File;
  /** It would still be there if this tab was closed now. */
  stored: boolean;
};
/** Where somebody is on the way to a new video. */
export type RecordingState =
  | { stage: "choose"; problem?: string }
  | { stage: "opening"; kind: RecordingKind }
  | { stage: "ready"; kind: RecordingKind; capture: Capture; problem?: string }
  | {
      stage: "countdown";
      kind: RecordingKind;
      capture: Capture;
      /** Seconds until it begins. */
      left: number;
    }
  | {
      stage: "recording";
      kind: RecordingKind;
      capture: Capture;
      paused: boolean;
    }
  | { stage: "finishing" }
  | { stage: "review"; take: Take; note?: string };

/** Somebody who starts over that soon has not said anything yet. */
const FALSE_START_SECONDS = 10;
const CANNOT_RECORD =
  "This browser cannot record that. Try the latest Chrome, Edge, Firefox or Safari.";
const NOTHING = "Nothing was recorded. Try again, and let it run for a moment.";

const stop = (stream: MediaStream | undefined) =>
  stream?.getTracks().forEach((track) => track.stop());

export type RecordingSession = ReturnType<typeof createRecordingSession>;
/**
 * Leads from choosing a camera to a finished recording. Devices, permissions
 * and disks take their time, and whatever answers too late does nothing.
 */
export function createRecordingSession() {
  const listeners = new Set<() => void>();
  let state: RecordingState = { stage: "choose" };
  let screen: MediaStream | undefined;
  let capture: Capture | undefined;
  /** What is being recorded, and where it goes. */
  let running: { recorder: Recorder; recording: OpenRecording } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Another number whenever somebody goes elsewhere. */
  let visit = 0;

  const show = (next: RecordingState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  /** Turns the devices off, and returns which visit begins with that. */
  function leave({ keepScreen = false } = {}): number {
    clearTimeout(timer);
    capture?.close();
    capture = undefined;
    if (!keepScreen) {
      stop(screen);
      screen = undefined;
    }
    return ++visit;
  }

  function lost(what: "screen" | "device") {
    if (state.stage === "recording") return void finish();
    leave();
    show({
      stage: "choose",
      ...(what === "device" && {
        problem:
          "The camera or the microphone is gone. Connect it again, then choose what to record.",
      }),
    });
  }

  async function open(kind: RecordingKind, devices: Devices, own: number) {
    show({ stage: "opening", kind });
    try {
      if (usesScreen(kind) && !screen) {
        const chosen = await chooseScreen();
        if (own !== visit) return stop(chosen);
        screen = chosen;
      }
      const opened = await openCapture(kind, devices, { screen, onLost: lost });
      if (own !== visit) return opened.close();
      capture = opened;
      // Sharing can end while somebody still looks for the microphone.
      if (screen?.getVideoTracks()[0]?.readyState === "ended")
        return lost("screen");
      show({ stage: "ready", kind, capture });
    } catch (error) {
      if (own !== visit) return;
      const problem =
        usesScreen(kind) && !screen
          ? screenProblem(error)
          : deviceProblem(error, kind);
      leave();
      show({ stage: "choose", problem });
    }
  }

  function begin(kind: RecordingKind, capture: Capture, script?: string) {
    const type = recordingType(kind, (type) =>
      MediaRecorder.isTypeSupported(type),
    );
    if (!type)
      return show({ stage: "ready", kind, capture, problem: CANNOT_RECORD });
    const [picture] = capture.stream.getVideoTracks();
    const { width = 1920, height = 1080 } = picture?.getSettings() ?? {};
    const { cameraAt } = capture;
    const recording = beginRecording(
      {
        kind,
        type,
        ...(script?.trim() && { script }),
        ...(cameraAt && { cameraAt }),
      },
      Date.now(),
    );
    try {
      const recorder = startRecorder(capture.stream, {
        type,
        ...(picture && { videoBitsPerSecond: videoBitrate(width, height) }),
        audioBitsPerSecond: VOICE_BITRATE,
        onPart(part) {
          recording.add(part, recorder.seconds());
          if (recording.bytes() > MAX_RECORDING_BYTES)
            void finish("It ended here, because a project cannot hold more.");
        },
        onEnd() {
          if (running?.recorder === recorder) void finish();
        },
      });
      running = { recorder, recording };
      show({ stage: "recording", kind, capture, paused: false });
    } catch {
      void recording.remove();
      show({ stage: "ready", kind, capture, problem: CANNOT_RECORD });
    }
  }

  async function finish(note?: string) {
    if (!running) return;
    const { recorder, recording } = running;
    running = undefined;
    show({ stage: "finishing" });
    await recorder.stop();
    const own = leave();
    const { about } = recording;
    const raw = await recording.read();
    const stored = recording.isStored();
    await recording.leave();
    await review(raw, { ...about, seconds: recorder.seconds() }, own, {
      stored,
      note,
    });
  }

  /** Shows it in a file that can be played from anywhere. */
  async function review(
    raw: Blob,
    { type, ...about }: StoredRecording,
    own: number,
    { stored, note }: { stored: boolean; note?: string },
  ) {
    if (!raw.size) {
      await removeRecording(about.id).catch(() => {});
      if (own === visit) show({ stage: "choose", problem: NOTHING });
      return;
    }
    const name = recordingName(about.startedAt, about.script);
    const fileName = `${safeName(name)}.${recordingExtension(type)}`;
    const take = (media: Blob, seconds: number): Take => ({
      ...about,
      name,
      seconds,
      stored,
      file: new File([media], fileName, { type: media.type || type }),
    });
    const next: RecordingState = await readSourceFile(raw).then(
      ({ media, duration }) => ({
        stage: "review",
        take: take(media, duration),
        note,
      }),
      () => ({
        stage: "review",
        take: take(raw, about.seconds),
        note: "This recording may be damaged. Save the file before you delete it.",
      }),
    );
    if (own === visit) show(next);
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    state: () => state,
    /** Seconds that are recorded so far, without breaks. */
    seconds: () => running?.recorder.seconds() ?? 0,
    /** Whether something would be lost with this tab. */
    isAtRisk: () =>
      !!running || (state.stage === "review" && !state.take.stored),

    /** Turns on what this needs. A screen can only be chosen after a click. */
    choose: (kind: RecordingKind, devices: Devices) =>
      open(kind, devices, leave()),
    /** Goes on with another camera or microphone. */
    async change(devices: Devices) {
      if (state.stage === "ready")
        await open(state.kind, devices, leave({ keepScreen: true }));
    },
    /** Back to where somebody chooses what to record. */
    back() {
      if (running) return;
      leave();
      show({ stage: "choose" });
    },

    record({
      countdown,
      script,
    }: {
      /** Seconds to get ready. */
      countdown: number;
      script?: string;
    }) {
      if (state.stage !== "ready") return;
      const { kind, capture } = state;
      const count = (left: number) => {
        if (left <= 0) return begin(kind, capture, script);
        show({ stage: "countdown", kind, capture, left });
        timer = setTimeout(count, 1000, left - 1);
      };
      count(countdown);
    },
    cancelCountdown() {
      if (state.stage !== "countdown") return;
      clearTimeout(timer);
      const { kind, capture } = state;
      show({ stage: "ready", kind, capture });
    },
    pause() {
      if (state.stage !== "recording" || state.paused) return;
      running?.recorder.pause();
      show({ ...state, paused: true });
    },
    goOn() {
      if (state.stage !== "recording" || !state.paused) return;
      running?.recorder.resume();
      show({ ...state, paused: false });
    },
    finish: () => finish(),
    /** Gets ready again. What was recorded is kept, unless it is nothing. */
    async startOver() {
      if (state.stage !== "recording" || !running) return;
      const { kind, capture } = state;
      const { recorder, recording } = running;
      running = undefined;
      show({ stage: "ready", kind, capture });
      await recorder.stop();
      await (recorder.seconds() < FALSE_START_SECONDS
        ? recording.remove()
        : recording.leave());
    },

    /** Shows one that was recorded before. */
    async look(recording: StoredRecording) {
      if (running) return;
      const own = leave();
      show({ stage: "finishing" });
      try {
        const raw = await readRecording(recording);
        await review(raw, recording, own, { stored: true });
      } catch {
        if (own === visit)
          show({
            stage: "choose",
            problem: "This recording could not be read from this device.",
          });
      }
    },
    /** Nobody needs the one that is shown any longer. */
    async remove() {
      if (state.stage !== "review") return;
      const { id } = state.take;
      leave();
      show({ stage: "choose" });
      await removeRecording(id).catch(() => {});
    },
    /** Turns everything off. What was recorded stays for another time. */
    async close() {
      const ending = running;
      running = undefined;
      // Its last piece only arrives while the devices are on.
      await ending?.recorder.stop();
      leave();
      state = { stage: "choose" };
      await ending?.recording.leave();
    },
  };
}
