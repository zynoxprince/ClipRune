import { findBrollFile } from "./broll-store";
import { channelsOf, decodeAudio } from "./decode-audio";
import type { FilmSound } from "./effect-sounds";
import { amplitude } from "./loudness";
import { atMixRate, lasting, MIX_RATE, type LoadedSound } from "./mix-audio";
import { NoAudioError } from "./no-audio-error";
import {
  openSound,
  SoundUnsupportedError,
  type OpenedSound,
} from "./open-sound";
import type { FilmSource } from "./sound-library";
import { evenGain } from "./sound-level";

type Planes = Float32Array[];

/** Where nothing can be heard, making it louder would only bring up noise. */
const LOUDEST = amplitude(20);
/** Quieter than this, there is nothing to hear. */
const AUDIBLE = amplitude(-60);
/** A sound comes and goes with its picture, within so many seconds. */
const COMES_WITHIN = 0.2;
/** Where a video starts over, there is not even a click, in seconds. */
const SEAM = 0.01;
/** All of a file has to be in memory where a browser reads nothing less. */
const MAX_WHOLE_BYTES = 100 * 1024 * 1024;
const MAX_WHOLE_SECONDS = 600;

/** One after another, because each of them opens a file that can be huge. */
let last: Promise<unknown> = Promise.resolve();
/**
 * What is heard of a video over a clip: as long as it is seen, from the moment
 * at which it begins, and as loud as a voice.
 */
export function loadFilmSound(
  { id, film }: FilmSound,
  { projectId, signal }: FilmSource,
): Promise<LoadedSound> {
  const load = async () => {
    signal.throwIfAborted();
    const file = await findBrollFile(projectId, id);
    if (!file) throw new NoAudioError("This video is not on this device.");
    try {
      return { planes: await soundOf(file, film, signal), lead: 0 };
    } catch (cause) {
      signal.throwIfAborted();
      if (cause instanceof NoAudioError) throw cause;
      throw new Error("This browser cannot read the sound of this video.", {
        cause,
      });
    }
  };
  const turn = last.then(load);
  last = turn.catch(() => undefined);
  return turn;
}

async function soundOf(
  file: Blob,
  { from, until, seconds }: FilmSound["film"],
  signal: AbortSignal,
): Promise<Planes> {
  /** What there is of it before it starts over. */
  const round = Math.min(seconds, until - from);
  const end = Math.min(until, from + round);
  const planes = await read(file, [from, end], until, signal);
  if (!planes.some((plane) => plane.some((x) => Math.abs(x) > AUDIBLE)))
    throw new NoAudioError("Nothing is heard in this part of the video.");
  const gain = Math.min(LOUDEST, evenGain(planes));
  for (const plane of planes)
    for (let index = 0; index < plane.length; index++) plane[index] *= gain;
  if (seconds <= round) return comeAndGo(planes, COMES_WITHIN);
  const again = { planes: comeAndGo(planes, SEAM), lead: 0, every: round };
  return comeAndGo([...lasting(again, seconds).planes], COMES_WITHIN);
}

/** Lets a sound begin and end without a click. */
function comeAndGo(planes: Planes, within: number): Planes {
  for (const plane of planes) {
    const frames = Math.min(within * MIX_RATE, plane.length / 3);
    for (let index = 0; index < frames; index++) {
      const share = Math.sin((index / frames) * (Math.PI / 2)) ** 2;
      plane[index] *= share;
      plane[plane.length - 1 - index] *= share;
    }
  }
  return planes;
}

/** A stretch of a file's sound at the rate that everything is mixed at. */
async function read(
  file: Blob,
  [startTime, endTime]: readonly [number, number],
  duration: number,
  signal: AbortSignal,
): Promise<Planes> {
  const first = Math.round(startTime * MIX_RATE);
  const frames = Math.max(1, Math.round(endTime * MIX_RATE) - first);
  let opened: OpenedSound;
  try {
    opened = await openSound(file, { duration, signal });
  } catch (error) {
    const isShort =
      file.size <= MAX_WHOLE_BYTES && duration <= MAX_WHOLE_SECONDS;
    if (!isShort || !(error instanceof SoundUnsupportedError)) throw error;
    // Older browsers can still decode it, but only all of it.
    return channelsOf(await decodeAudio(file)).map((plane) => {
      const stretch = new Float32Array(frames);
      stretch.set(plane.subarray(first, first + frames));
      return stretch;
    });
  }
  try {
    const reader = atMixRate(opened.reader);
    const planes = Array.from(
      { length: reader.metadata.numberOfChannels },
      () => new Float32Array(frames),
    );
    await reader.decode(
      (chunk) => {
        signal.throwIfAborted();
        const at = chunk.startFrame - first;
        if (at >= frames) return;
        for (const [side, plane] of chunk.planes.entries())
          planes[side].set(plane.subarray(0, frames - at), at);
      },
      { startTime, endTime },
    );
    return planes;
  } finally {
    opened.dispose();
  }
}
