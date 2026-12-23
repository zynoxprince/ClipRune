import type { FaceFramingInput } from "../lib/face-framing-protocol";
import { scanFaces, type SeenStretch } from "../lib/face-scan";
import { loadFaceSearch } from "../lib/face-search";
import { openFrames } from "../lib/frame-reader";
import { answerLooks } from "../lib/look-worker";

answerLooks<FaceFramingInput, SeenStretch>(
  async (
    { source, stretches, ...size },
    { signal, closing, ready, looked, seen },
  ) => {
    // A video that cannot be read is noticed before any model is loaded.
    const reader = await openFrames(source, size);
    closing(reader.close);
    signal.throwIfAborted();
    const { search, close } = await loadFaceSearch(signal);
    closing(close);
    signal.throwIfAborted();
    ready();
    for await (const stretch of scanFaces(reader, search, stretches, size, {
      onLook: looked,
      signal,
    }))
      seen(stretch);
  },
  "The search for faces failed. Try again.",
);
