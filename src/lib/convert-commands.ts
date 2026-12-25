import { pathOf } from "./converter";
import { MIX_RATE } from "./mix-audio";
import type { PictureFacts, SoundFacts, SourceFacts } from "./source-facts";

/** What FFmpeg has to do, and what comes out. */
export type Command = { args: string[]; type: string };
export type Film = SourceFacts & { picture: PictureFacts };

/** What the file is called, and where results go. */
export const INPUT = "input";
export const OUTPUT = "/output";
export const PICTURES = "/pictures";
export const SOUND = "/sound";
/** Better than what is exported later, so that nobody hears two losses. */
export const SOUND_BITRATE = 256_000;

const AAC = ["-c:a", "aac"];
/** The Opus of this converter can take the whole page down with it. */
const VORBIS = ["-c:a", "libvorbis"];
const FROM = ["-i", pathOf(INPUT)];
/** Chapters are read before, and would become another track. */
const INTO = ["-map_chapters", "-1", "-f"];

/** Everybody can hear two sides, whatever a cinema has. */
export const sidesOf = ({ channels }: SoundFacts) => Math.min(2, channels);

/** A sound without gaps from the first second on, for some encoder. */
const soundFrom = (sound: SoundFacts, encoder: readonly string[]) => [
  ...["-map", `0:${sound.track}`],
  ...["-af", `aresample=${MIX_RATE}:async=1:first_pts=0`],
  ...["-ac", String(sidesOf(sound)), ...encoder],
];
const compressed = (sound: SoundFacts | undefined, encoder = AAC) =>
  sound ? soundFrom(sound, [...encoder, "-b:a", String(SOUND_BITRATE)]) : [];

/** Files with fewer lines come from a time that knew other colors. */
const HD_HEIGHT = 720;
/**
 * What browsers and FFmpeg call the same thing. The types of browsers do not
 * know about all of them yet.
 */
const COLORS: Readonly<Record<string, string>> = {
  bt709: "bt709",
  bt470bg: "bt470bg",
  smpte170m: "smpte170m",
  bt2020: "bt2020",
  bt2020nc: "bt2020-ncl",
  smpte432: "smpte432",
  smpte2084: "pq",
  "arib-std-b67": "hlg",
  "iec61966-2-1": "iec61966-2-1",
};
/** What a file does not explain, players guess in the same way. */
export function colorsOf({ colors, height }: PictureFacts) {
  const usual = height < HD_HEIGHT ? "smpte170m" : "bt709";
  const known = (color = "") => COLORS[color] ?? usual;
  return {
    primaries: known(colors.primaries),
    transfer: known(colors.transfer),
    matrix: known(colors.matrix),
    fullRange: false,
  } as VideoColorSpaceInit;
}

/** The same pictures the way that encoders and browsers want them. */
function shownAs({ width, height, rate, colors }: PictureFacts) {
  const scale = [`${width}:${height}`, "out_range=tv"];
  // Recorders of screens store red, green and blue.
  if (!COLORS[colors.matrix ?? ""])
    scale.push(`out_color_matrix=${height < HD_HEIGHT ? "bt601" : "bt709"}`);
  return [
    // Only those of old cameras, which are made of two halves.
    "bwdif=mode=send_frame:deint=interlaced",
    `fps=${rate.pictures}/${rate.seconds}:start_time=0`,
    ...[`scale=${scale.join(":")}`, "format=yuv420p", "setsar=1"],
  ].join(",");
}

/** Pictures that every browser wants to have in a file of the web. */
const isOfTheWeb = ({ codec }: PictureFacts) => /^vp[89]$/.test(codec);
/** Whether the sound can go into another file together with the pictures. */
export const canKeepSound = ({ picture, sound }: Film) =>
  sound?.codec === "aac" && !isOfTheWeb(picture);

/** Leaves the pictures as they are, and maybe the sound. */
export function copying(film: Film, keepsSound: boolean): Command {
  const { picture, sound } = film;
  const asWebM = isOfTheWeb(picture);
  return {
    args: [
      // Some old files do not say when a picture is seen.
      ...["-fflags", "+genpts", ...FROM],
      ...["-map", `0:${picture.track}`, "-c:v", "copy"],
      // Safari knows it by no other name.
      ...(picture.codec === "hevc" ? ["-tag:v", "hvc1"] : []),
      ...(sound && keepsSound
        ? ["-map", `0:${sound.track}`, "-c:a", "copy"]
        : compressed(sound, asWebM ? VORBIS : AAC)),
      ...[...INTO, asWebM ? "webm" : "mp4", OUTPUT],
    ],
    type: asWebM ? "video/webm" : "video/mp4",
  };
}

/** Pictures and sound as they are after decoding, for an encoder elsewhere. */
export const decoding = ({ picture, sound }: Film): string[] => [
  ...[...FROM, "-map", `0:${picture.track}`, "-vf", shownAs(picture)],
  ...["-fps_mode", "passthrough", "-f", "rawvideo", PICTURES],
  ...(sound ? soundFrom(sound, ["-f", "f32le", SOUND]) : []),
];

/** Everything anew, which takes FFmpeg a while. */
export const encoding = ({ picture, sound }: Film): Command => ({
  args: [
    ...[...FROM, "-map", `0:${picture.track}`, "-vf", shownAs(picture)],
    ...["-c:v", "libx264", "-preset", "ultrafast", "-crf", "20"],
    // An editor goes to and fro a lot.
    ...["-force_key_frames", "expr:gte(t,n_forced)", ...compressed(sound)],
    ...[...INTO, "mp4", OUTPUT],
  ],
  type: "video/mp4",
});

/** Only the sound, and the picture that belongs to it if there is one. */
export const recording = (sound: SoundFacts, cover?: number): Command => ({
  args: [
    ...[...FROM, ...compressed(sound)],
    ...(cover === undefined
      ? []
      : [
          ...["-map", `0:${cover}`, "-c:v", "copy"],
          ...["-disposition:v:0", "attached_pic"],
        ]),
    ...[...INTO, "mp4", OUTPUT],
  ],
  type: "audio/mp4",
});
