import type { EncodedPacket, Output } from "mediabunny";
import { toAac } from "./transcode";

type Bunny = typeof import("mediabunny");
/** Something that puts its sound into a video while the picture goes on. */
export type SoundTrack = {
  advanceUntil: (seconds: number) => Promise<void>;
  /** All that is left. */
  finish: () => Promise<void>;
};
export type AacSound = Awaited<ReturnType<typeof openAacSound>>;

/**
 * Turns sound into AAC for browsers that cannot encode it themselves. It is
 * then ready to be put into a video packet by packet. The converter leaves out
 * what encoders put in front of the sound, but only from a WebM.
 */
export async function openAacSound(
  bunny: Bunny,
  webm: Blob,
  onProgress: (progress: number) => void,
  signal: AbortSignal,
) {
  const input = new bunny.Input({
    source: new bunny.BlobSource(await toAac(webm, onProgress, signal)),
    formats: [bunny.MP4],
  });
  try {
    const track = await input.getPrimaryAudioTrack();
    const decoderConfig = await track?.getDecoderConfig();
    if (!track || !decoderConfig)
      throw new Error("The converted sound cannot be read.");
    const packets = new bunny.EncodedPacketSink(track).packets();
    return {
      /** Once, and before the file is started. */
      addTo(video: Output): SoundTrack {
        const source = new bunny.EncodedAudioPacketSource("aac");
        video.addAudioTrack(source);
        let next: EncodedPacket | undefined;
        const advanceUntil = async (seconds: number) => {
          for (;;) {
            next ??= (await packets.next()).value ?? undefined;
            if (!next || next.timestamp >= seconds) return;
            await source.add(next, { decoderConfig });
            next = undefined;
          }
        };
        return {
          advanceUntil,
          async finish() {
            await advanceUntil(Infinity);
            source.close();
          },
        };
      },
      dispose: () => input.dispose(),
    };
  } catch (error) {
    input.dispose();
    throw error;
  }
}
