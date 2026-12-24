export type FileKind =
  "video" | "captions" | "project" | "music" | "picture" | "other";

const EXTENSIONS: Record<string, FileKind> = {
  srt: "captions",
  vtt: "captions",
  txt: "captions",
  json: "project",
  mp4: "video",
  m4v: "video",
  mov: "video",
  webm: "video",
  mkv: "video",
  mp3: "music",
  m4a: "music",
  m4b: "music",
  aac: "music",
  wav: "music",
  ogg: "music",
  oga: "music",
  opus: "music",
  weba: "music",
  flac: "music",
  jpg: "picture",
  jpeg: "picture",
  png: "picture",
  webp: "picture",
  avif: "picture",
  gif: "picture",
  svg: "picture",
  heic: "picture",
  heif: "picture",
};

/**
 * What a file dropped on the window is for. Browsers leave the type of many
 * subtitle and camera files empty, so the name decides first.
 */
export function fileKind(file: Pick<File, "name" | "type">): FileKind {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (Object.hasOwn(EXTENSIONS, extension)) return EXTENSIONS[extension];
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("image/")) return "picture";
  return file.type.startsWith("audio/") ? "music" : "other";
}

/**
 * What recorders and cameras write as well. Browsers do not play these files,
 * but the sound in them can be converted.
 */
const CONVERTED = [
  ...["aif", "aiff", "aifc", "caf", "w64", "wma", "amr", "3ga", "qta", "wv"],
  ...["ac3", "mka", "mts", "m2ts", "ts"],
];
/** Whether there can be a sound in a file that ClipRune gets out of it. */
export const mayBeHeard = (file: Pick<File, "name" | "type">): boolean =>
  ["video", "music"].includes(fileKind(file)) ||
  CONVERTED.includes(file.name.split(".").pop()!.toLowerCase());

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
const accepted = (type: string, kind: FileKind) =>
  [
    type,
    ...Object.keys(EXTENSIONS)
      .filter((extension) => EXTENSIONS[extension] === kind)
      .map((extension) => `.${extension}`),
  ].join(",");
/** What file inputs offer. */
export const VIDEO_FILES = accepted("video/*", "video");
export const SOUND_FILES = accepted("audio/*", "music");
/** The same for a sound that only has to be heard, whatever it comes in. */
export const RECORDED_FILES = [
  ...[SOUND_FILES, VIDEO_FILES],
  ...CONVERTED.map((extension) => `.${extension}`),
].join(",");
