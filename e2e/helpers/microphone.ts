import type { Page } from "@playwright/test";

/** When somebody talks, in seconds of the video that plays meanwhile. */
export type Said = readonly (readonly [from: number, to: number])[];

/** Five of them in a second, as anything steadier would only be some noise. */
const SYLLABLE = { every: 0.2, lasts: 0.15 };

/**
 * A microphone in a quiet room with somebody whose voice is a single pitch, and
 * who begins to talk with every recording: the first time like the first of
 * these, then like the next one. Call it before the page opens.
 */
export const microphone = (
  page: Page,
  said: readonly Said[],
  frequency = 1000,
  /** How far noise goes to either side, where 1 is as loud as possible. */
  noise = 1 / 2000,
) =>
  page.addInitScript(
    ([said, frequency, loudest, { every, lasts }]) => {
      let volume: GainNode;
      let count = 0;
      navigator.mediaDevices.getUserMedia = async () => {
        const context = new AudioContext();
        const microphone = context.createMediaStreamDestination();
        const tone = context.createOscillator();
        tone.frequency.value = frequency;
        volume = context.createGain();
        volume.gain.value = 0;
        tone.connect(volume).connect(microphone);
        tone.start();
        // Without any noise, all that there is would be taken for it.
        const room = context.createBufferSource();
        room.buffer = context.createBuffer(1, 2 * context.sampleRate, 48_000);
        const noise = room.buffer.getChannelData(0);
        for (let at = 0; at < noise.length; at++)
          noise[at] = (Math.random() * 2 - 1) * loudest;
        room.loop = true;
        room.connect(microphone);
        room.start();
        void context.resume();
        return microphone.stream;
      };
      const { start } = MediaRecorder.prototype;
      MediaRecorder.prototype.start = async function (...rest) {
        const video = document.querySelector("video")!;
        let begin = video.currentTime;
        // On a busy machine, the video only goes to its place after this.
        const follow = () => (begin = video.currentTime);
        video.addEventListener("seeking", follow);
        start.apply(this, rest);
        // Whoever talks about a picture has to see it first.
        while (video.paused || video.currentTime < begin + 0.05)
          await new Promise((resolve) => setTimeout(resolve, 5));
        video.removeEventListener("seeking", follow);
        const now = volume.context.currentTime + begin - video.currentTime;
        for (const [from, to] of said[Math.min(count++, said.length - 1)])
          for (let at = from; at < to - 0.001; at += every) {
            volume.gain.setValueAtTime(0.3, now + at);
            volume.gain.setValueAtTime(0, now + Math.min(to, at + lasts));
          }
      };
    },
    [said, frequency, noise, SYLLABLE] as const,
  );
