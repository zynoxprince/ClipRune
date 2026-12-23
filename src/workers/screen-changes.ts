import { timeOfLook } from "../lib/face-scan";
import { openFrames } from "../lib/frame-reader";
import { answerLooks } from "../lib/look-worker";
import {
  COMPARED_SIZE,
  createScreenWatch,
  looksOf,
  type ScreenLook,
} from "../lib/screen-changes";
import type { ScreenInput, SeenScreen } from "../lib/screen-job";

answerLooks<ScreenInput, SeenScreen>(
  async (
    { source, stretches, screen, ...size },
    { signal, closing, ready, looked, seen },
  ) => {
    const reader = await openFrames(source, size);
    closing(reader.close);
    signal.throwIfAborted();
    ready();
    const area = { x: 0, y: 0, width: screen, height: size.height };
    for (const stretch of stretches) {
      const watch = createScreenWatch();
      const looks: ScreenLook[] = [];
      const times = looksOf(stretch).map(timeOfLook);
      for await (const frame of reader.partAt(times, area, COMPARED_SIZE)) {
        // Lets a message arrive that calls it off.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        signal.throwIfAborted();
        if (frame)
          looks.push({ time: frame.time, changed: watch(frame.image) });
        looked();
      }
      seen({ ...stretch, looks });
    }
  },
  "What happens on this screen could not be looked at. Try again.",
);
