import { startsToPlay } from "./audio-session";
import { heardInstead } from "./heard-instead";
import { atMixRate, MIX_RATE } from "./mix-audio";
import { NoAudioError } from "./no-audio-error";
import { openRepeatedly, openSound } from "./open-sound";
import { readerOfSilence } from "./overdub";
import { createSounds, type SeparateFile } from "./separate-source";
import { createStreamPlayer } from "./stream-player";

export type SeparatePreview = ReturnType<typeof createSeparatePreview>;

/**
 * Lets somebody hear a video with separate recordings in it, while they still
 * decide where these belong and how loud they are.
 */
export function createSeparatePreview(
  { media, seconds }: { media: Blob; seconds: number },
  /** Hears why nothing can be heard. */
  onFailure: (reason: unknown) => void,
) {
  const controller = new AbortController();
  const { signal } = controller;
  const context = new AudioContext({ sampleRate: MIX_RATE });
  startsToPlay();
  const player = createStreamPlayer(context, onFailure);
  const sounds = createSounds(signal);
  const own = openRepeatedly(() =>
    openSound(media, { duration: seconds, signal }),
  );
  const source = own.then(
    ({ reader }) => atMixRate(reader),
    (error: unknown) => {
      if (error instanceof NoAudioError) return readerOfSilence(seconds);
      throw error;
    },
  );
  // Whoever wants to hear something is told about it.
  source.catch(() => {});
  /** What somebody wanted to hear last. */
  let latest: object | undefined;

  return {
    ...{ cue: player.cue, follow: player.follow },
    ...{ pause: player.pause, mute: player.mute },
    /**
     * Changes where recordings are heard, or how. Resolves to whether that is
     * what is heard from now on.
     */
    async set(
      files: readonly SeparateFile[],
      /** What is left of the video's own sound meanwhile, from 0 to 1. */
      left: number,
    ): Promise<boolean> {
      const wanted = (latest = {});
      try {
        const [video, separate] = await Promise.all([
          source,
          sounds.open(files),
        ]);
        if (latest !== wanted || signal.aborted) return false;
        const sound = heardInstead(video, separate, { left, seconds });
        player.set({ sound, seconds });
        return true;
      } catch (error) {
        if (latest === wanted && !signal.aborted) onFailure(error);
        return false;
      }
    },
    /**
     * Resolves as soon as anything can be heard. Some browsers wait until this
     * is called in a click.
     */
    awaken: () => context.resume().catch(() => {}),
    close() {
      controller.abort();
      player.close();
      sounds.close();
      own.then(
        ({ dispose }) => dispose(),
        () => {},
      );
      void context.close();
    },
  };
}
