import { startsToListen } from "./audio-session";
import { canCombine, combine, type Combined } from "./combine-pictures";
import {
  cameraRequest,
  deviceProblem,
  isMissing,
  microphoneRequest,
  usesCamera,
  usesScreen,
  type RecordingKind,
} from "./recording";

/** What this browser can record. Phones do not share their screens. */
export function recordableKinds(): RecordingKind[] {
  // Without a secure address, browsers hide all of it.
  const media: Partial<MediaDevices> | undefined = navigator.mediaDevices;
  if (!media?.getUserMedia || typeof MediaRecorder === "undefined") return [];
  const kinds: RecordingKind[] = ["camera", "screen", "both", "voice"];
  return kinds.filter(
    (kind) =>
      !usesScreen(kind) ||
      (media.getDisplayMedia && (kind === "screen" || canCombine())),
  );
}

/** Which devices to use; absent for the ones the browser suggests. */
export type Devices = {
  camera?: string;
  microphone?: string;
  /** On a phone: towards the one who holds it, or away. */
  facing: "user" | "environment";
};
/** Instead of a microphone, for a screen that needs no voice. */
export const NO_MICROPHONE = "none";
/** Pictures and sound that arrive right now. */
export type Capture = {
  /** What gets recorded, and is shown meanwhile. */
  stream: MediaStream;
  /** How loud the microphone is, from 0 to 1. Absent without one. */
  level?: () => number;
  /** Why nobody would hear a voice, where a recording can do without. */
  silent?: string;
  /** Where the camera's picture begins next to a screen, as a share. */
  cameraAt?: number;
  /** What was turned on. Only phones say where a camera looks. */
  used: Pick<Devices, "camera" | "microphone"> & { facing?: string };
  /** Turns the camera and the microphone off. */
  close: () => void;
};

/** Newer options of Chromium that TypeScript does not know yet. */
type ScreenOptions = DisplayMediaStreamOptions & {
  selfBrowserSurface: "exclude";
  surfaceSwitching: "include";
  systemAudio: "include";
  controller?: { setFocusBehavior: (behavior: "no-focus-change") => void };
};
declare const CaptureController:
  { new (): NonNullable<ScreenOptions["controller"]> } | undefined;

/** Lets somebody choose a screen, a window or a tab. Needs a click before. */
export async function chooseScreen(): Promise<MediaStream> {
  const controller =
    typeof CaptureController === "undefined"
      ? undefined
      : new CaptureController();
  const options: ScreenOptions = {
    video: {
      width: { max: 1920 },
      height: { max: 1080 },
      frameRate: { ideal: 30, max: 30 },
    },
    audio: true,
    selfBrowserSurface: "exclude",
    surfaceSwitching: "include",
    systemAudio: "include",
    ...(controller && { controller }),
  };
  const stream = await navigator.mediaDevices.getDisplayMedia(options);
  try {
    // The recording is started here, so nobody should be taken away yet.
    controller?.setFocusBehavior("no-focus-change");
  } catch {
    // A whole screen has no focus.
  }
  return stream;
}

const HEARD_SAMPLES = 2048;
/** Quieter than this many decibels below the loudest is as good as silent. */
const SILENT = -60;

/** Turns on what somebody chose, or whatever is there if that is gone. */
async function openDevices(kind: RecordingKind, devices: Devices) {
  if (devices.microphone === NO_MICROPHONE) {
    if (kind === "screen") return new MediaStream();
    devices = { ...devices, microphone: undefined };
  }
  const ask = ({ camera, microphone, facing }: Devices) =>
    navigator.mediaDevices.getUserMedia({
      video: usesCamera(kind) && cameraRequest(camera, facing),
      audio: microphoneRequest(microphone, usesScreen(kind)),
    });
  try {
    return await ask(devices);
  } catch (error) {
    if (!(devices.camera || devices.microphone) || !isMissing(error))
      throw error;
    return ask({ facing: devices.facing });
  }
}

/**
 * Opens what a recording needs. A screen has to be chosen already, and stays
 * open for whoever has chosen it.
 */
export async function openCapture(
  kind: RecordingKind,
  devices: Devices,
  {
    screen,
    onLost,
  }: {
    screen?: MediaStream;
    /** Something was unplugged, or somebody stopped to share a screen. */
    onLost: (what: "screen" | "device") => void;
  },
): Promise<Capture> {
  let silent: string | undefined;
  const stopsToListen = startsToListen();
  const own = await openDevices(kind, devices).catch((error) => {
    // A screen can be worth recording without a voice.
    if (kind !== "screen") {
      stopsToListen();
      throw error;
    }
    silent = deviceProblem(error, kind);
    return new MediaStream();
  });
  const shared = screen?.getVideoTracks() ?? [];
  let context: AudioContext | undefined;
  let combined: Combined | undefined;
  const close = () => {
    combined?.close();
    for (const track of [...shared, ...own.getTracks()]) track.onended = null;
    for (const track of own.getTracks()) track.stop();
    void context?.close().catch(() => {});
    stopsToListen();
  };
  try {
    for (const track of shared) track.onended = () => onLost("screen");
    for (const track of own.getTracks()) track.onended = () => onLost("device");
    let sound = own.getAudioTracks();
    let picture: MediaStreamTrack[] = screen ? shared : own.getVideoTracks();
    let level: Capture["level"];
    if (sound.length) {
      context = new AudioContext();
      void context.resume().catch(() => {});
      const microphone = context.createMediaStreamSource(own);
      level = levelOf(microphone);
      if (screen?.getAudioTracks().length) {
        const both = context.createMediaStreamDestination();
        microphone.connect(both);
        context.createMediaStreamSource(screen).connect(both);
        sound = both.stream.getAudioTracks();
      }
    } else sound = screen?.getAudioTracks() ?? [];
    if (kind === "both") {
      combined = await combine(picture[0], own.getVideoTracks()[0]);
      picture = [combined.track];
    }
    const settingsOf = ([track]: MediaStreamTrack[]) => track?.getSettings();
    const camera = settingsOf(own.getVideoTracks());
    const used = {
      camera: camera?.deviceId,
      facing: camera?.facingMode,
      microphone: settingsOf(own.getAudioTracks())?.deviceId,
    };
    const stream = new MediaStream([...picture, ...sound]);
    const { layout } = combined ?? {};
    const cameraAt = layout && layout.screen / layout.width;
    return { stream, level, silent, used, cameraAt, close };
  } catch (error) {
    close();
    throw error;
  }
}

/** Measures how loud something is at the moment it is asked. */
function levelOf(source: MediaStreamAudioSourceNode) {
  const ear = source.context.createAnalyser();
  ear.fftSize = HEARD_SAMPLES;
  source.connect(ear);
  const samples = new Float32Array(HEARD_SAMPLES);
  return () => {
    ear.getFloatTimeDomainData(samples);
    let peak = 1e-6;
    for (const value of samples) peak = Math.max(peak, Math.abs(value));
    return Math.max(0, Math.min(1, 1 - (20 * Math.log10(peak)) / SILENT));
  };
}
