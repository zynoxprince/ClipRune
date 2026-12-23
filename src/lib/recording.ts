import { wordsOf } from "./sentences";

/** What a new recording is made from. */
export type RecordingKind = "camera" | "screen" | "both" | "voice";
export const usesCamera = (kind: RecordingKind) =>
  kind === "camera" || kind === "both";
export const usesScreen = (kind: RecordingKind) =>
  kind === "screen" || kind === "both";

/** Most machines have a chip for the first ones, which keeps them cool. */
const CAMERA_TYPES = [
  "video/mp4;codecs=avc1.64002A,mp4a.40.2",
  "video/mp4;codecs=avc1.4D402A,mp4a.40.2",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
  "video/mp4",
] as const;
/** Sharp letters, and windows that change their size while they are recorded. */
const SCREEN_TYPES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  ...CAMERA_TYPES,
] as const;
const VOICE_TYPES = [
  "audio/mp4;codecs=mp4a.40.2",
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
] as const;

/** The kind of file to make, or undefined in a browser that cannot. */
export function recordingType(
  kind: RecordingKind,
  supported: (type: string) => boolean,
): string | undefined {
  const types =
    kind === "voice"
      ? VOICE_TYPES
      : kind === "camera"
        ? CAMERA_TYPES
        : SCREEN_TYPES;
  return types.find(supported);
}
/** What such a file is called on a disk. */
export const recordingExtension = (type: string) =>
  type.startsWith("audio/mp4") ? "m4a" : type.includes("mp4") ? "mp4" : "webm";

/** A clip is encoded once more later on, so there is no point in saving. */
export const videoBitrate = (width: number, height: number) =>
  Math.round(
    Math.min(12_000_000, Math.max(2_500_000, width * height * 30 * 0.13)),
  );
export const VOICE_BITRATE = 192_000;

/**
 * As long as it is new, a recording takes its space three times: as it was
 * made, as a file in which every moment can be found, and in its project.
 */
const COPIES = 3;
export const secondsThatFit = (bytes: number, bitsPerSecond: number) =>
  Math.max(0, Math.floor((bytes * 8) / bitsPerSecond / COPIES));
/** No project takes a file that is bigger. */
export const MAX_RECORDING_BYTES = 7.8 * 1024 ** 3;

/** What to ask a camera for. Phones turn this with the way they are held. */
export const cameraRequest = (
  deviceId: string | undefined,
  facing: "user" | "environment",
): MediaTrackConstraints => ({
  width: { ideal: 1920 },
  height: { ideal: 1080 },
  frameRate: { ideal: 30 },
  ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: facing }),
});
/**
 * A voice as it is. ClipRune removes noise itself and evens out loudness, and
 * unlike the filters for calls it can take that back.
 */
export const microphoneRequest = (
  deviceId: string | undefined,
  /** Something else may come out of the speakers meanwhile. */
  besidesOthers: boolean,
): MediaTrackConstraints => ({
  channelCount: { ideal: 1 },
  autoGainControl: true,
  noiseSuppression: false,
  echoCancellation: besidesOthers,
  ...(deviceId && { deviceId: { exact: deviceId } }),
});

const nameOf = (error: unknown) => (error instanceof Error ? error.name : "");
/** There is no such device, or not anymore. */
export const isMissing = (error: unknown) =>
  ["NotFoundError", "OverconstrainedError"].includes(nameOf(error));
/** Why a camera or a microphone cannot be used, and what helps. */
export function deviceProblem(error: unknown, kind: RecordingKind): string {
  const camera = usesCamera(kind);
  const both = camera ? "camera and microphone" : "microphone";
  if (isMissing(error))
    return camera
      ? "No camera with a microphone was found. Connect one and try again, or record your screen or only your voice."
      : "No microphone was found. Connect one and try again.";
  switch (nameOf(error)) {
    case "NotAllowedError":
    case "SecurityError":
      return bySystem(error)
        ? `Your system settings keep this browser from using your ${both}. Allow it there, then try again.`
        : `ClipRune may not use your ${both} yet. Allow it next to the address of this page, then try again.`;
    case "NotReadableError":
    case "AbortError":
      return `Your ${both} could not be started. Another app may be using it. Close that one, then try again.`;
    default:
      return "This browser cannot record here. Try the latest Chrome, Edge, Firefox or Safari.";
  }
}
/** The system said no, and not somebody in front of it. */
const bySystem = (error: unknown) =>
  nameOf(error) === "NotAllowedError" &&
  /system/i.test((error as Error).message);
/** Why a screen cannot be shown, or nothing if somebody did not want to. */
export function screenProblem(error: unknown): string | undefined {
  if (bySystem(error))
    return "Your system settings keep this browser from recording your screen. Allow it there, then try again.";
  switch (nameOf(error)) {
    case "NotAllowedError":
      return;
    case "NotReadableError":
    case "AbortError":
      return "This screen could not be recorded. Try it again, or choose another window or tab.";
    default:
      return "This browser cannot record a screen here. Try the latest Chrome, Edge, Firefox or Safari on a computer.";
  }
}

/** A name fits into one line, and says what somebody talks about. */
const NAME_CHARACTERS = 60;
/** No name should end with one of these. */
const LEADS_ON =
  /\s+(a|an|and|as|at|but|by|for|from|if|in|is|of|on|or|so|that|the|to|when|with|you|your)$/i;
/** The first sentence of a script, or as much of it as makes a name. */
function firstWords(script: string): string {
  const [sentence] = script.trim().split(/(?<=[.!?…])\s|\n/);
  const whole = sentence.replace(/[.,;:]+$/, "").trim();
  if (whole.length <= NAME_CHARACTERS) return whole;
  let name = whole.slice(0, NAME_CHARACTERS).replace(/\s+\S*$/, "");
  while (LEADS_ON.test(name)) name = name.replace(LEADS_ON, "");
  return `${name.replace(/[.,;:–—-]+$/, "")}…`;
}
/** What to call it until it gets a better name. */
export function recordingName(startedAt: number, script = ""): string {
  const first = firstWords(script);
  if (first) return first;
  const when = new Date(startedAt).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `Recording, ${when}`;
}

/** How fast people read aloud. */
export const READING_SPEED = { min: 80, max: 220, usual: 140 } as const;
export const wordsIn = (script: string) => wordsOf(script).length;
export const readingSeconds = (script: string, wordsPerMinute: number) =>
  (wordsIn(script) / wordsPerMinute) * 60;
