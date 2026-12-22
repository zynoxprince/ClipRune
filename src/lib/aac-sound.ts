import type { InputAudioTrack, InputVideoTrack, Output } from "mediabunny";
import { createBlobFile } from "./blob-file";
import { ExportSizeLimitError } from "./export-budget";
import { fastStart } from "./fast-start";
import { fileSize } from "./file-size";
import { toAac } from "./transcode";

type Bunny = typeof import("mediabunny");
/** How much of the progress the converter gets. Copying is fast. */
const CONVERTING = 0.85;

/**
 * Gives a finished MP4 a soundtrack in AAC, for browsers that cannot encode
 * one. Only the sound goes through the converter. The picture is copied packet
 * by packet, so it stays exactly as it is and needs hardly any memory.
 */
export async function withAacSound(
  video: Blob,
  onProgress: (progress: number) => void,
  signal: AbortSignal,
  { maxOutputBytes }: { maxOutputBytes: number },
): Promise<Blob> {
  const bunny = await import("mediabunny");
  const open = (blob: Blob) =>
    new bunny.Input({
      source: new bunny.BlobSource(blob, { maxCacheSize: 8 * 1024 * 1024 }),
      formats: [bunny.MP4],
    });
  const original = open(video);
  const inputs = [original];
  let output: Output | undefined;
  try {
    const picture = await original.getPrimaryVideoTrack();
    const recorded = await original.getPrimaryAudioTrack();
    if (!picture || !recorded)
      throw new Error("The encoded video lost its picture or its sound.");
    const converted = open(
      await toAac(
        await soundOnly(bunny, recorded, signal),
        (share) => onProgress(share * CONVERTING),
        signal,
      ),
    );
    inputs.push(converted);
    const sound = await converted.getPrimaryAudioTrack();
    if (!sound) throw new Error("The converted sound cannot be read.");

    const file = createBlobFile();
    output = new bunny.Output({
      format: new bunny.Mp4OutputFormat({ fastStart: false }),
      target: new bunny.StreamTarget(file.stream(), { chunked: true }),
    });
    const duration = await picture.computeDuration();
    await join(bunny, output, picture, sound, (time) => {
      signal.throwIfAborted();
      const copied = Math.min(1, Math.max(0, time / duration));
      onProgress(CONVERTING + (1 - CONVERTING) * copied);
    });
    const joined = file.finish("video/mp4");
    if (joined.size > maxOutputBytes)
      throw new ExportSizeLimitError(
        maxOutputBytes,
        `This video got larger than the ${fileSize(maxOutputBytes)} that are possible here. Shorten the clip or choose 720p resolution.`,
      );
    const result = await fastStart(joined);
    signal.throwIfAborted();
    return result;
  } finally {
    if (output && output.state !== "finalized")
      void output.cancel().catch(() => {});
    for (const input of inputs) input.dispose();
  }
}

/**
 * A small file with nothing but the sound, as it was encoded. The converter
 * leaves out what encoders put in front of the sound, but only from a WebM.
 */
async function soundOnly(
  bunny: Bunny,
  track: InputAudioTrack,
  signal: AbortSignal,
) {
  const target = new bunny.BufferTarget();
  const output = new bunny.Output({
    format: new bunny.WebMOutputFormat(),
    target,
  });
  const source = new bunny.EncodedAudioPacketSource("opus");
  output.addAudioTrack(source);
  await output.start();
  const decoderConfig = (await track.getDecoderConfig()) ?? undefined;
  for await (const packet of new bunny.EncodedPacketSink(track).packets()) {
    signal.throwIfAborted();
    await source.add(packet, { decoderConfig });
  }
  await output.finalize();
  return new Blob([target.buffer!]);
}

/** Copies picture and sound side by side, as players like to read them. */
async function join(
  bunny: Bunny,
  output: Output,
  picture: InputVideoTrack,
  sound: InputAudioTrack,
  onCopied: (time: number) => void,
) {
  const [videoConfig, audioConfig] = await Promise.all([
    picture.getDecoderConfig(),
    sound.getDecoderConfig(),
  ]);
  const video = new bunny.EncodedVideoPacketSource("avc");
  const audio = new bunny.EncodedAudioPacketSource("aac");
  output.addVideoTrack(video, { frameRate: 30 });
  output.addAudioTrack(audio);
  await output.start();
  const heard = new bunny.EncodedPacketSink(sound).packets();
  try {
    let next = await heard.next();
    const copySound = async (until: number) => {
      for (; !next.done && next.value.timestamp < until;) {
        await audio.add(next.value, {
          decoderConfig: audioConfig ?? undefined,
        });
        next = await heard.next();
      }
    };
    for await (const packet of new bunny.EncodedPacketSink(picture).packets()) {
      await copySound(packet.timestamp);
      await video.add(packet, { decoderConfig: videoConfig ?? undefined });
      onCopied(packet.timestamp);
    }
    video.close();
    await copySound(Infinity);
    audio.close();
  } finally {
    await heard.return(undefined);
  }
  await output.finalize();
}
