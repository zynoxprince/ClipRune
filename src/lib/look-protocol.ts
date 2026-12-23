/** What a worker is asked that looks through a video, */
export type LookRequest<Input> =
  { type: "look"; input: Input } | { type: "stop" };

/** and what it answers. */
export type LookResponse<Seen> =
  /** The video is open, and everything it takes is loaded. */
  | { type: "ready" }
  /** One more look is done. */
  | { type: "looked" }
  | { type: "seen"; stretch: Seen }
  | { type: "done" }
  | { type: "failed"; message: string }
  | { type: "stopped" };

export type LookProgress = {
  stage: "loading" | "looking";
  /** Looks that are done, of how many. */
  done: number;
  total: number;
};
