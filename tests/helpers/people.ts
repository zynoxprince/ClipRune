import type { Face, Look } from "../../src/lib/face-tracks";
import { LOOKS_PER_SECOND } from "../../src/lib/face-scan";

/** Somebody at one moment: where their face is, and whether they talk. */
export type Seen = { x: number; y?: number; size?: number; talks?: boolean };

/** What a talking mouth does, and how much a silent one seems to move. */
const TALKING = [0.01, 0.09, 0.03, 0.12, 0.05];
const SILENT = [0.01, 0.012, 0.008, 0.011, 0.01];

export function faceAt(
  { x, y = 400, size = 120, talks }: Seen,
  index = 0,
): Face {
  const mouths = talks ? TALKING : SILENT;
  return {
    x: x - size / 2,
    y: y - size / 2,
    width: size,
    height: size,
    confidence: 0.9,
    mouth: mouths[index % mouths.length],
  };
}

/** Looks at people from one time to another, given who is there when. */
export function looksAt(
  start: number,
  end: number,
  who: (time: number) => readonly Seen[],
): Look[] {
  const looks: Look[] = [];
  for (
    let number = Math.ceil(start * LOOKS_PER_SECOND);
    number <= end * LOOKS_PER_SECOND;
    number++
  ) {
    const time = number / LOOKS_PER_SECOND;
    looks.push({
      time,
      faces: who(time).map((seen) => faceAt(seen, number)),
    });
  }
  return looks;
}
