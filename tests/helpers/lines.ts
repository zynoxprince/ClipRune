import type { Cue } from "@/lib/types";

const rounded = (time: number) => Math.round(time * 100) / 100;
/**
 * A talk as captions: one for each line, or several where the lines have more
 * words than they may. "---" is a longer break, and "1|" says who talks.
 */
export function captionsOf(
  text: string,
  {
    from = 0.5,
    /** Words that are said in a second, or letters without spaces between. */
    perSecond = 2.6,
    hasSpaces = true,
    pause = 1.5,
    words = Infinity,
  } = {},
): { cues: Cue[]; duration: number } {
  const cues: Cue[] = [];
  let time = from;
  for (const row of text.trim().split("\n")) {
    const line = row.trim();
    if (line === "---") {
      time += pause;
      continue;
    }
    const [, speaker, said] = /^(?:(\d+)\|)?(.*)$/.exec(line)!;
    const all = said.split(/\s+/);
    for (let at = 0; at < all.length; at += words) {
      const some = all.slice(at, at + words);
      const size = hasSpaces ? some.length / perSecond : said.length / 6;
      cues.push({
        id: `c${cues.length}`,
        start: rounded(time),
        end: rounded(time + size),
        text: some.join(" "),
        ...(speaker && { speaker: Number(speaker) }),
      });
      time += size;
    }
    time += 0.3;
  }
  return { cues, duration: rounded(time + 1) };
}
