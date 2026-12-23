import type { LookRequest, LookResponse } from "./look-protocol";

type Look<Input, Seen> = (
  input: Input,
  tools: {
    signal: AbortSignal;
    /** Something that has to be closed in the end, the last one first. */
    closing: (close: () => void) => void;
    ready: () => void;
    looked: () => void;
    seen: (stretch: Seen) => void;
  },
) => Promise<void>;

/** Lets a worker answer one request to look through a video. */
export function answerLooks<Input, Seen>(
  look: Look<Input, Seen>,
  /** What people read if nothing else is known. */
  failed: string,
) {
  const stopped = new AbortController();
  const post = (response: LookResponse<Seen>) => self.postMessage(response);
  let started = false;

  async function answer(input: Input) {
    const open: (() => void)[] = [];
    try {
      await look(input, {
        signal: stopped.signal,
        closing: (close) => void open.push(close),
        ready: () => post({ type: "ready" }),
        looked: () => post({ type: "looked" }),
        seen: (stretch) => post({ type: "seen", stretch }),
      });
    } finally {
      for (const close of open.reverse()) close();
    }
  }
  self.onmessage = ({ data }: MessageEvent<LookRequest<Input>>) => {
    if (data.type === "stop") stopped.abort();
    if (data.type !== "look" || started) return;
    started = true;
    void answer(data.input).then(
      () => post({ type: "done" }),
      (error: unknown) =>
        post(
          stopped.signal.aborted
            ? { type: "stopped" }
            : {
                type: "failed",
                message: error instanceof Error ? error.message : failed,
              },
        ),
    );
  };
}
