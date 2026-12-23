import type {
  EncodedPacket,
  EncodedPacketSink,
  InputVideoTrack,
  Output,
  VideoCodec,
} from "mediabunny";
import { drawBlurredBackdrop } from "./backdrop";
import { frameRect } from "./framing";
import { bitrateFor, fillsFrame } from "./join-plan";
import { openFilm } from "./source-film";

export type Bunny = typeof import("mediabunny");
type Size = { width: number; height: number };
/** A video, or a stretch of one, on its way into another file. */
export type Film = {
  name: string;
  track: InputVideoTrack;
  /** When it begins in its own file, */
  from: number;
  /** and in the finished one. */
  start: number;
  duration: number;
};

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

export const unreadable = (name: string, cause?: unknown) =>
  new Error(
    `This browser cannot read all of “${name}”. Save it as an H.264 MP4 file, or leave it out.`,
    { cause },
  );

/** What a stretch begins with, and what else follows it in its own file. */
async function edgesOf(
  sink: EncodedPacketSink,
  { from, duration }: Omit<Film, "start">,
  options?: { metadataOnly: boolean },
) {
  const until = from + duration;
  // A part of a joined file begins with a complete picture.
  const partAt = (time: number) => sink.getKeyPacket(time + NEAR / 2, options);
  const [first, last] = await Promise.all([
    from ? partAt(from) : sink.getFirstPacket(options),
    sink.getPacket(Infinity, options),
  ]);
  const goesOn = !!last && last.timestamp >= until - NEAR;
  const next = goesOn ? await partAt(until) : undefined;
  return { first: first ?? undefined, next: next ?? undefined, goesOn };
}

/** Whether a picture is complete, and nothing that comes later goes before it. */
async function opens(sink: EncodedPacketSink, first: EncodedPacket) {
  if (first.type !== "key") return false;
  let looked = 0;
  for await (const { timestamp } of sink.packets(first, undefined, {
    metadataOnly: true,
  })) {
    if (timestamp < first.timestamp) return false;
    if (++looked === LOOKED_AT) break;
  }
  return true;
}

/** Says how pictures are encoded, if they can be moved the way they are. */
export async function encodingOf(
  bunny: Bunny,
  film: Omit<Film, "start">,
): Promise<string | undefined> {
  const { track, from, duration } = film;
  const sink = new bunny.EncodedPacketSink(track);
  const withoutData = { metadataOnly: true };
  const [config, { first, next, goesOn }, ...shape] = await Promise.all([
    track.getDecoderConfig(),
    edgesOf(sink, film, withoutData),
    track.getCodec(),
    track.getRotation(),
    track.getFlip(),
    track.getDisplayWidth(),
    track.getDisplayHeight(),
    track.canBeTransparent(),
  ]);
  if (!config || !first) return;
  // What is seen before a video begins, or before its first complete picture,
  // would be seen at the end of the one before.
  if (first.timestamp < from - NEAR || !(await opens(sink, first))) return;
  // What is seen after it ends would be seen in the middle of the next one,
  // unless another part begins exactly there.
  if (goesOn) {
    if (!next || next.timestamp < from + duration - NEAR) return;
    if (!(await opens(sink, next))) return;
  }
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

/** When the first picture of a part comes. */
const beginOf = ({ start }: Film) => Math.max(0, start - EARLY);

/** The pictures of all videos on their way into a file. */
export type Pictures = {
  codec: VideoCodec;
  addTo: (output: Output) => void;
  /** Goes on up to this moment of the finished file, in seconds. */
  advanceUntil: (until: number) => Promise<void>;
  close: () => Promise<void>;
};
/** Browsers read H.264 from an MP4 file, and VP8 and VP9 from a WebM one. */
export const isWebM = ({ codec }: Pick<Pictures, "codec">) =>
  /^vp[89]$/.test(codec);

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
export async function copied(
  bunny: Bunny,
  films: readonly Film[],
): Promise<Pictures> {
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
      const sink = new bunny.EncodedPacketSink(film.track);
      const { first, next } = await edgesOf(sink, film);
      let isFirst = true;
      for await (const packet of sink.packets(first, next)) {
        // Each video is seen from the moment when the one before is over.
        const time = isFirst
          ? beginOf(film)
          : film.start + packet.timestamp - film.from;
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
    ...untilTime(packets(), ({ packet }: { packet: EncodedPacket }) =>
      source.add(packet, { decoderConfig }),
    ),
  };
}

/** Draws all pictures into the same frame, and encodes them anew. */
export async function encoded(
  bunny: Bunny,
  films: readonly Film[],
  {
    frame,
    seconds,
    codecs = ["avc", "vp9", "vp8"],
    check,
  }: {
    frame: Size;
    /** How long the finished file is, which decides how big it can get. */
    seconds: number;
    /** The first one of these that this browser can write is used. */
    codecs?: readonly VideoCodec[];
    check: () => void;
  },
): Promise<Pictures | undefined> {
  const quality = new bunny.Quality({ bitrate: bitrateFor(frame, seconds) });
  let codec: VideoCodec | undefined;
  for (const candidate of codecs)
    if (await bunny.canEncodeVideo(candidate, { ...frame, quality })) {
      codec = candidate;
      break;
    }
  if (!codec) return;
  const canvas = document.createElement("canvas");
  Object.assign(canvas, frame);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is unavailable.");
  context.imageSmoothingQuality = "high";
  async function* pictures() {
    for (const film of films) {
      const { name, track, from, start, duration } = film;
      const opened = await openFilm(bunny, track, check);
      if (!opened) throw unreadable(name);
      const pictures = opened.all(from);
      let before = -1;
      try {
        for (;;) {
          const picture = await pictures.next().catch((error) => {
            check();
            throw unreadable(name, error);
          });
          if (!picture || picture.began - from >= duration - NEAR) break;
          const isFirst = before < 0;
          const began = isFirst ? 0 : picture.began - from;
          const ends = Math.min(
            duration,
            picture.began - from + picture.duration,
          );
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
  frame: Size,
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
