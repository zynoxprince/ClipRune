import { createFineWave } from "../lib/fine-wave";
import type { MatchRequest, MatchResponse } from "../lib/match-sounds";
import { NoAudioError } from "../lib/no-audio-error";
import { fitSounds } from "../lib/sound-fit";
import { createMarks, type Marks } from "../lib/sound-marks";
import { createSideMeter } from "../lib/sound-sides";
import { streamSpeech16k } from "../lib/speech-stream";
import { createSoundProfile, SOUND_RATE } from "../lib/waveform";

/** What it takes to find each sound in another one. */
const known = new Map<number, Marks>();
/** What it is listening to right now. */
const running = new Map<number, AbortController>();

// Its owner terminates it to cancel. Several files are read at the same time.
self.onmessage = async ({ data }: MessageEvent<MatchRequest>) => {
  const { id } = data;
  if (data.type === "stop") return running.get(id)?.abort();
  const post = (message: MatchResponse) => self.postMessage(message);
  try {
    if (data.type === "listen") {
      const { source, duration } = data;
      const controller = new AbortController();
      running.set(id, controller);
      const frames = Math.max(1, Math.round(duration * SOUND_RATE));
      const profile = createSoundProfile(frames);
      const fine = createFineWave(duration);
      const marks = createMarks(duration);
      const sides = createSideMeter();
      let reported = 0;
      await streamSpeech16k(source, {
        duration,
        signal: controller.signal,
        onPlanes: sides.add,
        onChunk(samples, startFrame) {
          profile.add(samples, startFrame);
          fine.add(samples);
          marks.add(samples);
          const share = (startFrame + samples.length) / frames;
          if (share - reported < 0.01) return;
          reported = share;
          post({ id, type: "progress", share });
        },
      });
      known.set(id, marks.finish());
      const heard = {
        ...{ waveform: profile.finish(), fine: fine.finish() },
        isUneven: sides.areUnlike(),
      };
      return post({ id, type: "heard", heard });
    }
    const [video, recording] = [data.video, data.recording].map((sound) => {
      const marks = known.get(sound);
      if (!marks) throw new Error("Nobody has listened to this yet.");
      return marks;
    });
    post({ id, type: "found", fits: fitSounds(video, recording, data.breaks) });
  } catch (error) {
    post({
      ...{ id, type: "failed" },
      message: error instanceof Error ? error.message : "Nothing was heard.",
      isSilent: error instanceof NoAudioError,
    });
  } finally {
    running.delete(id);
  }
};
