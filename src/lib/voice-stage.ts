import { projectForClip } from "./appearance";
import { outputDuration } from "./cuts";
import { soundKey } from "./effect-sounds";
import type { LoadedSound, LoadedSounds } from "./mix-audio";
import {
  besideVolume,
  meanwhile,
  ownGains,
  silence,
  type VoiceOver,
} from "./overdub";
import {
  fadesOf,
  GAIN_STEP,
  stepsIn,
  TARGET_LOUDNESS,
  type Gains,
  type Range,
} from "./sound-mix";
import type { SoundPlayer } from "./sound-player";
import type { StagedMix } from "./sound-stage";
import type { Clip, Project } from "./types";
import {
  gainFor,
  heardPieces,
  soundOfPiece,
  talkTimes,
  type Piece,
} from "./voice-takes";

/** A voice that is not in the video yet, ready to be played over it. */
export type StagedVoice = {
  /** What it does to the sound of the video itself. */
  own: Gains;
  /** The same as a mix of its own, for a clip that has none. */
  alone: StagedMix["mix"];
  sounds: {
    sound: { id: string; name: string };
    time: number;
    gain: number;
  }[];
  loaded: LoadedSounds;
  talk: readonly Range[];
};

/** Players keep what they have got for as long as it is the same. */
const known = new WeakMap<Float32Array, Map<string, LoadedSound>>();
let count = 0;
const numbers = new WeakMap<Float32Array, number>();
function soundOf({ take: { samples }, from, at, until }: Piece) {
  if (!numbers.has(samples)) {
    numbers.set(samples, count++);
    known.set(samples, new Map());
  }
  const name = [from, until - at].map((seconds) => seconds.toFixed(4)).join();
  const pieces = known.get(samples)!;
  let sound = pieces.get(name);
  if (!sound) {
    const piece = { samples, from, at, until };
    pieces.set(name, (sound = { planes: [soundOfPiece(piece)], lead: 0 }));
  }
  return { id: `voice ${numbers.get(samples)}: ${name}`, sound };
}

/** Gets a voice-over ready to be heard the way that it will be in the video. */
export function stagedVoice(
  project: Project,
  clip: Clip,
  voiceOver: VoiceOver,
): StagedVoice {
  const styled = projectForClip(project, clip);
  const duration = outputDuration(clip);
  const heard = heardPieces(voiceOver.takes, duration);
  const talk = talkTimes(heard);
  const levels = besideVolume(styled);
  const own = ownGains(voiceOver, talk, duration).map(
    (gain) => gain * levels.own,
  );
  // Leveling makes a voice as loud as everything else.
  const { loudness = TARGET_LOUDNESS } = styled.evenLoudness ? {} : voiceOver;
  const faded = fadesOf(styled, duration);
  const loaded = new Map<string, LoadedSound>();
  const sounds = heard.map((piece) => {
    const { id, sound } = soundOf(piece);
    loaded.set(soundKey({ id, name: "" }), sound);
    return {
      sound: { id, name: piece.take.name },
      time: piece.at,
      gain: (gainFor(piece.take, loudness) * voiceOver.volume) / 100,
    };
  });
  return {
    own,
    talk,
    sounds,
    loaded,
    alone: {
      duration,
      voice: new Float32Array(stepsIn(duration)).fill(1),
      mono: false,
      limited: true,
      sounds: {
        list: [],
        gains: Float32Array.from({ length: stepsIn(duration) }, (_, index) =>
          faded(index * GAIN_STEP),
        ),
      },
    },
  };
}

/** Everything that is heard over a clip, and somebody who talks over all that. */
export function withVoice(
  staged: StagedMix | undefined,
  { own, alone, sounds, loaded, talk }: StagedVoice,
): StagedMix {
  const mix = staged?.mix ?? alone;
  const gains = own.slice();
  if (mix.hidden) silence(gains, meanwhile(mix.hidden, talk));
  return {
    ...staged,
    mix: {
      ...mix,
      voice: mix.voice.map((gain, index) => gain * (gains[index] ?? 1)),
      limited: true,
      sounds: {
        gains: mix.sounds?.gains ?? alone.sounds!.gains,
        list: [...(mix.sounds?.list ?? []), ...sounds].sort(
          (a, b) => a.time - b.time,
        ),
      },
    },
    sounds: new Map([...(staged?.sounds ?? []), ...loaded]),
  };
}

export type VoicePlayer = ReturnType<typeof createVoicePlayer>;
/** A player that lets somebody talk over what it is given. */
export function createVoicePlayer(player: SoundPlayer) {
  let staged: StagedMix | undefined;
  let voice: StagedVoice | undefined;
  let watching: ((time: number) => void) | undefined;
  const update = () => player.set(voice ? withVoice(staged, voice) : staged);
  return {
    player: {
      ...player,
      set(next) {
        staged = next;
        update();
      },
      follow(video, time, speed) {
        if (time !== undefined) watching?.(time);
        player.follow(video, time, speed);
      },
    } satisfies SoundPlayer,
    setVoice(next: StagedVoice | undefined) {
      if (next === voice) return;
      voice = next;
      update();
    },
    /** Tells somebody which moment of the clip is seen, while it plays. */
    watch(next: ((time: number) => void) | undefined) {
      watching = next;
    },
  };
}
