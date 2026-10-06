import { zip, strToU8 } from "fflate";
import type { Clip, Project } from "./types";
import { safeName } from "./media";
import { serializeSubtitles } from "./transcript";
export type ExportedClip = {
  clip: Clip;
  blob: Blob;
  extension: string;
  width?: number;
  height?: number;
};
export async function bundleExports(
  project: Project,
  results: ExportedClip[],
  signal?: AbortSignal,
): Promise<Blob> {
  if (!results.length) throw new Error("No completed clips to download.");
  const files: Record<string, Uint8Array> = {};
  const metadata = {
    application: "OpenClip",
    version: 1,
    createdAt: new Date().toISOString(),
    project: project.name,
    aspect: project.aspect,
    captionStyle: project.captionStyle,
    clips: results.map((r) => ({
      ...r.clip,
      width: r.width,
      height: r.height,
      format: r.extension,
    })),
  };
  files["manifest.json"] = strToU8(JSON.stringify(metadata, null, 2));
  for (let i = 0; i < results.length; i++) {
    if (signal?.aborted)
      throw new DOMException("Download cancelled", "AbortError");
    const { clip, blob, extension } = results[i];
    const name = `${String(i + 1).padStart(2, "0")} - ${safeName(clip.title)}`;
    files[`${name}.${extension}`] = new Uint8Array(await blob.arrayBuffer());
    files[`${name}.srt`] = strToU8(
      serializeSubtitles(project.cues, clip.start, clip.end),
    );
  }
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Download cancelled", "AbortError"));
      return;
    }
    const abort = () => {
      terminate();
      reject(new DOMException("Download cancelled", "AbortError"));
    };
    const terminate = zip(files, { level: 0 }, (error, data) => {
      signal?.removeEventListener("abort", abort);
      if (error) reject(error);
      else
        resolve(new Blob([new Uint8Array(data)], { type: "application/zip" }));
    });
    signal?.addEventListener("abort", abort, { once: true });
  });
}
