import { amplitude } from "./loudness";
import {
  MIX_RATE,
  musicFrame,
  placedSounds,
  type LoadedMix,
  type LoadedSound,
  type PlacedSound,
} from "./mix-audio";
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
/** Sounds are told when to begin so many seconds before they do. */
const SOON = 0.15;
/**
 * A word that nobody gets to hear must not come through because a slow computer
 * was busy, so its end is planned this early.
 */
const EARLY = 1;
/** So long before such a word, the sound begins to leave. */
const LEAVES_WITHIN = 0.015;
/** Seconds by which the moment of a word can seem to move while it plays. */
const UNSTEADY = 0.1;
/** Later than this, a sound begins in its middle. */
const LATE = 0.02;
/** What belongs to a picture must not get further away from it, in seconds. */
const APART = 0.12;
const THRESHOLD = -3;
const RATIO = 20;

const buffers = new WeakMap<LoadedSound["planes"], AudioBuffer>();
/** A sound for the player of the browser. */
export function bufferOf(
  context: AudioContext,
  { planes }: Pick<LoadedSound, "planes">,
): AudioBuffer {
  let buffer = buffers.get(planes);
  if (!buffer) {
    buffer = context.createBuffer(planes.length, planes[0].length, MIX_RATE);
    for (const [side, plane] of planes.entries())
      buffer.getChannelData(side).set(plane);
    buffers.set(planes, buffer);
  }
  return buffer;
}

/** Something that has begun, with a gain of its own. */
export type Played = { node: AudioBufferSourceNode; gain: GainNode };
/** With the clip's and the context's time then, and how fast the clip was. */
type Begun = Played & { time: number; seen: number; speed: number };
/** Ends it at once, but without a click. */
export function hush(context: AudioContext, { node, gain }: Played) {
  gain.gain.cancelScheduledValues(0);
  gain.gain.setTargetAtTime(0, context.currentTime, GLIDE);
  node.onended = () => gain.disconnect();
  node.stop(context.currentTime + 10 * GLIDE);
}

/**
 * Plays a clip in real time the way it is exported: the sound of the video, the
 * music under it and the sounds over it, all following the gains of a mix.
 */
export function createSoundStage(
  context: AudioContext,
  output: AudioNode,
  source?: AudioNode,
) {
  // It comes first: what is behind it can take a while to arrive.
  const gate = context.createGain();
  const voice = context.createGain();
  const bed = context.createGain();
  const over = context.createGain();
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
  over.connect(limiter);
  source?.connect(gate).connect(voice);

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
  const setOver = fader(over.gain);

  let staged: StagedMix | undefined;
  /** The clip's and the context's time when playback was last seen. */
  let last: { time: number; seen: number } | undefined;
  /** Whether the clip is where it would be if it had just played on. */
  function playsOn(time: number, speed: number) {
    const before = last;
    const seen = context.currentTime;
    last = { time, seen };
    if (!before) return false;
    const moved = time - before.time;
    const passed = (seen - before.seen) * speed;
    return moved > -0.05 && moved < passed + TOLERANCE;
  }
  /** The clip's time minus the context's time where the music began. */
  let playing: (Played & { offset: number }) | undefined;
  let placed: PlacedSound[] = [];
  /** Those that have begun since playback did, by their keys. */
  const begun = new Map<string, Begun>();

  let remover: NoiseNode | undefined;
  let closed = false;
  /** Leads the source through the noise remover, or past it. */
  const filter = () => {
    if (!source || closed) return;
    const wanted = staged?.mix.noise;
    if (!wanted) {
      if (!remover) return;
      gate.disconnect(remover.node);
      remover.close();
      remover = undefined;
      gate.connect(voice);
      return;
    }
    const settings = { least: NOISE_LEFT[wanted], noise: staged?.noise };
    if (remover) return remover.set(settings);
    remover = createNoiseNode(context, settings);
    if (remover) {
      gate.disconnect(voice);
      gate.connect(remover.node).connect(voice);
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

  /** The time for which the gate closes or has closed, and when it does. */
  let shut: { from: number; at: number } | undefined;
  function openGate() {
    shut = undefined;
    gate.gain.cancelScheduledValues(0);
    gate.gain.setTargetAtTime(1, context.currentTime, GLIDE);
  }
  /** Lets nobody hear what is hidden now, or will be in a moment. */
  function hide(time: number, speed: number) {
    // It stays shut until playback has really passed the end of that.
    const next = staged?.mix.hidden?.find(([, end]) => end > time);
    const begins = next ? (next[0] - time) / speed - LEAVES_WITHIN : Infinity;
    const at = context.currentTime + Math.max(0, begins);
    const isPlanned =
      shut?.from === next?.[0] &&
      !!shut &&
      shut.at < at + 0.005 &&
      (begins <= 0 || shut.at > at - UNSTEADY);
    if (isPlanned) return;
    // That is over, or playback was not as fast as it seemed to be.
    if (shut) openGate();
    if (!next || begins > EARLY) return;
    gate.gain.setTargetAtTime(0, at, LEAVES_WITHIN / 5);
    shut = { from: next[0], at };
  }

  function stopMusic() {
    if (playing) hush(context, playing);
    playing = undefined;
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
    playing = { node, gain, offset: time - context.currentTime };
  }
  /** Whether the music that plays still belongs to this moment. */
  const keepsUp = (time: number, speed: number) =>
    !!playing &&
    // Music keeps its own tempo while somebody watches faster or slower.
    (speed !== 1 || context.currentTime + playing.offset - time < MAX_AHEAD);

  function stopSounds() {
    for (const sound of begun.values()) hush(context, sound);
    begun.clear();
  }
  /** Whether a sound is still where the picture is that it belongs to. */
  function isInTime(sound: Begun, time: number, speed: number) {
    const passed = (context.currentTime - sound.seen) * speed;
    const isNear = Math.abs(sound.time + passed - time) < APART;
    return isNear && sound.speed === speed;
  }
  function startSounds(time: number, speed: number, moves: boolean) {
    for (const sound of placed) {
      const { key, lead, isSeen } = sound;
      // Sounds keep their own tempo, too, and only their peak has its moment.
      // But whoever sees a video go by faster also hears that.
      const tempo = isSeen ? speed : 1;
      const begins = (sound.time - time) / speed - lead / tempo;
      const seconds = sound.planes[0].length / MIX_RATE / tempo;
      if (begins > SOON || begins <= -seconds) continue;
      const before = begun.get(key);
      if (before) {
        if (!isSeen || isInTime(before, time, speed)) continue;
        hush(context, before);
        begun.delete(key);
      }
      // While the video is on its way, its pictures stand still, too.
      if (isSeen && !moves) continue;
      const now = context.currentTime;
      const node = context.createBufferSource();
      node.buffer = bufferOf(context, sound);
      node.playbackRate.value = tempo;
      const gain = context.createGain();
      gain.gain.value = begins < -LATE ? 0 : sound.gain;
      if (begins < -LATE) gain.gain.setTargetAtTime(sound.gain, now, GLIDE);
      node.connect(gain).connect(over);
      node.onended = () => gain.disconnect();
      node.start(now + Math.max(0, begins), Math.max(0, -begins) * tempo);
      begun.set(key, { node, gain, time, seen: now, speed });
    }
  }
  function stop() {
    last = undefined;
    stopMusic();
    stopSounds();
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
      placed = next ? placedSounds(next.mix, next.sounds) : [];
      for (const [key, sound] of begun) {
        const same = placed.find((other) => other.key === key);
        if (same) {
          sound.gain.gain.setTargetAtTime(
            same.gain,
            context.currentTime,
            GLIDE,
          );
          continue;
        }
        hush(context, sound);
        begun.delete(key);
      }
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
      stop();
      const mix = time === undefined ? undefined : staged?.mix;
      const hidden = mix?.hidden?.find(
        ([start, end]) => time! >= start - LEAVES_WITHIN && time! < end,
      );
      shut = hidden && { from: hidden[0], at: context.currentTime };
      gate.gain.cancelScheduledValues(0);
      gate.gain.setValueAtTime(hidden ? 0 : 1, context.currentTime);
      setVoice(mix ? gainAt(mix.voice, time!) : 1, true);
      setBed(mix?.music ? gainAt(mix.music.gains, time!) : 0, true);
      setOver(mix?.sounds ? gainAt(mix.sounds.gains, time!) : 0, true);
    },
    /**
     * Keeps up with playback, which tells its place in seconds of the finished
     * clip, or undefined outside of any clip.
     */
    follow(time: number | undefined, speed = 1) {
      const mix = staged?.mix;
      setVoice(mix && time !== undefined ? gainAt(mix.voice, time) : 1);
      if (!mix || time === undefined) {
        if (shut) openGate();
        return stop();
      }
      hide(time, speed);
      const moves = !last || time > last.time;
      const goesOn = playsOn(time, speed);
      if (mix.music && staged?.music) {
        setBed(gainAt(mix.music.gains, time));
        if (!goesOn || !keepsUp(time, speed)) {
          stopMusic();
          startMusic(staged.music, mix.music.start, time);
        }
      } else stopMusic();
      if (!goesOn) stopSounds();
      if (!mix.sounds) return;
      setOver(gainAt(mix.sounds.gains, time));
      startSounds(time, speed, moves);
    },
    /**
     * Nobody has heard how a jump took its time, so what belongs to a picture
     * can begin with it again, instead of being a little ahead from here on.
     */
    landed() {
      for (const { key, isSeen } of placed) {
        const sound = begun.get(key);
        if (!isSeen || !sound) continue;
        hush(context, sound);
        begun.delete(key);
      }
    },
    /** What is hidden stays so until it is known where playback goes on. */
    pause: stop,
    close() {
      stop();
      closed = true;
      source?.disconnect(gate);
      remover?.close();
      for (const node of [gate, voice, bed, over, limiter, makeup])
        node.disconnect();
    },
  };
}
