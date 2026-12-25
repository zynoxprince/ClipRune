import type { AudioCodec } from "mediabunny";
import { createBlobFile } from "./blob-file";
import {
  colorsOf,
  PICTURES,
  sidesOf,
  SOUND,
  SOUND_BITRATE,
  type Film,
} from "./convert-commands";
import type { Taker } from "./converter";
import { bitrateFor } from "./join-plan";
import { MIX_RATE } from "./mix-audio";

type Bunny = typeof import("mediabunny");
type Bytes = Uint8Array<ArrayBuffer>;

/** So much of the sound becomes a sample at once. */
const SAMPLE_FRAMES = 4096;
/** How long a file may be that does not tell. */
const LONG = 4 * 60 * 60;

/** Cuts what comes in pieces of any length into blocks that have the same. */
export function inBlocks(size: number, take: (block: Bytes) => Promise<void>) {
  let block = new Uint8Array(size);
  let filled = 0;
  return {
    async add(piece: Bytes) {
      for (let at = 0; at < piece.length;) {
        const part = piece.subarray(at, at + size - filled);
        at += part.length;
        block.set(part, filled);
        filled += part.length;
        if (filled < size) return;
        const full = block;
        block = new Uint8Array(size);
        filled = 0;
        await take(full);
      }
    },
    /** What was too little for a whole one. */
    rest: () => block.slice(0, filled),
  };
}

async function firstOf<T>(
  choices: readonly T[],
  works: (choice: T) => Promise<boolean>,
): Promise<T | undefined> {
  for (const choice of choices) if (await works(choice)) return choice;
}

/**
 * Takes pictures and sound as they are after decoding, and lets the browser
 * write a file with them. Most devices have a part of their own for that.
 * Nothing if this one cannot do it.
 */
export async function openRawEncoder(
  bunny: Bunny,
  film: Film,
  onProgress: (share: number) => void,
) {
  const { picture, sound, duration } = film;
  const { width, height, rate } = picture;
  const size = { width, height };
  const quality = new bunny.Quality({
    bitrate: bitrateFor(size, duration ?? LONG),
  });
  const codec = await firstOf(["avc", "vp9", "vp8"] as const, (codec) =>
    bunny.canEncodeVideo(codec, { ...size, quality }),
  );
  if (!codec) return;
  const asWebM = codec !== "avc";
  const soundQuality = new bunny.Quality({ bitrate: SOUND_BITRATE });
  const numberOfChannels = sound ? sidesOf(sound) : 0;
  const soundCodecs: AudioCodec[] = asWebM ? ["opus"] : ["aac", "opus"];
  const soundCodec =
    sound &&
    (await firstOf(soundCodecs, (codec) =>
      bunny.canEncodeAudio(codec, {
        ...{ numberOfChannels, sampleRate: MIX_RATE },
        quality: soundQuality,
      }),
    ));
  if (sound && !soundCodec) return;

  const file = createBlobFile("then try again");
  const output = new bunny.Output({
    format: asWebM
      ? new bunny.WebMOutputFormat()
      : // The index moves to the front afterwards, without copying the rest.
        new bunny.Mp4OutputFormat({ fastStart: false }),
    target: new bunny.StreamTarget(file.stream(), { chunked: true }),
  });
  const pictures = new bunny.VideoSampleSource({
    ...{ codec, quality },
    // An editor goes to and fro a lot.
    keyFrameInterval: 1,
  });
  output.addVideoTrack(pictures);
  const sounds = soundCodec
    ? new bunny.AudioSampleSource({ codec: soundCodec, quality: soundQuality })
    : undefined;
  if (sounds) output.addAudioTrack(sounds);
  await output.start();

  const colorSpace = colorsOf(picture);
  const seconds = rate.seconds / rate.pictures;
  let seen = 0;
  const frames = inBlocks((width * height * 3) / 2, async (data) => {
    const sample = new bunny.VideoSample(data, {
      ...{ format: "I420", codedWidth: width, codedHeight: height },
      ...{ timestamp: seen * seconds, duration: seconds, colorSpace },
    });
    seen++;
    await pictures.add(sample);
    sample.close();
    if (duration) onProgress(Math.min(1, (seen * seconds) / duration));
  });
  const frameBytes = numberOfChannels * Float32Array.BYTES_PER_ELEMENT;
  let before = 0;
  async function hear(data: Bytes) {
    const sample = new bunny.AudioSample({
      ...{ data, format: "f32", numberOfChannels },
      ...{ sampleRate: MIX_RATE, timestamp: before / MIX_RATE },
    });
    before += data.length / frameBytes;
    await sounds!.add(sample);
    sample.close();
  }
  const samples = inBlocks(SAMPLE_FRAMES * frameBytes, hear);
  const outputs: Record<string, Taker> = {
    [PICTURES]: ({ data }) => frames.add(data),
    ...(sounds && { [SOUND]: ({ data }) => samples.add(data) }),
  };
  return {
    outputs,
    /** The file, or nothing if there was no picture. */
    async finish(): Promise<Blob | undefined> {
      if (!seen) return;
      const rest = samples.rest();
      if (rest.length) await hear(rest);
      await output.finalize();
      return file.finish(asWebM ? "video/webm" : "video/mp4");
    },
    close: () => {
      if (output.state !== "finalized") void output.cancel().catch(() => {});
    },
  };
}
