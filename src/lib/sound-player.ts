import type { LoadedSound } from "./mix-audio";
import {
  bufferOf,
  createSoundStage,
  hush,
  type Played,
  type SoundStage,
  type StagedMix,
} from "./sound-stage";

export type SoundPlayer = ReturnType<typeof createSoundPlayer>;

/** Browsers can leave a context waiting until somebody clicks again. */
const STARTS_WITHIN_MS = 1000;
const started = (context: AudioContext) =>
  Promise.race([
    context.resume(),
    new Promise((resolve) => setTimeout(resolve, STARTS_WITHIN_MS)),
  ]);

/**
 * Lets a video sound like its export while it plays. Without a mix the video
 * is left alone; its sound only takes this way once there is something to
 * change, and then for as long as the element exists.
 */
export function createSoundPlayer() {
  let context: AudioContext | undefined;
  let attached:
    | { video?: HTMLVideoElement; stage: SoundStage; output: GainNode }
    | undefined;
  let waiting = false;
  let staged: StagedMix | undefined;
  let muted = false;
  // A video can be connected only once.
  let sources = new WeakMap<HTMLVideoElement, AudioNode>();
  /** What somebody listens to by itself, and how often they have done that. */
  let heard: Played | undefined;
  let asked = 0;

  function awaken(): AudioContext {
    if (context) return context;
    context = new AudioContext();
    // With its ring switch off, an iPhone would mute mixed sound only.
    const { audioSession } = navigator as { audioSession?: { type: string } };
    if (audioSession) audioSession.type = "playback";
    return context;
  }

  function attach(context: AudioContext, video?: HTMLVideoElement) {
    attached?.stage.close();
    attached?.output.disconnect();
    attached = undefined;
    let source = video && sources.get(video);
    if (video && !source) {
      source = context.createMediaElementSource(video);
      sources.set(video, source);
    }
    const output = context.createGain();
    output.gain.value = muted ? 0 : 1;
    output.connect(context.destination);
    const stage = createSoundStage(context, output, source);
    stage.set(staged);
    attached = { video, stage, output };
    return stage;
  }
  const attachedTo = (video?: HTMLVideoElement) =>
    attached?.video === video ? attached?.stage : undefined;

  function play(video: HTMLVideoElement | undefined, time: number | undefined) {
    const stage = attachedTo(video);
    stage?.cue(time);
    if (waiting || (!staged && !stage)) return;
    const running = awaken();
    if (stage && running.state === "running") return;
    // Until the browser allows sound, a connected video would be silent.
    waiting = true;
    void running
      .resume()
      .then(() => {
        if (running === context && !attachedTo(video))
          attach(running, video).cue(time);
      })
      // The video still plays its own sound.
      .catch(() => {})
      .finally(() => {
        waiting = false;
      });
  }

  return {
    /**
     * Gets ready to be heard from this time of the finished clip. Browsers
     * only start sound while somebody clicks or presses a key.
     */
    play,
    /** Keeps up with a playing video, or with the clock of the sample. */
    follow(
      video: HTMLVideoElement | undefined,
      time: number | undefined,
      speed: number,
    ) {
      const stage = attachedTo(video);
      if (stage) stage.follow(time, speed);
      else if (staged) play(video, time);
    },
    pause: () => attached?.stage.pause(),
    /** Changes what is heard, also while it plays. */
    set(next: StagedMix | undefined) {
      staged = next;
      attached?.stage.set(next);
    },
    mute(next: boolean) {
      muted = next;
      if (attached) attached.output.gain.value = next ? 0 : 1;
    },
    /**
     * Lets somebody hear a sound by itself, and only the last one of several.
     * Browsers allow that right after a click, so it must not load before.
     */
    async hear(loading: Promise<LoadedSound>, volume: number) {
      const turn = ++asked;
      const running = awaken();
      if (heard) hush(running, heard);
      heard = undefined;
      const [sound] = await Promise.all([loading, started(running)]);
      // A sound that comes long after a click would only be a surprise.
      if (turn !== asked || running.state !== "running") return;
      const node = running.createBufferSource();
      node.buffer = bufferOf(running, sound);
      const gain = running.createGain();
      gain.gain.value = volume;
      node.connect(gain).connect(running.destination);
      node.onended = () => gain.disconnect();
      node.start();
      heard = { node, gain };
    },
    close() {
      asked++;
      heard = undefined;
      attached?.stage.close();
      attached = undefined;
      sources = new WeakMap();
      void context?.close().catch(() => {});
      context = undefined;
    },
  };
}
