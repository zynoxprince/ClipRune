import { spread } from "./caption-words";
import { partRanges, rangeAt } from "./parts";
import { wordsOf } from "./sentences";
import { speechChunksToCues, type SpeechChunk } from "./transcript";
import type { Cue, Project } from "./types";

/**
 * Captions for what was heard. A speech model does not know where one file ends
 * and the next one begins, but no caption is seen in both of them.
 */
export function captionsOfParts(
  chunks: readonly SpeechChunk[],
  project: Pick<Project, "parts" | "duration">,
): Cue[] {
  const ranges = partRanges(project);
  if (ranges.length < 2)
    return speechChunksToCues([...chunks], project.duration);
  const heard = new Map(ranges.map((range) => [range, [] as SpeechChunk[]]));
  chunks.forEach((chunk, at) => {
    const start = chunk.timestamp[0] ?? chunks[at - 1]?.timestamp[1] ?? 0;
    const end = Math.max(
      start,
      chunk.timestamp[1] ?? chunks[at + 1]?.timestamp[0] ?? project.duration,
    );
    const isInOne = rangeAt(ranges, start) === rangeAt(ranges, end);
    const texts = isInOne ? [chunk.text] : wordsOf(chunk.text);
    spread(start, end, texts).forEach(([from, to], index) => {
      const range = rangeAt(ranges, (from + to) / 2);
      heard.get(range)!.push({
        ...chunk,
        text: texts[index],
        timestamp: [Math.max(from, range.start), Math.min(to, range.end)],
      });
    });
  });
  return ranges
    .flatMap((range) => speechChunksToCues(heard.get(range)!, range.end))
    .map((cue, index) => ({ ...cue, id: `speech-${index}` }));
}
