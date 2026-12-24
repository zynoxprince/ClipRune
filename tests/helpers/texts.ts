import type { TextOverlay } from "@/lib/types";

/** Some words on the picture of a clip, in its middle and all the time. */
export const textIn = (
  id: string,
  text: string,
  changes: Partial<TextOverlay> = {},
): TextOverlay => ({
  ...{ id, text, start: 0, end: 20, x: 50, y: 50, size: 6 },
  ...{ style: "box", color: "accent" },
  ...changes,
});
