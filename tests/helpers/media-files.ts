import {
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedVideoPacketSource,
  Output,
  type AudioCodec,
  type OutputFormat,
} from "mediabunny";

const ascii = (text: string) => [...text].map((letter) => letter.charCodeAt(0));
const SAMPLE_RATE = 48_000;
const silence = (frames: number, bytes: number) =>
  Array.from({ length: frames * bytes }, () => 0);
/** How the pictures of a tiny film are made: 64 by 36 of them. */
const PICTURES = {
  avc: {
    codec: "avc1.42c01e",
    description: [
      ...[1, 0x42, 0xc0, 30, 0xff, 0xe1, 0, 8],
      ...[0x67, 0x42, 0xc0, 30, 0xda, 0x11, 0xfe, 0x74],
      ...[1, 0, 4, 0x68, 0xce, 0x3c, 0x80],
    ],
    packet: (index: number) => [0, 0, 0, 4, 0x65, 0x88, 1, index],
  },
  vp9: {
    codec: "vp09.00.10.08",
    description: undefined,
    packet: (index: number) => [0x82, 0x49, 0x83, 0x42, index],
  },
};
const SOUNDS: Partial<
  Record<
    AudioCodec,
    { codec: string; description?: number[]; packet: number[] }
  >
> = {
  aac: {
    codec: "mp4a.40.2",
    description: [0x11, 0x90],
    packet: [0x21, 1, 2, 3],
  },
  opus: {
    codec: "opus",
    description: [
      ...ascii("OpusHead"),
      ...[1, 2, 0, 0, 0x80, 0xbb, 0, 0, 0, 0, 0],
    ],
    packet: [0xfc, 1, 2, 3],
  },
  ac3: {
    codec: "ac-3",
    packet: [0x0b, 0x77, 0, 0, 0x14, 0x40, 0x43, 0xe0, 0, 0, 0, 0],
  },
  // A fifth of a second on two sides, with four bytes per sample.
  "pcm-s32": { codec: "pcm-s32", packet: silence(SAMPLE_RATE / 5, 8) },
  "pcm-s32be": { codec: "pcm-s32be", packet: silence(SAMPLE_RATE / 5, 8) },
};

/** One second to see, to hear, or both, that is not worth decoding. */
export async function makeMedia(
  format: OutputFormat,
  {
    picture,
    sound,
    title,
    type = format.mimeType,
  }: {
    picture?: keyof typeof PICTURES;
    sound?: "aac" | "opus" | "ac3" | "pcm-s32" | "pcm-s32be";
    title?: string;
    type?: string;
  },
): Promise<Blob> {
  const target = new BufferTarget();
  const output = new Output({ format, target });
  if (title) output.setMetadataTags({ title });
  const pictures = picture && new EncodedVideoPacketSource(picture);
  const sounds = sound && new EncodedAudioPacketSource(sound);
  if (pictures) output.addVideoTrack(pictures);
  if (sounds) output.addAudioTrack(sounds);
  await output.start();
  for (let index = 0; index < 5; index++) {
    if (picture) {
      const { codec, description, packet } = PICTURES[picture];
      await pictures!.add(
        new EncodedPacket(
          new Uint8Array(packet(index)),
          ...(["key", index / 5, 1 / 5] as const),
        ),
        {
          decoderConfig: {
            ...{ codec, codedWidth: 64, codedHeight: 36 },
            ...(description && { description: new Uint8Array(description) }),
          },
        },
      );
    }
    if (sound) {
      const { codec, description, packet } = SOUNDS[sound]!;
      await sounds!.add(
        new EncodedPacket(
          new Uint8Array(packet),
          ...(["key", index / 5, 1 / 5] as const),
        ),
        {
          decoderConfig: {
            ...{ codec, numberOfChannels: 2, sampleRate: SAMPLE_RATE },
            ...(description && { description: new Uint8Array(description) }),
          },
        },
      );
    }
  }
  await output.finalize();
  return new Blob([target.buffer!], { type });
}

/** The same file with another name in it, such as the one of a codec. */
export async function renamed(file: Blob, from: string, to: string) {
  const bytes = Buffer.from(await file.arrayBuffer());
  // The first one can be in a list of what may be in there.
  const at = bytes.lastIndexOf(from, bytes.length, "latin1");
  if (at < 0) throw new Error(`There is no ${from} in this file.`);
  bytes.write(to, at, "latin1");
  return new Blob([bytes], { type: file.type });
}
