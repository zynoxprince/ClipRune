import { amplitude } from "./loudness";
import { MIX_RATE } from "./mix-audio";
import type { Range } from "./sound-mix";

/** Something that is said in one go, and when in the finished clip. */
export type Phrase = {
  /** When it begins and ends in seconds of its take, */
  from: number;
  to: number;
  /** and when it begins in the clip. */
  at: number;
};
/** A voice that was recorded while a clip played, or comes from a file. */
export type VoiceTake = {
  id: string;
  name: string;
  /** What is heard of it: one channel at `MIX_RATE`. */
  samples: Float32Array;
  /** How loud it is, in LUFS. */
  loudness: number;
  /** When somebody speaks in it, in seconds of the take. */
  speech: readonly Range[];
  /** The same in as few pieces as possible, each with its moment. */
  phrases: readonly Phrase[];
};

/** So far apart, a voice still seems to belong to the same moment. */
const SAME_MOMENT = 0.04;
/** People stop at least that long between two phrases. */
const LEAST_PAUSE = 0.15;
/** Seconds that are kept around what somebody says. */
const EDGE = 0.2;
/** One piece leaves in so many seconds, while the next one comes. */
export const PIECE_FADE = 0.01;

/**
 * Remembers where a clip was while somebody talked. A clip does not play as
 * steadily as a microphone listens: at every cut it stops for a moment.
 */
export function createClock(begins: number) {
  /** Seconds of the take, and which moment of the clip was seen then. */
  const heard: number[] = [];
  const seen: number[] = [];
  return {
    saw(take: number, clip: number) {
      if (heard.length && take <= heard[heard.length - 1]) return;
      heard.push(take);
      seen.push(clip);
    },
    /** The same for any second, also before it played and afterwards. */
    at(take: number): number {
      if (!heard.length) return begins + take;
      let next = 0;
      for (let end = heard.length; next < end;) {
        const middle = (next + end) >> 1;
        if (heard[middle] > take) end = middle;
        else next = middle + 1;
      }
      const last = next - 1;
      if (last < 0) return Math.max(begins, seen[0] - heard[0] + take);
      if (next === heard.length) return seen[last] - heard[last] + take;
      const share = (take - heard[last]) / (heard[next] - heard[last]);
      return seen[last] + share * (seen[next] - seen[last]);
    },
  };
}

/**
 * Lets everything that was said begin at the moment it was said for. Pauses
 * make up for what the clip lost at its cuts, and nothing is ever cut off.
 */
export function placePhrases(
  speech: readonly Range[],
  /** Which moment of the clip was seen, by seconds of the take. */
  at: (seconds: number) => number,
  /** Nothing is heard before it. */
  begins = 0,
): Phrase[] {
  const phrases: Phrase[] = [];
  for (const [from, to] of speech) {
    const last = phrases[phrases.length - 1];
    const wanted = Math.max(begins, at(from));
    if (last) {
      const goesOn = last.at + from - last.from;
      if (Math.abs(wanted - goesOn) < SAME_MOMENT) {
        last.to = to;
        continue;
      }
      const pause = Math.min(LEAST_PAUSE, from - last.to);
      const over = last.at + last.to - last.from;
      phrases.push({ from, to, at: Math.max(over + pause, wanted) });
    } else phrases.push({ from, to, at: wanted });
  }
  return phrases;
}

/** When a take is heard in the clip: from its first word to its last one. */
export function rangeOf({ phrases }: Pick<VoiceTake, "phrases">): Range {
  const last = phrases[phrases.length - 1];
  return [phrases[0].at, last.at + last.to - last.from];
}
/** Lets a take begin at another moment. Some of it always stays in the clip. */
export function beginAt<Take extends Pick<VoiceTake, "phrases">>(
  take: Take,
  time: number,
  duration: number,
): Take {
  const [from] = rangeOf(take);
  const by = Math.min(Math.max(0, time), Math.max(0, duration - EDGE)) - from;
  return {
    ...take,
    phrases: take.phrases.map((phrase) => ({ ...phrase, at: phrase.at + by })),
  };
}

/** A piece of a take that is heard without a break. */
export type Piece = {
  take: VoiceTake;
  /** When it begins in its take, in seconds, */
  from: number;
  /** and when it begins and ends in the clip. */
  at: number;
  until: number;
};

/** A take in pieces that meet in the middle of its pauses. */
function piecesOf(take: VoiceTake): Piece[] {
  const { phrases, samples } = take;
  const seconds = samples.length / MIX_RATE;
  /** How much of the pause between two phrases belongs to either of them. */
  const shares = phrases.slice(1).map((next, index) => {
    const { at, from, to } = phrases[index];
    const heard = next.at - (at + to - from);
    return Math.min(next.from - to, (heard + PIECE_FADE) / 2);
  });
  return phrases.map(({ from, to, at }, index) => {
    const before = shares[index - 1] ?? Math.min(EDGE, from);
    const after = shares[index] ?? Math.min(EDGE, seconds - to);
    return {
      take,
      from: from - before,
      at: at - before,
      until: at + to - from + after,
    };
  });
}

/**
 * What is heard of some takes, in the order of the clip. Where two of them say
 * something at the same time, the later one in the list is heard.
 */
export function heardPieces(
  takes: readonly VoiceTake[],
  duration: number,
): Piece[] {
  const pieces: Piece[] = [];
  let free: Range[] = [[0, duration]];
  for (const take of [...takes].reverse()) {
    for (const piece of piecesOf(take))
      for (const [start, end] of free) {
        const at = Math.max(piece.at, start);
        const until = Math.min(piece.until, end);
        if (until - at > 2 * PIECE_FADE)
          pieces.push({
            ...piece,
            from: piece.from + at - piece.at,
            at,
            until,
          });
      }
    const [from, to] = rangeOf(take);
    free = free.flatMap(([start, end]): Range[] =>
      [
        [start, Math.min(end, from - EDGE)] as const,
        [Math.max(start, to + EDGE), end] as const,
      ].filter(([start, end]) => end > start),
    );
  }
  return pieces.sort((a, b) => a.at - b.at);
}

/** When somebody talks in the clip, in the order of the clip. */
export function talkTimes(pieces: readonly Piece[]): Range[] {
  const times = pieces.flatMap(({ take, from, at, until }) =>
    take.speech.flatMap(([start, end]): Range[] => {
      const begins = Math.max(at, at + start - from);
      const ends = Math.min(until, at + end - from);
      return ends > begins ? [[begins, ends]] : [];
    }),
  );
  return times.sort(([a], [b]) => a - b);
}

/** The samples of a piece, which comes and leaves without a click. */
export function soundOfPiece({
  samples: all,
  from,
  at,
  until,
}: Omit<Piece, "take"> & Pick<VoiceTake, "samples">): Float32Array {
  const first = Math.round(from * MIX_RATE);
  const count = Math.round(until * MIX_RATE) - Math.round(at * MIX_RATE);
  const samples = all.slice(first, first + count);
  const fade = Math.min(PIECE_FADE * MIX_RATE, samples.length / 2);
  for (let index = 0; index < fade; index++) {
    // Two that meet are never louder together, and never quieter either.
    const share = Math.sin(((index + 0.5) / fade) * (Math.PI / 2));
    samples[index] *= share;
    samples[samples.length - 1 - index] *= share;
  }
  return samples;
}

/** A voice that was recorded very quietly brings all its noise along. */
const MAX_BOOST = 30;
/** What makes a take so loud, in LUFS. */
export const gainFor = (
  { loudness }: Pick<VoiceTake, "loudness">,
  wanted: number,
) => amplitude(Math.min(MAX_BOOST, wanted - loudness));

/** Everything that is said in a clip: one channel at `MIX_RATE`. */
export function voiceTrack(
  pieces: readonly Piece[],
  duration: number,
  /** How loud all of it is, in LUFS. */
  loudness: number,
): Float32Array {
  const track = new Float32Array(Math.round(duration * MIX_RATE));
  for (const piece of pieces) {
    const gain = gainFor(piece.take, loudness);
    const samples = soundOfPiece({ ...piece, ...piece.take });
    const start = Math.round(piece.at * MIX_RATE);
    const count = Math.min(samples.length, track.length - start);
    for (let index = 0; index < count; index++)
      track[start + index] += gain * samples[index];
  }
  return track;
}
