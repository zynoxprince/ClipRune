import type { InputAudioTrack, InputVideoTrack } from "mediabunny";
import { hasIndex, openInput } from "./indexed-file";
import { inspectMedia } from "./media";
import { editsOf, type Played } from "./mp4-edits";
import { NoAudioError } from "./no-audio-error";
import { openSound } from "./open-sound";

type Bunny = typeof import("mediabunny");
type Seen = Awaited<ReturnType<typeof inspectMedia>>;

/** What this browser can do with a file. */
export type Playable = {
  /** What a player finds in it, if it can open the file at all. */
  seen?: Seen;
  /** Why it cannot. */
  reason?: unknown;
  /** Nobody but the player knows what is in it. */
  isUnknown?: true;
  /** Whether there is a picture in it, also one that nobody can see here. */
  isFilm: boolean;
  /** Its picture can be seen, if it has any, and it says how long it is. */
  plays: boolean;
  /** Its sound can be heard, too. */
  isGood: boolean;
  /** Every moment can be found right away. */
  hasIndex: boolean;
  /** It may only have to be another kind of file, with the same in it. */
  canMove: boolean;
};

/** Every browser reads these, also one that only does it as a whole. */
const USUAL = /^(?:aac|mp3|opus|vorbis|flac)$/;
const isUsual = (codec: string | null) => USUAL.test(codec ?? "");
/** ClipRune can read these in a film, but players show it without a sound. */
const UNHEARD = /^pcm-(?:s8|s32be|f32be|f64)/;
/** Some browsers play these. Only editors of films know the other ones. */
const PLAYED = /^(?:avc|hevc|vp[89]|av1)$/;
/** Whether it may only take another kind of file to see a picture. */
const canSee = async (track: InputVideoTrack) =>
  typeof VideoDecoder === "undefined"
    ? PLAYED.test((await track.getCodec()) ?? "")
    : track.canDecode();

/**
 * Whether the sound of a file can be used here, if there is any. A player shows
 * a video without a word about a sound that it does not know.
 */
async function canHear(
  track: InputAudioTrack | null,
  file: Blob,
  played: Played,
  options: { duration: number; signal: AbortSignal },
): Promise<boolean> {
  if (!track) return true;
  try {
    const { kind, dispose } = await openSound(file, options);
    dispose();
    // Only this one knows that a sound can be over before a film is.
    return kind === "native" || played !== "cut";
  } catch (error) {
    options.signal.throwIfAborted();
    if (error instanceof NoAudioError) return true;
    return isUsual(await track.getCodec()) && !(await track.canDecode());
  }
}

/** Finds out what this browser can do with a file. */
export async function lookAt(
  bunny: Bunny,
  file: Blob,
  signal: AbortSignal,
): Promise<Playable> {
  const { seen, reason } = await inspectMedia(file).then(
    (seen) => ({ seen, reason: undefined }),
    (reason: unknown) => ({ seen: undefined, reason }),
  );
  signal.throwIfAborted();
  const isTimed = !!seen && seen.duration > 0 && seen.duration < Infinity;
  const unknown: Playable = {
    ...{ seen, reason, isUnknown: true, plays: isTimed },
    ...{ isFilm: false, isGood: false, hasIndex: false, canMove: false },
  };
  const input = openInput(bunny, file);
  try {
    const sound = await input.getPrimaryAudioTrack();
    const picture =
      // Some podcasts bring pictures for their chapters as a video track.
      file.type.startsWith("audio/")
        ? undefined
        : await input.getPrimaryVideoTrack();
    // These leave out what they do not know, instead of saying that it is there.
    const { name } = await input.getFormat();
    const isWhole =
      (name !== "MPEG Transport Stream" || (!!picture && !!sound)) &&
      (name !== "Ogg" || !file.type.startsWith("video/"));
    const isFilm = !!picture || !isWhole;
    const shows = !!seen && (!isFilm || seen.width > 0);
    const codec = (await sound?.getCodec()) ?? "";
    const isMute = UNHEARD.test(codec);
    const isHeard =
      !sound || (!isMute && (isUsual(codec) || (await sound.canDecode())));
    const plays = isTimed && shows;
    const edits = await editsOf(file);
    const isUncut = edits.picture === "whole" && edits.sound === "whole";
    return {
      ...{ seen, reason, isFilm, plays },
      isGood:
        plays &&
        !isMute &&
        edits.picture !== "cut" &&
        (await canHear(sound, file, edits.sound, {
          ...{ duration: seen.duration, signal },
        })),
      hasIndex: await hasIndex(input, file),
      canMove:
        isWhole &&
        isHeard &&
        // What somebody has cut out would come back.
        isUncut &&
        (shows || (!seen && (!picture || (await canSee(picture))))),
    };
  } catch {
    signal.throwIfAborted();
    // It is no kind of file that is known here, or a very strange one.
    return unknown;
  } finally {
    input.dispose();
  }
}
