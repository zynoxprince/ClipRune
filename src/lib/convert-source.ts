import { createBlobFile, NoRoomError } from "./blob-file";
import type { Mark } from "./chapters";
import {
  canKeepSound,
  copying,
  decoding,
  encoding,
  INPUT,
  OUTPUT,
  recording,
  type Command,
  type Film,
} from "./convert-commands";
import { withConverter, type Converter } from "./converter";
import { fastStart } from "./fast-start";
import { editsOf } from "./mp4-edits";
import { inSteps } from "./progress";
import { openRawEncoder } from "./raw-encoder";
import { factsOf, type PictureFacts } from "./source-facts";
import type { Converting } from "./source-file";

/** Pictures that browsers may play, depending on the device. */
const PLAYED: Readonly<Record<string, string>> = {
  h264: 'video/mp4; codecs="avc1.640028"',
  hevc: 'video/mp4; codecs="hvc1.1.6.L120.B0"',
  av1: 'video/mp4; codecs="av01.0.08M.08"',
  vp8: 'video/webm; codecs="vp8"',
  vp9: 'video/webm; codecs="vp09.00.40.08"',
};
/** Cameras for films store more colors than any browser shows. */
const USUAL_PIXELS = /^yuvj?420p(10le)?$/;
const isPlayed = ({ codec, pixels }: PictureFacts) =>
  codec in PLAYED &&
  USUAL_PIXELS.test(pixels) &&
  document.createElement("video").canPlayType(PLAYED[codec]) !== "";

type Told = (share: number) => void;
const SAVE = "Save it as an H.264 MP4 file and import that.";

/** The same to see and to hear, in a file that this browser can play. */
export type Converted = {
  media: Blob;
  /** Those that somebody has given to the file. */
  chapters: readonly Mark[];
};

/**
 * Converts a file that this browser cannot read. Everything happens on this
 * device, and pictures only change if they have to.
 */
export async function convertSource(
  file: Blob,
  {
    works,
    signal,
    onProgress,
    check,
  }: Converting & {
    /** Whether this browser can play a file that was made here. */
    works: (media: Blob) => Promise<boolean>;
  },
): Promise<Converted> {
  /** Everything gets an FFmpeg of its own, whatever the last one has met. */
  const converting = <T>(work: (converter: Converter) => Promise<T>) =>
    withConverter(
      [{ name: INPUT, data: file }],
      {
        tool: "The converter for this file",
        instead: "MP4 files with H.264 need none.",
        stuck: `Converting this file got stuck. ${SAVE}`,
        signal,
      },
      work,
    );
  const found = await converting(({ probe }) =>
    probe(INPUT).catch(() => undefined),
  );
  const facts = factsOf(found);
  const { picture, sound, cover, chapters, duration } = facts;
  if (duration) check?.(duration);

  const byFFmpeg = ({ args, type }: Command, told: Told) =>
    converting(async ({ run }) => {
      const written = createBlobFile("then try again");
      await run(args, { [OUTPUT]: written.write }, told);
      return written.finish(type);
    });
  /** A lot faster, as FFmpeg only has to read the file then. */
  const byBrowser = async (film: Film, told: Told) => {
    // It would read faster than anybody writes without shared memory.
    if (typeof SharedArrayBuffer === "undefined") return;
    const bunny = await import("mediabunny");
    const encoder = await openRawEncoder(bunny, film, told);
    if (!encoder) return;
    try {
      return await converting(async ({ run }) => {
        await run(decoding(film), encoder.outputs);
        return encoder.finish();
      });
    } finally {
      encoder.close();
    }
  };
  /** One after the other, until something comes out that works. */
  const ways: ((told: Told) => Promise<Blob | undefined>)[] = [];
  if (picture) {
    const film = { ...facts, picture };
    const edits = await editsOf(file);
    // Copies begin and end where whole groups of pictures do.
    if (isPlayed(picture) && edits.picture === "whole") {
      if (canKeepSound(film) && edits.sound === "whole")
        ways.push((told) => byFFmpeg(copying(film, true), told));
      ways.push((told) => byFFmpeg(copying(film, false), told));
    }
    ways.push(
      (told) => byBrowser(film, told),
      (told) => byFFmpeg(encoding(film), told),
    );
  } else if (sound) {
    if (cover !== undefined)
      ways.push((told) => byFFmpeg(recording(sound, cover), told));
    ways.push((told) => byFFmpeg(recording(sound), told));
  } else
    throw new Error(
      `ClipRune can find neither a picture nor a sound in this file. ${SAVE}`,
    );

  let reason: unknown;
  for (const way of ways)
    try {
      const made = await way(inSteps(onProgress));
      const media = made?.size ? await fastStart(made) : undefined;
      if (media && (await works(media))) return { media, chapters };
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof NoRoomError) throw error;
      reason = error;
    }
  throw new Error(`This file could not be converted. ${SAVE}`, {
    cause: reason,
  });
}
