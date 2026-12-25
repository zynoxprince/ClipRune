import type { Input } from "mediabunny";
import { createBlobFile } from "./blob-file";
import { fastStart } from "./fast-start";
import { indexedMp3 } from "./mp3-index";
import { isFragmented } from "./mp4-boxes";

type Bunny = typeof import("mediabunny");

/** Nothing in these says where a moment is, so browsers have to guess. */
const UNINDEXED: ReadonlySet<string> = new Set(["MP3", "ADTS"]);
const MOVIES: ReadonlySet<string> = new Set(["MP4", "QuickTime File Format"]);

/** Opens a file from somebody's device, whatever is in it. */
export const openInput = (bunny: Bunny, file: Blob): Input =>
  new bunny.Input({
    source: new bunny.BlobSource(file),
    // An uploaded file must never cause playlist URLs to be fetched.
    formats: bunny.ALL_FORMATS.filter((candidate) => candidate !== bunny.HLS),
  });

/** Whether every moment of a readable file can be found right away. */
export async function hasIndex(input: Input, file: Blob): Promise<boolean> {
  const { name } = await input.getFormat();
  if (MOVIES.has(name)) return !(await isFragmented(file).catch(() => false));
  return !UNINDEXED.has(name);
}

/**
 * The same video and sound in a new file, which lists where everything is.
 * Nothing is decoded or encoded for that, the packets only move.
 */
export async function withIndex(
  bunny: Bunny,
  file: Blob,
  {
    signal,
    onProgress,
  }: { signal?: AbortSignal; onProgress?: (share: number) => void } = {},
): Promise<Blob | undefined> {
  const input = openInput(bunny, file);
  try {
    return await moved();
  } finally {
    input.dispose();
  }

  async function moved() {
    const kind = await input.getFormat();
    if (kind.name === "MP3") {
      const media = await indexedMp3(file);
      if (media) return media;
    }
    const mp4 = new bunny.Mp4OutputFormat({ fastStart: false });
    // Browsers want the codecs of a WebM file to stay in one.
    const formats =
      kind instanceof bunny.MatroskaInputFormat
        ? [new bunny.WebMOutputFormat(), mp4]
        : [mp4];
    for (const format of formats) {
      const written = createBlobFile();
      const output = new bunny.Output({
        format,
        target: new bunny.StreamTarget(written.stream(), { chunked: true }),
      });
      let cancel = () => {};
      try {
        const conversion = await bunny.Conversion.init({
          input,
          output,
          tracks: "primary",
          copy: { mode: "forced" },
          tags: {},
        });
        // Something in it does not fit into this kind of file.
        if (!conversion.isValid || conversion.discardedTracks.length) continue;
        conversion.onProgress = onProgress;
        cancel = () => void conversion.cancel();
        signal?.addEventListener("abort", cancel);
        await conversion.execute();
      } catch {
        signal?.throwIfAborted();
        continue;
      } finally {
        signal?.removeEventListener("abort", cancel);
      }
      const media = written.finish(format.mimeType);
      return format === mp4 ? fastStart(media) : media;
    }
  }
}
