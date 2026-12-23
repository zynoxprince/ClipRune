import { MIX_RATE } from "./mix-audio";

/** All of a file's sound in memory, at the rate that everything is mixed at. */
export async function decodeAudio(
  file: Blob,
  /** What it is for, in the words of whoever has chosen it. */
  as = "music",
): Promise<AudioBuffer> {
  try {
    // The context's own rate is what sound gets resampled to.
    return await new OfflineAudioContext(2, 1, MIX_RATE).decodeAudioData(
      await file.arrayBuffer(),
    );
  } catch {
    throw new Error(
      `This browser cannot read this file as ${as}. Try an MP3, M4A or WAV file.`,
    );
  }
}

/** One or two of its channels. What more there is, nobody would hear. */
export const channelsOf = (buffer: AudioBuffer): Float32Array[] =>
  Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, index) =>
    buffer.getChannelData(index),
  );

/** The length of a file without decoding it; 0 if the browser cannot tell. */
export function readSeconds(file: Blob): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio();
    const url = URL.createObjectURL(file);
    const finish = () => {
      clearTimeout(timer);
      const seconds = audio.duration;
      audio.removeAttribute("src");
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(seconds) ? seconds : 0);
    };
    const timer = setTimeout(finish, 5000);
    audio.preload = "metadata";
    audio.onloadedmetadata = finish;
    audio.onerror = finish;
    audio.src = url;
  });
}
