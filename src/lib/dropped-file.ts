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
  aac: "music",
  wav: "music",
  ogg: "music",
  opus: "music",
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
