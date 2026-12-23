import type { ListenRequest, ListenResponse } from "../lib/listen";
import { NoAudioError } from "../lib/no-audio-error";
import { SoundUnsupportedError } from "../lib/open-sound";
import { streamSpeech16k } from "../lib/speech-stream";
import { createSoundProfile, SOUND_RATE } from "../lib/waveform";

// One worker reads one source; its owner terminates it to cancel.
self.onmessage = async ({ data }: MessageEvent<ListenRequest>) => {
  const post = (message: ListenResponse) => self.postMessage(message);
  try {
    const { source, duration, excerpt } = data;
    const seconds = excerpt?.duration ?? duration;
    const frames = Math.max(1, Math.round(seconds * SOUND_RATE));
    const profile = createSoundProfile(frames);
    let reported = 0;
    await streamSpeech16k(source, {
      duration,
      excerpt,
      signal: new AbortController().signal,
      onChunk(samples, startFrame) {
        profile.add(samples, startFrame);
        const share = (startFrame + samples.length) / frames;
        if (share - reported < 0.01) return;
        reported = share;
        post({ type: "progress", share });
      },
    });
    post({ type: "heard", waveform: profile.finish() });
  } catch (error) {
    post({
      type: "failed",
      message:
        error instanceof Error ? error.message : "The audio could not be read.",
      untimed: !(error instanceof SoundUnsupportedError),
      silent: error instanceof NoAudioError,
    });
  }
};
