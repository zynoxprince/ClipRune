import { PROJECT_LIMITS } from "./project-limits";
import { readSourceFile, type Converting } from "./source-file";
import type { BrollFilm } from "./types";

/** All of it is kept on the device, however little of it is seen. */
const MAX_BYTES = 1024 ** 3;

/** Somebody's own video, ready to be shown over another one. */
export async function readFilm(
  file: File,
  converting: Converting,
): Promise<{ blob: Blob; film: BrollFilm }> {
  const { filmSeconds } = PROJECT_LIMITS;
  if (file.size > MAX_BYTES) throw new Error("Choose a video of up to 1 GB.");
  const source = await readSourceFile(file, {
    ...converting,
    check(seconds) {
      if (seconds > filmSeconds)
        throw new Error(`Choose a video of up to ${filmSeconds / 3600} hours.`);
    },
  });
  if (source.audioOnly)
    throw new Error(`There is no picture in “${file.name}”.`);
  return { blob: source.media, film: { seconds: source.duration } };
}
