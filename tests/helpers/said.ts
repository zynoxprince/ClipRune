import type { Cue, Word } from "@/lib/types";

const rounded = (time: number) => Math.round(time * 1000) / 1000;
/** Words that follow each other, 0.4 seconds each with 0.1 after them. */
export const spoken = (text: string, from = 0): Word[] =>
  text.split(" ").map((text, index) => ({
    text,
    start: rounded(from + index / 2),
    end: rounded(from + index / 2 + 0.4),
  }));
/** A caption for them. */
export const caption = (text: string, start = 0): Cue => ({
  id: `${start} ${text}`,
  text,
  start,
  end: rounded(start + text.split(" ").length / 2 - 0.1),
});
/** Gives ids that a test can tell: "new 1", "new 2" and so on. */
export const counted = () => {
  let count = 0;
  return () => `new ${++count}`;
};
