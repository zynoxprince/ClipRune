import {
  openCapture,
  recordableKinds,
  type Capture,
  type Devices,
} from "./capture";
import { NoAudioError } from "./no-audio-error";
import { startRecorder, type Recorder } from "./recorder";
import { deviceProblem, recordingType, VOICE_BITRATE } from "./recording";
import { beginRecording, type OpenRecording } from "./recording-store";
import type { Converting } from "./source-file";
import type { ReadTake } from "./take-sound";
import { uid } from "./types";
import { tabIsHidden } from "./visible-tab";
import { beginAt, createClock } from "./voice-takes";

/** Where somebody is on the way to a take. */
export type VoiceState =
  | { stage: "opening" }
  /** There is no microphone, or none that may be used. */
  | { stage: "closed"; problem: string }
  | { stage: "ready"; capture: Capture; problem?: string; note?: string }
  | {
      stage: "countdown";
      capture: Capture;
      /** Seconds until it begins. */
      left: number;
    }
  | { stage: "recording"; capture: Capture }
  /** Something that was said gets ready to be heard. */
  | { stage: "reading"; capture?: Capture };

/** The last word can take a moment longer than the clip. */
const TAIL_MS = 800;
/** Takes stay in memory, which phones do not have much of. */
const LONGEST_MINUTES = 10;
const CANNOT_RECORD =
  "This browser cannot record that. Choose a file with your voice instead.";
const GONE =
  "The microphone is gone. Connect it again, or choose a file with your voice.";
const UNREADABLE =
  "This take could not be read. It is kept with your recordings, where you can save it as a file.";

export type VoiceSession = ReturnType<typeof createVoiceSession>;
/**
 * Records what somebody says while a clip plays. The microphone stays on from
 * one take to the next, and every take is stored while it is made.
 */
export function createVoiceSession() {
  const listeners = new Set<() => void>();
  let state: VoiceState = { stage: "opening" };
  /** Somebody may still have to allow it. */
  let isOpening = true;
  let capture: Capture | undefined;
  /** Seconds until a recording begins. */
  let left = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** What is being recorded, and where it goes. */
  let running:
    | {
        recorder: Recorder;
        recording: OpenRecording;
        clock: ReturnType<typeof createClock>;
        begins: number;
        capture: Capture;
      }
    | undefined;
  let isReading = false;
  /** Why there is no microphone, once there is none. */
  let missing = GONE;
  /** What came of the last thing that somebody did. */
  let news: { problem?: string; note?: string } = {};
  /** Another number whenever other devices are wanted, or none. */
  let visit = 0;
  /** Another number whenever nobody is interested any longer. */
  let life = 0;

  let takes: readonly ReadTake[] = [];
  /** The last one that was taken out, and where it was in the list. */
  let removed: { take: ReadTake; index: number } | undefined;
  /** Where those are stored that were made here. */
  const recordings = new Map<string, OpenRecording>();
  let made = 0;
  /** What was taken out is gone as soon as nobody can have it back. */
  function letGo() {
    if (!removed) return;
    const { id } = removed.take;
    removed = undefined;
    void recordings.get(id)?.remove();
    recordings.delete(id);
  }

  function currentState(): VoiceState {
    if (running) return { stage: "recording", capture: running.capture };
    if (isReading) return { stage: "reading", capture };
    if (isOpening) return { stage: "opening" };
    if (!capture) return { stage: "closed", problem: news.problem ?? missing };
    return left
      ? { stage: "countdown", capture, left }
      : { stage: "ready", capture, ...news };
  }
  const update = () => {
    state = currentState();
    for (const listener of listeners) listener();
  };
  const stopCounting = () => {
    clearTimeout(timer);
    left = 0;
  };
  /** Turns the microphone off, and returns which visit begins with that. */
  function leave(): number {
    if (!running) stopCounting();
    capture?.close();
    capture = undefined;
    return ++visit;
  }

  async function open(devices: Devices) {
    const own = leave();
    isOpening = true;
    news = {};
    update();
    try {
      if (!recordableKinds().includes("voice"))
        throw new DOMException("", "NotSupportedError");
      const opened = await openCapture("voice", devices, { onLost: lost });
      if (own !== visit) return opened.close();
      capture = opened;
    } catch (error) {
      if (own !== visit) return;
      missing = deviceProblem(error, "voice");
    }
    isOpening = false;
    update();
  }
  function lost() {
    // What was said until then is good, and its last piece still has to come.
    if (running) return void finish();
    leave();
    missing = GONE;
    update();
  }

  function begin(capture: Capture, begins: number, play: () => void) {
    stopCounting();
    const type = recordingType("voice", (type) =>
      MediaRecorder.isTypeSupported(type),
    );
    const cannot = () => {
      news = { problem: CANNOT_RECORD };
      update();
    };
    if (!type) return cannot();
    const recording = beginRecording({ kind: "voice", type }, Date.now());
    try {
      const recorder = startRecorder(capture.stream, {
        type,
        audioBitsPerSecond: VOICE_BITRATE,
        onPart(part) {
          recording.add(part, recorder.seconds());
          if (recorder.seconds() > LONGEST_MINUTES * 60)
            void finish(
              `It ended here, because a take can be up to ${LONGEST_MINUTES} minutes long. Go on with another one.`,
            );
        },
        onEnd() {
          if (running?.recorder === recorder) void finish();
        },
      });
      const clock = createClock(begins);
      running = { recorder, recording, clock, begins, capture };
    } catch {
      void recording.remove();
      return cannot();
    }
    document.addEventListener("visibilitychange", hidden);
    news = {};
    update();
    play();
  }
  /** Nobody can talk about a clip that they do not see. */
  function hidden() {
    if (tabIsHidden()) void finish("It ended when you left this tab.");
  }
  /** What is being recorded is only a matter of whoever calls this. */
  function takeOver() {
    const ending = running;
    running = undefined;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", hidden);
    return ending;
  }

  /** Something that was said gets ready, unless nobody wants it anymore. */
  async function read(work: () => Promise<{ problem?: string } | void>) {
    const own = life;
    isReading = true;
    news = {};
    update();
    const result = await work();
    if (own !== life) return;
    isReading = false;
    news = { ...news, ...result };
    update();
  }
  async function finish(note?: string) {
    const ending = takeOver();
    if (!ending) return;
    const { recorder, recording, clock, begins } = ending;
    const own = life;
    await read(async () => {
      await recorder.stop();
      const [track] = ending.capture.stream.getAudioTracks();
      if (track?.readyState === "ended" && capture === ending.capture) {
        leave();
        missing = GONE;
      }
      try {
        const { readTake } = await import("./take-sound");
        const { id } = recording.about;
        const take = await readTake(await recording.read(), {
          ...{ id, begins, at: clock.at },
          name: `Take ${++made}`,
        });
        if (own !== life) return recording.leave();
        recordings.set(id, recording);
        takes = [...takes, take];
        return { note };
      } catch (error) {
        const isSilent = error instanceof NoAudioError;
        await (isSilent ? recording.remove() : recording.leave());
        return { note, problem: isSilent ? error.message : UNREADABLE };
      }
    });
  }

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    state: () => state,
    /** Everything that was said so far. The last one is heard over others. */
    takes: () => takes,
    /** What was taken out last, as long as somebody can have it back. */
    removed: () => removed?.take,
    /** Whether some of it stays on this device if somebody leaves. */
    stays: () => takes.some(({ id }) => recordings.has(id)),
    /** Seconds that are recorded so far. */
    seconds: () => running?.recorder.seconds() ?? 0,

    /** Turns a microphone on, also instead of another one. */
    async open(devices: Devices) {
      if (!running) await open(devices);
    },
    record({
      countdown,
      begins,
      play,
    }: {
      /** Seconds to get ready. */
      countdown: number;
      /** Where in the clip it begins, in seconds. */
      begins: number;
      /** The clip has to play from there on. */
      play: () => void;
    }) {
      if (state.stage !== "ready") return;
      const { capture } = state;
      const count = () => {
        if (left <= 0) return begin(capture, begins, play);
        update();
        timer = setTimeout(() => {
          left--;
          count();
        }, 1000);
      };
      left = countdown;
      count();
    },
    cancelCountdown() {
      if (state.stage !== "countdown") return;
      stopCounting();
      update();
    },
    /** Tells which moment of the clip is seen right now. */
    saw(clip: number) {
      running?.clock.saw(running.recorder.seconds(), clip);
    },
    /** The clip is over. Whoever still talks may finish. */
    ended() {
      if (!running) return;
      clearTimeout(timer);
      timer = setTimeout(() => void finish(), TAIL_MS);
    },
    finish: () => finish(),

    /** Lets a file be heard that somebody has recorded elsewhere. */
    async addFile(file: File, begins: number, converting: Converting) {
      if (!["opening", "closed", "ready"].includes(state.stage)) return;
      const own = life;
      await read(async () => {
        try {
          const { readVoiceFile } = await import("./take-sound");
          const chosen = { id: uid(), begins, converting };
          const take = await readVoiceFile(file, chosen);
          if (own === life) takes = [...takes, take];
        } catch (error) {
          // Whoever has called it off knows why it is not there.
          if (converting.signal.aborted) return;
          return { problem: (error as Error).message };
        }
      });
    },
    /** Lets a take begin at another moment of a clip that is so long. */
    move(id: string, time: number, duration: number) {
      takes = takes.map((take) =>
        take.id === id ? beginAt(take, time, duration) : take,
      );
      update();
    },
    remove(id: string) {
      const index = takes.findIndex((take) => take.id === id);
      if (index < 0) return;
      letGo();
      removed = { take: takes[index], index };
      takes = takes.toSpliced(index, 1);
      update();
    },
    bringBack() {
      if (!removed) return;
      const { take, index } = removed;
      removed = undefined;
      takes = takes.toSpliced(index, 0, take);
      update();
    },
    /** They are a part of the video now, or nobody wants them. */
    async forget() {
      const stored = [...recordings.values()];
      recordings.clear();
      removed = undefined;
      takes = [];
      update();
      await Promise.all(stored.map((recording) => recording.remove()));
    },
    /**
     * Turns the microphone off. What was said and not forgotten stays with the
     * recordings that are in no project yet.
     */
    async close() {
      const ending = takeOver();
      letGo();
      const stored = [...recordings.values()];
      const own = capture;
      life++;
      visit++;
      stopCounting();
      capture = undefined;
      isReading = false;
      isOpening = true;
      recordings.clear();
      takes = [];
      state = currentState();
      // Its last piece only arrives while the microphone is on.
      await ending?.recorder.stop();
      own?.close();
      if (ending) stored.push(ending.recording);
      await Promise.all(stored.map((recording) => recording.leave()));
    },
  };
}
