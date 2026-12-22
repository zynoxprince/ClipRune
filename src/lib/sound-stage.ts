import { amplitude } from "./loudness";
import { MIX_RATE, musicFrame, type LoadedMix } from "./mix-audio";
import type { DecodedMusic } from "./music-store";
import {
  createNoiseNode,
  loadNoiseRemover,
  type NoiseNode,
} from "./noise-node";
import { gainAt, NOISE_LEFT } from "./sound-mix";

/** A mix that is ready to be played. */
export type StagedMix = LoadedMix & { music?: DecodedMusic };
export type SoundStage = ReturnType<typeof createSoundStage>;

/** Seconds of a jump that still count as playing on. */
const TOLERANCE = 0.3;
/**
 * Playing over cuts takes a moment that music does not wait for. It is better
 * a little ahead than interrupted, up to this many seconds.
 */
const MAX_AHEAD = 2;
/** Time constant of all changes in seconds: quick, but without a click. */
const GLIDE = 0.012;
const THRESHOLD = -3;
const RATIO = 20;

/**
 * Plays a clip in real time the way it is exported: the sound of the video and
 * the music under it, both following the gains of a mix.
 */
export function createSoundStage(
  context: AudioContext,
  output: AudioNode,
  source?: AudioNode,
) {
  const voice = context.createGain();
  const bed = context.createGain();
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = THRESHOLD;
  limiter.knee.value = 0;
  limiter.ratio.value = RATIO;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;
  // This node always makes up for its work; the standard says by how much.
  const makeup = context.createGain();
  makeup.gain.value = amplitude(0.6 * THRESHOLD * (1 - 1 / RATIO));
  limiter.connect(makeup).connect(output);
  bed.connect(limiter);
  source?.connect(voice);

  const fader = (gain: AudioParam) => {
    let target = gain.value;
    return (value: number, atOnce = false) => {
      if (atOnce) {
        gain.cancelScheduledValues(0);
        gain.setValueAtTime(value, context.currentTime);
      } else if (Math.abs(value - target) > 1e-4)
        gain.setTargetAtTime(value, context.currentTime, GLIDE);
      else return;
      target = value;
    };
  };
  const setVoice = fader(voice.gain);
  const setBed = fader(bed.gain);

  let staged: StagedMix | undefined;
  let playing:
    | {
        node: AudioBufferSourceNode;
        gain: GainNode;
        /** The clip's time minus the context's time where the music began. */
        offset: number;
        /** The clip's and the context's time when playback was last seen. */
        time: number;
        seen: number;
      }
    | undefined;

  let remover: NoiseNode | undefined;
  let closed = false;
  /** Leads the source through the noise remover, or past it. */
  const filter = () => {
    if (!source || closed) return;
    const wanted = staged?.mix.noise;
    if (!wanted) {
      if (!remover) return;
      source.disconnect(remover.node);
      remover.close();
      remover = undefined;
      source.connect(voice);
      return;
    }
    const settings = { least: NOISE_LEFT[wanted], noise: staged?.noise };
    if (remover) return remover.set(settings);
    remover = createNoiseNode(context, settings);
    if (remover) {
      source.disconnect(voice);
      source.connect(remover.node).connect(voice);
      return;
    }
    // Until it is there, a video sounds as recorded.
    loadNoiseRemover(context).then(filter, () => {});
  };
  const route = () => {
    const mix = staged?.mix;
    voice.disconnect();
    voice.connect(mix?.limited ? limiter : output);
    // A single channel is played by both speakers.
    voice.channelCount = mix?.mono ? 1 : 2;
    voice.channelCountMode = mix?.mono ? "explicit" : "max";
  };
  route();

  function stopMusic() {
    if (!playing) return;
    const { node, gain } = playing;
    playing = undefined;
    gain.gain.setTargetAtTime(0, context.currentTime, GLIDE);
    node.onended = () => gain.disconnect();
    node.stop(context.currentTime + 10 * GLIDE);
  }
  function startMusic(music: DecodedMusic, skipped: number, time: number) {
    const node = context.createBufferSource();
    node.buffer = music.buffer;
    node.loop = true;
    node.loopStart = music.from / MIX_RATE;
    node.loopEnd = music.to / MIX_RATE;
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(music.gain, context.currentTime, GLIDE);
    node.connect(gain).connect(bed);
    const frame = musicFrame(music, Math.round((skipped + time) * MIX_RATE));
    node.start(0, frame / MIX_RATE);
    const seen = context.currentTime;
    playing = { node, gain, offset: time - seen, time, seen };
  }
  /** Whether the music that plays still belongs to this moment. */
  function keepsUp(time: number, speed: number) {
    if (!playing) return false;
    const now = context.currentTime;
    const moved = time - playing.time;
    const passed = (now - playing.seen) * speed;
    const ahead = now + playing.offset - time;
    playing.time = time;
    playing.seen = now;
    return (
      moved > -0.05 &&
      moved < passed + TOLERANCE &&
      // Music keeps its own tempo while somebody watches faster or slower.
      (speed !== 1 || ahead < MAX_AHEAD)
    );
  }

  return {
    /** Changes what is heard, also while it plays. */
    set(next: StagedMix | undefined) {
      const before = staged;
      staged = next;
      if (
        next?.music !== before?.music ||
        next?.mix.music?.start !== before?.mix.music?.start
      )
        stopMusic();
      if (
        next?.mix.noise !== before?.mix.noise ||
        next?.noise !== before?.noise
      )
        filter();
      if (
        next?.mix.limited !== before?.mix.limited ||
        next?.mix.mono !== before?.mix.mono
      )
        route();
    },
    /** Gets ready to play from here, so that nothing has to fade first. */
    cue(time: number | undefined) {
      stopMusic();
      const mix = time === undefined ? undefined : staged?.mix;
      setVoice(mix ? gainAt(mix.voice, time!) : 1, true);
      setBed(mix?.music ? gainAt(mix.music.gains, time!) : 0, true);
    },
    /**
     * Keeps up with playback, which tells its place in seconds of the finished
     * clip, or undefined outside of any clip.
     */
    follow(time: number | undefined, speed = 1) {
      const mix = time === undefined ? undefined : staged?.mix;
      setVoice(mix ? gainAt(mix.voice, time!) : 1);
      if (!mix?.music || !staged?.music) return stopMusic();
      setBed(gainAt(mix.music.gains, time!));
      if (keepsUp(time!, speed)) return;
      stopMusic();
      startMusic(staged.music, mix.music.start, time!);
    },
    /** Playback has stopped. */
    pause: stopMusic,
    close() {
      stopMusic();
      closed = true;
      source?.disconnect(remover?.node ?? voice);
      remover?.close();
      for (const node of [voice, bed, limiter, makeup]) node.disconnect();
    },
  };
}
