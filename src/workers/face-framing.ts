import type {
  FaceFramingInput,
  FaceFramingRequest,
  FaceFramingResponse,
} from "../lib/face-framing-protocol";
import { scanFaces } from "../lib/face-scan";
import { loadFaceSearch } from "../lib/face-search";
import { openFrames } from "../lib/frame-reader";

const stopped = new AbortController();
let started = false;

self.onmessage = ({ data }: MessageEvent<FaceFramingRequest>) => {
  if (data.type === "stop") stopped.abort();
  if (data.type !== "look" || started) return;
  started = true;
  void look(data.input).then(
    () => post({ type: "done" }),
    (error: unknown) =>
      post(
        stopped.signal.aborted
          ? { type: "stopped" }
          : {
              type: "failed",
              message:
                error instanceof Error
                  ? error.message
                  : "The search for faces failed. Try again.",
            },
      ),
  );
};
const post = (response: FaceFramingResponse) => self.postMessage(response);

async function look({ source, stretches, ...size }: FaceFramingInput) {
  const { signal } = stopped;
  const closing: (() => void)[] = [];
  try {
    // A video that cannot be read is noticed before any model is loaded.
    const reader = await openFrames(source, size);
    closing.push(reader.close);
    signal.throwIfAborted();
    const { search, close } = await loadFaceSearch(signal);
    closing.push(close);
    signal.throwIfAborted();
    post({ type: "ready" });
    const onLook = () => post({ type: "looked" });
    for await (const stretch of scanFaces(reader, search, stretches, size, {
      onLook,
      signal,
    }))
      post({ type: "seen", stretch });
  } finally {
    for (const close of closing.reverse()) close();
  }
}
