/** How often a piece of the recording is handed over, to be kept. */
const PART_MS = 2_000;

export type Recorder = {
  /** Seconds so far, without its breaks. */
  seconds: () => number;
  pause: () => void;
  resume: () => void;
  /** Ends it. Everything has been handed over afterwards. */
  stop: () => Promise<void>;
};

/** Records a stream until somebody stops it, or something else ends it. */
export function startRecorder(
  stream: MediaStream,
  {
    type,
    videoBitsPerSecond,
    audioBitsPerSecond,
    onPart,
    onEnd,
  }: {
    type: string;
    videoBitsPerSecond?: number;
    audioBitsPerSecond: number;
    onPart: (part: Blob) => void;
    /** Runs once, also when a device was unplugged or the browser gave up. */
    onEnd: () => void;
  },
): Recorder {
  const recorder = new MediaRecorder(stream, {
    mimeType: type,
    videoBitsPerSecond,
    audioBitsPerSecond,
  });
  let recorded = 0;
  let since: number | undefined;
  const hold = () => {
    if (since !== undefined) recorded += performance.now() - since;
    since = undefined;
  };
  const goOn = () => {
    since ??= performance.now();
  };
  let done = () => {};
  const ended = new Promise<void>((resolve) => (done = resolve));
  recorder.ondataavailable = ({ data }) => {
    if (data.size) onPart(data);
  };
  recorder.onpause = hold;
  recorder.onresume = goOn;
  // After an error the browser stops as well, and what it has is still good.
  recorder.onstop = () => {
    hold();
    done();
    onEnd();
  };
  recorder.start(PART_MS);
  // The file begins right now. Browsers only say so with its first sound, which
  // is some hundredths of a second later.
  goOn();
  return {
    seconds: () =>
      (recorded + (since === undefined ? 0 : performance.now() - since)) / 1000,
    pause() {
      if (recorder.state === "recording") recorder.pause();
    },
    resume() {
      if (recorder.state === "paused") recorder.resume();
    },
    stop() {
      if (recorder.state !== "inactive") recorder.stop();
      return ended;
    },
  };
}
