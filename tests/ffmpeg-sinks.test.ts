import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WriteEvent } from "../src/vendor/ffmpeg/types";

type Stream = { position: number; seekable?: boolean };
type Device = {
  open: (stream: Stream) => void;
  close: (stream: Stream) => void;
  write: (
    stream: Stream,
    buffer: Uint8Array,
    offset: number,
    length: number,
    position: number,
  ) => number;
  llseek: (stream: Stream, offset: number, whence: number) => number;
};
type Message = { id?: number; type: string; data?: unknown };

const MIB = 1024 * 1024;
const PIECE = 4 * MIB;
/** What the worker has said to the page. */
let said: { message: Message; moved: unknown[] }[] = [];
let ask: (type: string, data?: object) => Promise<unknown>;
/** The files of FFmpeg, as far as devices need them. */
let files: Map<string, number>;
let devices: Map<number, Device>;
/** What a command does. */
let command: (open: (path: string) => ReturnType<typeof opened>) => void;

function opened(path: string) {
  const device = devices.get(files.get(path)!)!;
  const stream: Stream = { position: 0 };
  device.open(stream);
  return {
    stream,
    write(bytes: ArrayLike<number>) {
      // FFmpeg writes from somewhere in its own memory.
      const memory = new Uint8Array(bytes.length + 9);
      memory.set(bytes, 5);
      const { position } = stream;
      stream.position += device.write(
        stream,
        memory,
        5,
        bytes.length,
        position,
      );
      memory.fill(0);
    },
    seek(offset: number, whence = 0) {
      stream.position = device.llseek(stream, offset, whence);
    },
    close: () => device.close(stream),
  };
}

beforeEach(async () => {
  said = [];
  files = new Map();
  devices = new Map();
  command = () => {};
  const FS = {
    analyzePath: (path: string) => ({ exists: files.has(path) }),
    unlink: (path: string) => files.delete(path),
    makedev: (major: number, minor: number) => (major << 8) | minor,
    registerDevice: (device: number, does: Device) => devices.set(device, does),
    mkdev(path: string, _mode: number, device: number) {
      if (files.has(path)) throw new Error("File exists");
      files.set(path, device);
    },
  };
  const worker = {
    createFFmpegCore: async () => ({
      FS,
      ret: 0,
      setLogger: () => {},
      setProgress: () => {},
      setTimeout: () => {},
      reset: () => {},
      exec: () => command(opened),
    }),
    postMessage: (message: Message, moved: unknown[] = []) =>
      said.push({ message, moved }),
    onmessage: undefined as unknown as (event: {
      data: Message;
    }) => Promise<void>,
  };
  vi.stubGlobal("self", worker);
  vi.stubGlobal("importScripts", vi.fn());
  vi.resetModules();
  await import("../src/vendor/ffmpeg/worker.js");
  let asked = 0;
  ask = async (type, data = {}) => {
    const id = ++asked;
    await worker.onmessage({ data: { id, type, data } });
    const answer = said.find(({ message }) => message.id === id)!.message;
    if (answer.type === "ERROR") throw new Error(String(answer.data));
    return answer.data;
  };
  await ask("LOAD", { coreURL: "/core.js" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const written = () =>
  said
    .filter(({ message }) => message.type === "WRITE")
    .map(({ message }) => message.data as WriteEvent);
const short = () =>
  written().map(({ path, position, data }) => [path, position, [...data]]);

describe("a file of FFmpeg that nobody keeps", () => {
  it("goes to the page in few pieces, with their places", async () => {
    expect(await ask("CREATE_SINK", { path: "/a" })).toBe(true);
    command = (open) => {
      const file = open("/a");
      file.write([1, 2]);
      file.write([3]);
      expect(written()).toEqual([]);
      // Something at the beginning is only known at the end.
      file.seek(1);
      file.write([9]);
      file.seek(0, 2);
      file.write([4, 5]);
      file.close();
    };
    expect(await ask("EXEC", { args: [] })).toBe(0);
    expect(short()).toEqual([
      ["/a", 0, [1, 2, 3]],
      ["/a", 1, [9]],
      ["/a", 3, [4, 5]],
    ]);
    // The page has all of it before it hears that the command is done.
    expect(said.at(-1)!.message.type).toBe("EXEC");
  });

  it("is nothing to talk about if it stays empty", async () => {
    await ask("CREATE_SINK", { path: "/a" });
    command = (open) => open("/a").close();
    expect(await ask("EXEC", { args: [] })).toBe(0);
    expect(written()).toEqual([]);
  });

  it("can be moved in like any other file", async () => {
    await ask("CREATE_SINK", { path: "/a" });
    command = (open) => {
      const file = open("/a");
      expect(file.stream.seekable).toBe(true);
      file.write([1, 2, 3, 4]);
      file.seek(-1, 1);
      expect(file.stream.position).toBe(3);
      file.seek(-3, 2);
      expect(file.stream.position).toBe(1);
      file.seek(2);
      expect(file.stream.position).toBe(2);
      // Its end stays where it was.
      file.write([7]);
      file.seek(0, 2);
      expect(file.stream.position).toBe(4);
      file.close();
    };
    await ask("EXEC", { args: [] });
    expect(short()).toEqual([
      ["/a", 0, [1, 2, 3, 4]],
      ["/a", 2, [7]],
    ]);
  });

  it("is cut into pieces of a few megabytes, however it is written", async () => {
    await ask("CREATE_SINK", { path: "/a" });
    const all = Uint8Array.from({ length: 10 * MIB }, (_, at) => at % 251);
    command = (open) => {
      const file = open("/a");
      let from = 0;
      for (const length of [3, 5 * MIB, 1, 4 * MIB, MIB - 4]) {
        file.write(all.subarray(from, from + length));
        from += length;
      }
      file.close();
    };
    await ask("EXEC", { args: [] });
    expect(
      written().map(({ position, data }) => [position, data.length]),
    ).toEqual([
      [0, PIECE],
      [PIECE, PIECE],
      [2 * PIECE, 2 * MIB],
    ]);
    const got = new Uint8Array(all.length);
    for (const { position, data } of written()) got.set(data, position);
    expect(Buffer.compare(got, all)).toBe(0);
    // They move to the page instead of being copied.
    for (const { message, moved } of said)
      if (message.type === "WRITE")
        expect(moved).toEqual([(message.data as WriteEvent).data.buffer]);
  });

  it("is a new one for every command, next to others", async () => {
    await ask("CREATE_SINK", { path: "/a" });
    await ask("CREATE_SINK", { path: "/b" });
    const twice = (value: number) => {
      command = (open) => {
        const [a, b] = [open("/a"), open("/b")];
        a.write([value]);
        b.write([value + 1]);
        a.write([value + 2]);
        a.close();
        b.close();
      };
      return ask("EXEC", { args: [] });
    };
    await twice(1);
    await ask("CREATE_SINK", { path: "/a" });
    await twice(5);
    expect(short()).toEqual([
      ["/a", 0, [1, 3]],
      ["/b", 0, [2]],
      ["/a", 0, [5, 7]],
      ["/b", 0, [6]],
    ]);
  });

  it("makes a command wait while the page has too much to take", async () => {
    const waiting = new Int32Array(new SharedArrayBuffer(4));
    await ask("CREATE_SINK", { path: "/a", waiting, most: 3 });
    const waited = vi.spyOn(Atomics, "wait").mockImplementation((() => {
      // The page takes two bytes at a time.
      Atomics.sub(waiting, 0, 2);
      return "ok";
    }) as never);
    const piece = (file: ReturnType<typeof opened>, position: number) => {
      file.seek(position);
      file.write([1, 2, 3]);
    };
    command = (open) => {
      const file = open("/a");
      piece(file, 0);
      piece(file, 10);
      // Exactly as much as it may be.
      expect(Atomics.load(waiting, 0)).toBe(3);
      piece(file, 20);
      expect(waited).not.toHaveBeenCalled();
      expect(Atomics.load(waiting, 0)).toBe(6);
      piece(file, 30);
      expect(waited.mock.calls).toEqual([
        [waiting, 0, 6],
        [waiting, 0, 4],
      ]);
      file.close();
    };
    await ask("EXEC", { args: [] });
    expect(written()).toHaveLength(4);
  });
});
