export type FileKind = "video" | "captions" | "project" | "other";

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
};

/**
 * What a file dropped on the window is for. Browsers leave the type of many
 * subtitle and camera files empty, so the name decides first.
 */
export function fileKind(file: Pick<File, "name" | "type">): FileKind {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (Object.hasOwn(EXTENSIONS, extension)) return EXTENSIONS[extension];
  return file.type.startsWith("video/") ? "video" : "other";
}
