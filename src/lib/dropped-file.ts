export type FileKind = "video" | "captions" | "project" | "music" | "other";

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
};

/**
 * What a file dropped on the window is for. Browsers leave the type of many
 * subtitle and camera files empty, so the name decides first.
 */
export function fileKind(file: Pick<File, "name" | "type">): FileKind {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (Object.hasOwn(EXTENSIONS, extension)) return EXTENSIONS[extension];
  if (file.type.startsWith("video/")) return "video";
  return file.type.startsWith("audio/") ? "music" : "other";
}
