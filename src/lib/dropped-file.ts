export type FileKind =
  "video" | "captions" | "project" | "music" | "picture" | "other";

/**
 * How the files of each kind are called. Browsers play the first row of videos
 * and of sounds, and ClipRune can convert the others.
 */
const NAMES: Readonly<Record<Exclude<FileKind, "other">, string>> = {
  captions: "srt vtt txt",
  project: "json",
  video: [
    "mp4 m4v mov webm mkv",
    "avi divx wmv asf flv f4v mpg mpeg mpe m2v vob ogv 3gp 3g2 qt rm rmvb wtv",
    // Cameras, and what they put next to it.
    "mts m2ts m2t ts mod tod dv mxf lrv insv",
  ].join(" "),
  music: [
    "mp3 m4a m4b m4r aac wav bwf ogg oga opus weba flac",
    "aif aiff aifc caf w64 wma wv ape tta ac3 eac3 ec3 dts mka mp2 mpga au voc",
    // Voices, on phones and in recorders.
    "amr awb 3ga qta spx ra",
  ].join(" "),
  picture: "jpg jpeg png webp avif gif svg heic heif",
};
const EXTENSIONS = new Map(
  Object.entries(NAMES).flatMap(([kind, names]) =>
    names.split(" ").map((name) => [name, kind as FileKind] as const),
  ),
);

/**
 * What a file dropped on the window is for. Browsers leave the type of many
 * subtitle and camera files empty, so the name decides first.
 */
export function fileKind(file: Pick<File, "name" | "type">): FileKind {
  const known = EXTENSIONS.get(file.name.split(".").pop()!.toLowerCase());
  if (known) return known;
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("image/")) return "picture";
  return file.type.startsWith("audio/") ? "music" : "other";
}

/** Whether there can be a sound in a file. */
export const mayBeHeard = (file: Pick<File, "name" | "type">): boolean =>
  ["video", "music"].includes(fileKind(file));

export const isVideo = (file: Pick<File, "name" | "type">): boolean =>
  fileKind(file) === "video";
/**
 * Sounds next to a video are what a recorder has heard meanwhile. On their own,
 * they are what somebody wants to work with.
 */
export function soundsApart<F extends Pick<File, "name" | "type">>(
  files: readonly F[],
  /** Whether there is a video, here or where they go. */
  hasVideo = files.some(isVideo),
): { sounds: F[]; rest: F[] } {
  const isBeside = (file: F) => hasVideo && !isVideo(file) && mayBeHeard(file);
  return {
    sounds: files.filter(isBeside),
    rest: files.filter((file) => !isBeside(file)),
  };
}

/** Not every system knows what is in these files, so they are named too. */
const accepted = (type: string, names: string) =>
  [type, ...names.split(" ").map((name) => `.${name}`)].join(",");
/** What file inputs offer. */
export const VIDEO_FILES = accepted("video/*", NAMES.video);
export const SOUND_FILES = accepted("audio/*", NAMES.music);
/** The same for whatever has a sound. */
export const RECORDED_FILES = `${SOUND_FILES},${VIDEO_FILES}`;
