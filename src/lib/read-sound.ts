import { hasIndex, openInput, withIndex } from "./indexed-file";
import { editsOf } from "./mp4-edits";
import { NoAudioError } from "./no-audio-error";

/** A sound in a file that this browser can decode, from any moment on. */
export type SoundFile = {
  media: Blob;
  /** In seconds. */
  duration: number;
};

/**
 * Finds what can be heard in a file, whatever there is to see in it. Nearly all
 * recorders write what every browser reads. Anything else is converted.
 */
export async function readSound(
  file: Blob,
  {
    signal,
    onProgress,
  }: {
    signal: AbortSignal;
    /** How much of it is converted, from 0 to 1. */
    onProgress: (share: number) => void;
  },
): Promise<SoundFile> {
  const bunny = await import("mediabunny");
  /** It has something else in it, but no sound that anybody knows of. */
  let isSilent = false;
  const decodable = async (media: Blob): Promise<SoundFile | undefined> => {
    const input = openInput(bunny, media);
    try {
      if (!(await input.canRead())) return;
      const track = await input.getPrimaryAudioTrack();
      isSilent = !track;
      if (!track || !(await track.canDecode())) return;
      // Nothing here knows what somebody has cut out of it.
      if ((await editsOf(media)).sound !== "whole") return;
      if (await hasIndex(input, media))
        return { media, duration: await track.computeDuration() };
      const indexed = await withIndex(bunny, media);
      return indexed && (await decodable(indexed));
    } finally {
      input.dispose();
    }
  };
  // A broken file can still be read by something that is less strict.
  const found = await decodable(file).catch(() => undefined);
  signal.throwIfAborted();
  if (found) return found;
  const { toWav } = await import("./transcode");
  const wav = await toWav(file, onProgress, signal).catch((error: unknown) => {
    signal.throwIfAborted();
    throw isSilent ? new NoAudioError() : error;
  });
  const converted = await decodable(wav);
  signal.throwIfAborted();
  if (!converted) throw new Error("This browser cannot read WAV files.");
  return converted;
}
