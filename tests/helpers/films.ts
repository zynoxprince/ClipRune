import {
  BufferTarget,
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
  type Rotation,
} from "mediabunny";

type Picture = { time: number; key?: boolean };
export type Making = {
  codec?: "avc" | "vp9";
  width?: number;
  height?: number;
  rotation?: Rotation;
  /** In the order in which they are stored. */
  pictures?: Picture[];
  rate?: number;
  /** What the pictures are made of, to tell them apart later. */
  content?: number;
  /** Says how an encoder was set up. */
  setup?: number;
};
/** Ten pictures in one second. */
export const steady: Picture[] = Array.from({ length: 10 }, (_, index) => ({
  time: index / 10,
  key: index % 5 === 0,
}));

/** A film without sound. Nothing can be seen in it, but it has all its times. */
export async function film({
  codec = "avc",
  width = 64,
  height = 36,
  rotation = 0,
  pictures = steady,
  rate = 10,
  content = 1,
  setup = 0xce,
}: Making = {}): Promise<Blob> {
  const target = new BufferTarget();
  const format =
    codec === "avc" ? new Mp4OutputFormat() : new WebMOutputFormat();
  const output = new Output({ format, target });
  const video = new EncodedVideoPacketSource(codec);
  output.addVideoTrack(video, { rotation });
  await output.start();
  const decoderConfig = {
    codec: codec === "avc" ? "avc1.42001e" : "vp09.00.10.08",
    codedWidth: width,
    codedHeight: height,
    ...(codec === "avc" && {
      description: new Uint8Array([
        ...[1, 0x42, 0, 30, 0xff, 0xe1, 0, 4, 0x67, 0x42, 0, 30],
        ...[1, 0, 2, 0x68, setup],
      ]),
    }),
  };
  for (const [index, { time, key = false }] of pictures.entries()) {
    const unit = [key ? 0x65 : 0x41, content, index];
    const data = new Uint8Array(
      codec === "avc" ? [0, 0, 0, unit.length, ...unit] : unit,
    );
    await video.add(
      new EncodedPacket(data, key ? "key" : "delta", time, 1 / rate),
      { decoderConfig },
    );
  }
  await output.finalize();
  return new Blob([target.buffer!], { type: format.mimeType });
}
