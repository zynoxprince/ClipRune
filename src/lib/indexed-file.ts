import type { Input } from "mediabunny";
import { createBlobFile } from "./blob-file";
import { fastStart } from "./fast-start";
import { indexedMp3 } from "./mp3-index";

type Bunny = typeof import("mediabunny");

/** Nothing in these says where a moment is, so browsers have to guess. */
const UNINDEXED: ReadonlySet<string> = new Set(["MP3", "ADTS"]);

/** Opens a file from somebody's device, whatever is in it. */
export const openInput = (bunny: Bunny, file: Blob): Input =>
  new bunny.Input({
    source: new bunny.BlobSource(file),
    // An uploaded file must never cause playlist URLs to be fetched.
    formats: bunny.ALL_FORMATS.filter((candidate) => candidate !== bunny.HLS),
  });

/** Whether every moment of a readable file can be found right away. */
export const hasIndex = async (input: Input): Promise<boolean> =>
  !UNINDEXED.has((await input.getFormat()).name);

/**
 * The same video and sound in a new file, which lists where everything is.
 * Nothing is decoded or encoded for that, the packets only move.
 */
export async function withIndex(
  bunny: Bunny,
  input: Input,
  /** The one that is open. */
  file: Blob,
): Promise<Blob | undefined> {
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
      await conversion.execute();
    } catch {
      continue;
    }
    const media = written.finish(format.mimeType);
    return format === mp4 ? fastStart(media) : media;
  }
}
