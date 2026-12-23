import type {
  AudioCodec,
  EncodedPacket,
  Input,
  InputVideoTrack,
  Output,
  VideoCodec,
} from "mediabunny";
import { drawBlurredBackdrop } from "./backdrop";
import { createBlobFile } from "./blob-file";
import { createWindowedAudioPump } from "./export-audio-pump";
import { fastStart } from "./fast-start";
import { frameRect } from "./framing";
import {
  bitrateFor,
  canCopy,
  fillsFrame,
  frameFor,
  type JoinFacts,
} from "./join-plan";
import { joinSound } from "./join-sound";
import { MIX_RATE } from "./mix-audio";
import { NoAudioError } from "./no-audio-error";
import { openSound, type OpenedSound } from "./open-sound";
import { startsOf } from "./parts";
import type { SourceFile } from "./source-file";
import { openFilm } from "./source-film";
import { supervised, type Job } from "./supervised";

type Bunny = typeof import("mediabunny");
/** A video or a recording that becomes a part of something longer. */
export type Joining = { name: string } & Pick<
  SourceFile,
  "media" | "duration" | "width" | "height" | "audioOnly"
>;
type Film = Joining & { start: number; track: InputVideoTrack };

/** Nothing takes longer than this without any news, not even a big file. */
const SILENCE = 30_000;
const STEP_SECONDS = 0.5;
/** Better than what is exported later, so that nobody hears two losses. */
const SOUND_BITRATE = 256_000;
/** Times that differ by less than this are the same. */
const NEAR = 0.001;
/**
 * The first picture of a part is there so much earlier, so that a player that
 * is asked for its beginning never shows the one before, however times are
 * rounded in a file.
 */
const EARLY = 0.0002;
/** This many packets show in which order pictures are seen. */
const LOOKED_AT = 32;

const unreadable = (name: string, cause?: unknown) =>
  new Error(
    `This browser cannot read all of “${name}”. Save it as an H.264 MP4 file, or leave it out.`,
    { cause },
  );

const openInput = (bunny: Bunny, media: Blob) =>
  new bunny.Input({
    source: new bunny.BlobSource(media, { maxCacheSize: 8 * 1024 * 1024 }),
    // An uploaded file must never cause playlist URLs to be fetched.
    formats: bunny.ALL_FORMATS.filter((format) => format !== bunny.HLS),
  });

/** What has to be known about a video to join it with others. */
export async function lookInto(source: Joining): Promise<JoinFacts> {
  const { duration, width, height } = source;
  if (source.audioOnly) return { duration, width, height };
  const bunny = await import("mediabunny");
  const input = openInput(bunny, source.media);
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw unreadable(source.name);
    const encoding = await encodingOf(bunny, track, duration);
    return { duration, width, height, encoding };
  } finally {
    input.dispose();
  }
}

/** Says how pictures are encoded, if they can be moved the way they are. */
async function encodingOf(
  bunny: Bunny,
  track: InputVideoTrack,
  duration: number,
): Promise<string | undefined> {
  const sink = new bunny.EncodedPacketSink(track);
  const withoutData = { metadataOnly: true };
  const [config, last, ...shape] = await Promise.all([
    track.getDecoderConfig(),
    sink.getPacket(Infinity, withoutData),
    track.getCodec(),
    track.getRotation(),
    track.getFlip(),
    track.getDisplayWidth(),
    track.getDisplayHeight(),
    track.canBeTransparent(),
  ]);
  // What is seen after a video ends would be seen in the middle of the next.
  if (!config || !last || last.timestamp >= duration - NEAR) return;
  // What is seen before a video begins, or before its first complete picture,
  // would be seen at the end of the one before.
  let first: EncodedPacket | undefined;
  let looked = 0;
  for await (const packet of sink.packets(undefined, undefined, withoutData)) {
    first ??= packet;
    if (first.type !== "key" || packet.timestamp < first.timestamp) return;
    if (++looked === LOOKED_AT) break;
  }
  if (!first || first.timestamp < -NEAR) return;
  const { codec, codedWidth, codedHeight, colorSpace, description } = config;
  return JSON.stringify([
    ...shape,
    ...[codec, codedWidth, codedHeight, colorSpace ?? null],
    description ? [...bytesOf(description)] : null,
  ]);
}
const bytesOf = (data: AllowSharedBufferSource) =>
  ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    : new Uint8Array(data);

/**
 * Puts videos, or recordings without any, into one file, one after the other.
 * Everything happens on this device. Pictures are only encoded anew if they
 * were made in different ways.
 */
export async function joinSources(
  sources: readonly Joining[],
  {
    signal,
    onProgress,
  }: {
    signal: AbortSignal;
    /** From 0 to 1. */
    onProgress: (share: number) => void;
  },
): Promise<Blob> {
  const bunny = await import("mediabunny");
  const inputs: Input[] = [];
  const sounds: (OpenedSound | undefined)[] = [];
  let pump: ReturnType<typeof createWindowedAudioPump> | undefined;
  let output: Output | undefined;

  async function join({ check, touch }: Job): Promise<Blob> {
    const starts = startsOf(sources.map(({ duration }) => duration));
    const total = starts.at(-1)!;
    const films: Film[] = [];
    const facts: JoinFacts[] = [];
    for (const [index, source] of sources.entries()) {
      const start = starts[index];
      sounds.push(await soundOf(source, signal));
      check();
      touch();
      if (source.audioOnly) continue;
      const input = openInput(bunny, source.media);
      inputs.push(input);
      const track = await input.getPrimaryVideoTrack();
      check();
      if (!track) throw unreadable(source.name);
      const encoding = await encodingOf(bunny, track, source.duration);
      check();
      films.push({ ...source, start, track });
      facts.push({ ...source, encoding });
    }
    const pictures =
      films.length === 0
        ? undefined
        : canCopy(facts)
          ? await copied(bunny, films)
          : await encoded(bunny, films, facts, total, check);
    check();
    const isWebM = !!pictures && /^vp[89]$/.test(pictures.codec);
    const file = createBlobFile();
    output = new bunny.Output({
      format: isWebM
        ? new bunny.WebMOutputFormat()
        : // The index moves to the front afterwards, without copying the rest.
          new bunny.Mp4OutputFormat({ fastStart: false }),
      target: new bunny.StreamTarget(file.stream(), { chunked: true }),
    });
    pictures?.addTo(output);
    const sound = joinSound(
      sources.map(({ duration }, index) => ({
        duration,
        sound: sounds[index]?.reader,
      })),
    );
    if (sound) {
      const { numberOfChannels } = sound.metadata;
      const track = new bunny.AudioSampleSource({
        codec: await soundCodec(bunny, numberOfChannels, isWebM),
        quality: new bunny.Quality({ bitrate: SOUND_BITRATE }),
      });
      check();
      output.addAudioTrack(track);
      pump = createWindowedAudioPump({
        source: sound,
        startTime: 0,
        endTime: total,
        signal,
        makeSample({ planes, numberOfFrames }, timestamp) {
          const data = new Float32Array(numberOfFrames * numberOfChannels);
          for (const [channel, plane] of planes.entries())
            data.set(plane, channel * numberOfFrames);
          return new bunny.AudioSample({
            data,
            format: "f32-planar",
            sampleRate: MIX_RATE,
            numberOfChannels,
            timestamp,
          });
        },
        addSample: (sample) => track.add(sample),
        onActivity: touch,
      });
    }
    try {
      await output.start();
      // Side by side, half a second at a time, as players like to read them.
      for (let until = 0; until < total;) {
        until = Math.min(total, until + STEP_SECONDS);
        await Promise.all([
          pictures?.advanceUntil(until),
          pump?.advanceUntil(until),
        ]);
        check();
        touch();
        onProgress(until / total);
      }
      await pump?.finish();
      check();
      await output.finalize();
    } finally {
      await pictures?.close();
    }
    check();
    const joined = file.finish(isWebM ? "video/webm" : "video/mp4");
    return isWebM ? joined : fastStart(joined);
  }

  return supervised(join, {
    signal,
    silence: SILENCE,
    stuck: () =>
      new Error(
        "The browser stopped in the middle of these videos. Try again, or import one of them alone.",
      ),
    release() {
      for (const input of inputs) if (!input.disposed) input.dispose();
      for (const sound of sounds) sound?.dispose();
      pump?.cancel();
      if (output && !["finalized", "finalizing"].includes(output.state))
        void output.cancel().catch(() => {});
    },
  });
}

/** The sound of a part, or nothing if it has none. */
async function soundOf(
  { name, media, duration }: Joining,
  signal: AbortSignal,
): Promise<OpenedSound | undefined> {
  try {
    return await openSound(media, { duration, signal });
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof NoAudioError) return;
    throw unreadable(name, error);
  }
}
async function soundCodec(
  { canEncodeAudio, Quality }: Bunny,
  numberOfChannels: number,
  isWebM: boolean,
): Promise<AudioCodec> {
  const quality = new Quality({ bitrate: SOUND_BITRATE });
  const options = { sampleRate: MIX_RATE, numberOfChannels, quality };
  for (const codec of isWebM ? (["opus"] as const) : (["aac", "opus"] as const))
    if (await canEncodeAudio(codec, options)) return codec;
  throw new Error(
    "This browser cannot write the sound of a video. Join them in a current version of Chrome, Edge, Firefox or Safari.",
  );
}

/** When the first picture of a part comes. */
const beginOf = ({ start }: Film) => Math.max(0, start - EARLY);

/** The pictures of all videos on their way into a file. */
type Pictures = {
  codec: VideoCodec;
  addTo: (output: Output) => void;
  /** Goes on up to this moment of the finished file, in seconds. */
  advanceUntil: (until: number) => Promise<void>;
  close: () => Promise<void>;
};
/** Takes things in the order of their times, and only as far as needed. */
function untilTime<T extends { time: number }>(
  things: AsyncGenerator<T, void>,
  add: (thing: T) => Promise<void>,
): Pick<Pictures, "advanceUntil" | "close"> {
  let waiting: T | undefined;
  return {
    async advanceUntil(until) {
      for (;;) {
        waiting ??= (await things.next()).value ?? undefined;
        if (!waiting || waiting.time >= until) return;
        const now = waiting;
        waiting = undefined;
        await add(now);
      }
    },
    close: async () => void (await things.return()),
  };
}

/** Moves pictures without changing them. */
async function copied(bunny: Bunny, films: readonly Film[]): Promise<Pictures> {
  const [{ track }] = films;
  const [codec, decoderConfig, rotation] = await Promise.all([
    track.getCodec(),
    track.getDecoderConfig(),
    track.getRotation(),
  ]);
  if (!codec || !decoderConfig) throw unreadable(films[0].name);
  async function* packets() {
    let sequenceNumber = 0;
    for (const film of films) {
      let isFirst = true;
      const sink = new bunny.EncodedPacketSink(film.track);
      for await (const packet of sink.packets()) {
        // Each video is seen from the moment when the one before is over.
        const time = isFirst ? beginOf(film) : film.start + packet.timestamp;
        isFirst = false;
        sequenceNumber++;
        yield {
          time,
          packet: packet.clone({ timestamp: time, sequenceNumber }),
        };
      }
    }
  }
  const source = new bunny.EncodedVideoPacketSource(codec);
  return {
    codec,
    addTo: (output) => void output.addVideoTrack(source, { rotation }),
    ...untilTime(packets(), ({ packet }) =>
      source.add(packet, { decoderConfig }),
    ),
  };
}

/** Draws all pictures into the same frame, and encodes them anew. */
async function encoded(
  bunny: Bunny,
  films: readonly Film[],
  facts: readonly JoinFacts[],
  seconds: number,
  check: () => void,
): Promise<Pictures> {
  const frame = frameFor(facts);
  const quality = new bunny.Quality({ bitrate: bitrateFor(frame, seconds) });
  const codecs = ["avc", "vp9", "vp8"] as const;
  let codec: VideoCodec | undefined;
  for (const candidate of codecs)
    if (await bunny.canEncodeVideo(candidate, { ...frame, quality })) {
      codec = candidate;
      break;
    }
  if (!codec)
    throw new Error(
      "These videos were made in different ways, and this browser cannot write new ones. Join them in a current version of Chrome, Edge, Firefox or Safari.",
    );
  const canvas = document.createElement("canvas");
  Object.assign(canvas, frame);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable.");
  context.imageSmoothingQuality = "high";
  async function* pictures() {
    for (const film of films) {
      const { name, track, start, duration } = film;
      const opened = await openFilm(bunny, track, check);
      if (!opened) throw unreadable(name);
      const pictures = opened.all();
      let before = -1;
      try {
        for (;;) {
          const picture = await pictures.next().catch((error) => {
            check();
            throw unreadable(name, error);
          });
          if (!picture || picture.began >= duration - NEAR) break;
          const isFirst = before < 0;
          const began = isFirst ? 0 : picture.began;
          const ends = Math.min(duration, picture.began + picture.duration);
          // Whatever is over before a video begins, players leave out.
          if (ends <= 0 || began <= before) continue;
          drawPart(context!, picture.canvas, frame);
          const time = isFirst ? beginOf(film) : start + began;
          yield { time, duration: start + ends - time, isFirst };
          before = began;
        }
      } finally {
        await pictures.close();
      }
      if (before < 0) throw unreadable(name);
    }
  }
  const source = new bunny.CanvasSource(canvas, {
    codec,
    quality,
    // An editor goes to and fro a lot.
    keyFrameInterval: 1,
  });
  return {
    codec,
    addTo: (output) => void output.addVideoTrack(source),
    ...untilTime(pictures(), ({ time, duration, isFirst }) =>
      source.add(time, duration, { keyFrame: isFirst }),
    ),
  };
}

/** Shows all of a picture, on a blurred copy of itself where it leaves room. */
function drawPart(
  context: CanvasRenderingContext2D,
  picture: HTMLCanvasElement,
  frame: { width: number; height: number },
) {
  const { width, height } = frame;
  const placed = (mode: "fill" | "fit") =>
    frameRect(picture.width, picture.height, width, height, mode);
  const isFull = fillsFrame(picture, frame);
  if (!isFull)
    drawBlurredBackdrop(context, picture, placed("fill"), width, height, []);
  const { sx, sy, sw, sh, dx, dy, dw, dh } = placed(isFull ? "fill" : "fit");
  context.drawImage(picture, sx, sy, sw, sh, dx, dy, dw, dh);
}
