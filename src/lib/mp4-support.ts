/** Whether this browser writes MP4 without the help of a converter. */
export async function writesMp4(): Promise<boolean> {
  const { canEncodeAudio, canEncodeVideo } = await import("mediabunny");
  const [pictures, sound] = await Promise.all([
    canEncodeVideo("avc", { width: 1080, height: 1920, frameRate: 30 }),
    canEncodeAudio("aac", { sampleRate: 48_000, numberOfChannels: 2 }),
  ]);
  return pictures && sound;
}
