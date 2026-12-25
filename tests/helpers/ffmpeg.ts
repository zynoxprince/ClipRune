import { vi } from "vitest";
import type {
  LogEvent,
  ProgressEvent,
  WriteEvent,
} from "../../src/vendor/ffmpeg/types";

type Events = {
  log: Pick<LogEvent, "message">;
  progress: Pick<ProgressEvent, "progress">;
  write: WriteEvent;
};
const listeners = {
  log: new Set<(event: never) => void>(),
  progress: new Set<(event: never) => void>(),
  write: new Set<(event: never) => void>(),
};
type Name = keyof Events;

/** Whatever a page can ask FFmpeg for. Commands only do what a test says. */
export const ffmpeg = {
  load: vi.fn(async () => true),
  createDir: vi.fn(async () => true),
  mount: vi.fn(async () => true),
  createSink: vi.fn(async () => true),
  ffprobe: vi.fn(async () => -1),
  exec: vi.fn<(args: string[]) => Promise<number>>(async () => 0),
  readFile: vi.fn(async () => "{}"),
  terminate: vi.fn(),
  on: (name: Name, listener: (event: never) => void) =>
    void listeners[name].add(listener),
  off: (name: Name, listener: (event: never) => void) =>
    void listeners[name].delete(listener),
};
/** Lets the page hear something from a command. */
export function tell<N extends Name>(name: N, event: Events[N]) {
  for (const listener of listeners[name]) listener(event as never);
}
/** The next command writes this, one piece after the other, and is done. */
export const writes = (path: string, ...pieces: number[][]) =>
  ffmpeg.exec.mockImplementationOnce(async () => {
    let position = 0;
    for (const piece of pieces) {
      tell("write", { path, position, data: new Uint8Array(piece) });
      position += piece.length;
    }
    return 0;
  });
export const forget = () => {
  for (const heard of Object.values(listeners)) heard.clear();
};

/** For `vi.mock("@/vendor/ffmpeg/index.js", …)`. */
export const client = {
  FFFSType: { WORKERFS: "WORKERFS" },
  FFmpeg: vi.fn(function () {
    return ffmpeg;
  }),
};
