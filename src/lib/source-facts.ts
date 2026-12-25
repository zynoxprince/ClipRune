import { z } from "zod";
import type { Mark } from "./chapters";
import { frameFor } from "./join-plan";

/** One picture after the other, the way they are in a file. */
export type PictureFacts = {
  /** Which of all tracks it is. */
  track: number;
  /** As FFmpeg calls it, such as "mpeg2video". Empty if it does not know it. */
  codec: string;
  /** How a pixel is stored, such as "yuv420p". */
  pixels: string;
  /** What people should see, in whole pairs of square pixels. */
  width: number;
  height: number;
  /** Pictures per second, as a fraction. */
  rate: { pictures: number; seconds: number };
  /** What its colors mean, as far as the file tells. */
  colors: { primaries?: string; transfer?: string; matrix?: string };
};
export type SoundFacts = { track: number; codec: string; channels: number };
/** What FFmpeg has found in a file, as far as it matters here. */
export type SourceFacts = {
  picture?: PictureFacts;
  sound?: SoundFacts;
  /** The track of a picture that belongs to a sound. */
  cover?: number;
  /** In seconds, if anybody knows. */
  duration?: number;
  chapters: Mark[];
};

const text = z.string().optional().catch(undefined);
const count = z.number().int().nonnegative().catch(0);
const seconds = z.coerce.number().nonnegative().finite();
const stream = z.object({
  index: z.number().int().nonnegative(),
  codec_type: text,
  codec_name: text,
  pix_fmt: text,
  width: count,
  height: count,
  sample_aspect_ratio: text,
  r_frame_rate: text,
  avg_frame_rate: text,
  color_primaries: text,
  color_transfer: text,
  color_space: text,
  channels: count,
  disposition: z.record(z.string(), z.unknown()).catch({}),
  side_data_list: z.array(z.unknown()).catch([]),
});
type Stream = z.infer<typeof stream>;
const chapter = z.object({
  start_time: seconds,
  tags: z.object({ title: text }).catch({}),
});
const report = z.object({
  streams: z.array(z.unknown()).catch([]),
  chapters: z.array(z.unknown()).catch([]),
  format: z
    .object({ duration: seconds.positive().optional().catch(undefined) })
    .catch({}),
});

/** Those of a list that say what they should. */
const valid = <T>(list: readonly unknown[], schema: z.ZodType<T>): T[] =>
  list.flatMap((item) => {
    const { data } = schema.safeParse(item);
    return data === undefined ? [] : [data];
  });

/** "30000/1001" or "64:45", if both numbers say something. */
function ratio(text = "") {
  const [over, under] = text.split(/[/:]/).map(Number);
  return over > 0 && under > 0 ? { over, under } : undefined;
}

/** More than that, nobody sees, and exports have fewer anyway. */
const MOST_PICTURES = 60;
const USUAL_PICTURES = 30;
/**
 * How often a new picture comes. Some files only know how exact their times are,
 * and say something like 1000. Then it is how many there are on average.
 */
function rateOf({ r_frame_rate, avg_frame_rate }: Stream) {
  const [exact, average] = [ratio(r_frame_rate), ratio(avg_frame_rate)];
  const usual = [exact, average].find(
    (rate) => rate && rate.over / rate.under <= MOST_PICTURES,
  );
  const { over, under } = usual ??
    average ??
    exact ?? { over: USUAL_PICTURES, under: 1 };
  // Of slow motion, every second or fourth one is enough.
  const every = Math.ceil(over / under / MOST_PICTURES);
  return { pictures: over, seconds: under * every };
}

const rotation = z.object({ rotation: z.number() });
/** Phones and cameras that are held upright only write down that they were. */
const isTurned = ({ side_data_list }: Stream) =>
  valid(side_data_list, rotation).some(
    ({ rotation }) => Math.abs(rotation) % 180 === 90,
  );

function pictureIn(found: Stream): PictureFacts {
  const { index, codec_name = "", pix_fmt = "", width, height } = found;
  const { over, under } = ratio(found.sample_aspect_ratio) ?? {
    over: 1,
    under: 1,
  };
  // Old cameras and discs have pixels that are not square.
  const sides = [width * (over / under), height];
  if (isTurned(found)) sides.reverse();
  return {
    track: index,
    codec: codec_name,
    pixels: pix_fmt,
    ...frameFor([{ width: sides[0], height: sides[1], duration: 1 }]),
    rate: rateOf(found),
    colors: {
      primaries: found.color_primaries,
      transfer: found.color_transfer,
      matrix: found.color_space,
    },
  };
}

/** Takes what `ffprobe` says about a file, and leaves out what is strange. */
export function factsOf(json: unknown): SourceFacts {
  const { streams, chapters, format } = report.parse(json ?? {});
  // What FFmpeg does not know, it cannot convert. That is still no reason to
  // leave it out, or a film would lose its picture or its sound without a word.
  const all = valid(streams, stream);
  const found = [
    ...all.filter(({ codec_name }) => codec_name),
    ...all.filter(({ codec_name }) => !codec_name),
  ];
  const isOnly = ({ disposition }: Stream) => !!disposition.attached_pic;
  const pictures = found.filter(
    ({ codec_type, width, height }) =>
      codec_type === "video" && width > 0 && height > 0,
  );
  const sounds = found.filter(
    ({ codec_type, channels }) => codec_type === "audio" && channels > 0,
  );
  const picture = pictures.find((found) => !isOnly(found));
  // Films can have several languages, and say which one is the usual one.
  const sound =
    sounds.find(
      ({ codec_name, disposition }) => codec_name && disposition.default,
    ) ?? sounds[0];
  return {
    ...(picture && { picture: pictureIn(picture) }),
    ...(sound && {
      sound: {
        track: sound.index,
        codec: sound.codec_name ?? "",
        channels: sound.channels,
      },
    }),
    ...(!picture && pictures.length && { cover: pictures[0].index }),
    duration: format.duration,
    chapters: valid(chapters, chapter).map(({ start_time, tags }) => ({
      time: start_time,
      title: tags.title ?? "",
    })),
  };
}
