import { FFFSType, FFmpeg } from "@/vendor/ffmpeg/index.js";
import type { WriteEvent } from "@/vendor/ffmpeg/types.js";
import type { FileWrite } from "./blob-file";
import { missingTool } from "./connection";
import { supervised } from "./supervised";

/** `scripts/prepare-assets.mjs` puts it there, in a folder for each version. */
const CORE = "/ffmpeg/0.12.10/ffmpeg-core";
/** Where commands find their files, which stay where they are on the device. */
const FOLDER = "/source";
/** Where it writes down what it has found out about one of them. */
const FACTS = "facts.json";
const LOAD_TIMEOUT_MS = 60_000;
/** Long videos take their time, but there is always something to report. */
const STALL_TIMEOUT_MS = 120_000;
/** A command waits while so many bytes of it are still on their way. */
const MOST_WAITING = 64 * 1024 * 1024;
/** So many of the last lines that a command has written tell what went wrong. */
const LINES = 12;

/** Something that takes what a command writes, one piece after the other. */
export type Taker = (write: FileWrite) => Promise<void> | void;
/** FFmpeg with some files that it can read, but not change. */
export type Converter = {
  /** What it knows about one of them, in the way of `ffprobe`. */
  probe: (name: string) => Promise<unknown>;
  /**
   * Runs a command. Nothing that it writes is kept in memory, so there has to
   * be a taker for each of its outputs.
   */
  run: (
    args: readonly string[],
    outputs: Readonly<Record<string, Taker>>,
    onProgress?: (share: number) => void,
  ) => Promise<void>;
};
/** A command has ended without what it should have made. */
export class CommandError extends Error {
  constructor(lines: readonly string[]) {
    super(lines.join("\n"));
    this.name = "CommandError";
  }
}

/** What commands call one of the files. */
export const pathOf = (name: string) => `${FOLDER}/${name}`;

/** Lets FFmpeg work with some files, and closes it again, whatever happens. */
export function withConverter<T>(
  files: readonly { name: string; data: Blob }[],
  {
    tool,
    instead,
    stuck,
    signal,
  }: {
    /** What people call it, at the beginning of a sentence. */
    tool: string;
    /** What works without it, in a sentence of its own. */
    instead: string;
    /** What they should read if nothing happens any more. */
    stuck: string;
    signal: AbortSignal;
  },
  work: (converter: Converter) => Promise<T>,
): Promise<T> {
  const ffmpeg = new FFmpeg();
  /** What the page still has to take. Only some pages can share memory. */
  const waiting =
    typeof SharedArrayBuffer === "undefined"
      ? undefined
      : new Int32Array(new SharedArrayBuffer(4));
  let lines: string[] = [];
  const load = () =>
    ffmpeg
      .load({ coreURL: `${CORE}.js`, wasmURL: `${CORE}.wasm` })
      .catch((reason) => {
        // It only says which file it was.
        throw new Error(`${missingTool(tool)} ${instead}`, { cause: reason });
      });
  return supervised(
    async ({ check, touch }) => {
      await supervised(load, {
        signal,
        silence: LOAD_TIMEOUT_MS,
        stuck: () =>
          new Error(
            `${tool} could not load within 60 seconds. Check your connection and try again.`,
          ),
        release: () => {},
      });
      ffmpeg.on("log", ({ message }) => {
        lines = [...lines.slice(1 - LINES), message];
      });
      await ffmpeg.createDir(FOLDER);
      await ffmpeg.mount(FFFSType.WORKERFS, { blobs: [...files] }, FOLDER);
      check();
      return work({ probe, run });

      async function probe(name: string): Promise<unknown> {
        check();
        lines = [];
        await ffmpeg.ffprobe([
          ...["-v", "error", "-show_format", "-show_streams"],
          ...["-show_chapters", "-of", "json", "-o", FACTS, pathOf(name)],
        ]);
        check();
        // Its status says that something went wrong, even if nothing did.
        const facts = await ffmpeg.readFile(FACTS, "utf8").catch(() => "");
        try {
          return JSON.parse(facts as string);
        } catch {
          throw new CommandError(lines);
        }
      }

      async function run(
        args: readonly string[],
        outputs: Readonly<Record<string, Taker>>,
        onProgress: (share: number) => void = () => {},
      ) {
        check();
        lines = [];
        let writing = Promise.resolve();
        const failed = Promise.withResolvers<never>();
        failed.promise.catch(() => {});
        const take = ({ path, position, data }: WriteEvent) => {
          writing = writing.then(async () => {
            check();
            await outputs[path]({ position, data });
            touch();
            if (!waiting) return;
            Atomics.sub(waiting, 0, data.byteLength);
            Atomics.notify(waiting, 0);
          });
          writing.catch(failed.reject);
        };
        const follow = ({ progress }: { progress: number }) => {
          touch();
          // It does not know how long some files are.
          if (progress >= 0 && progress < Infinity)
            onProgress(Math.min(1, progress));
        };
        ffmpeg.on("write", take);
        ffmpeg.on("progress", follow);
        try {
          for (const path of Object.keys(outputs))
            await ffmpeg.createSink(
              path,
              waiting && { waiting, most: MOST_WAITING },
            );
          touch();
          const status = await Promise.race([
            ffmpeg.exec([...args]),
            failed.promise,
          ]);
          await writing;
          check();
          if (status !== 0) throw new CommandError(lines);
        } finally {
          ffmpeg.off("write", take);
          ffmpeg.off("progress", follow);
        }
      }
    },
    {
      signal,
      silence: STALL_TIMEOUT_MS,
      stuck: () => new Error(stuck),
      release: () => ffmpeg.terminate(),
    },
  );
}
