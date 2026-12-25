import { existsSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CommandError,
  pathOf,
  withConverter,
  type Converter,
} from "../src/lib/converter";
import { ffmpeg, forget, tell, writes } from "./helpers/ffmpeg";

vi.mock(
  "@/vendor/ffmpeg/index.js",
  async () => (await import("./helpers/ffmpeg")).client,
);
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  forget();
});

const files = [
  { name: "one", data: new Blob(["1"]) },
  { name: "two", data: new Blob(["2"]) },
];
const convert = <T>(
  work: (converter: Converter) => Promise<T>,
  signal = new AbortController().signal,
) =>
  withConverter(
    files,
    {
      tool: "The tool",
      instead: "Paper needs none.",
      stuck: "It is stuck.",
      signal,
    },
    work,
  );
const never = () => new Promise<never>(() => {});
const nothing = async () => "nothing";

describe("a converter", () => {
  it("comes from where the install puts it, and goes when it is done", async () => {
    expect(await convert(nothing)).toBe("nothing");
    const [[{ coreURL, wasmURL }]] = ffmpeg.load.mock.calls as unknown as [
      [{ coreURL: string; wasmURL: string }],
    ];
    expect(existsSync(`public${coreURL}`)).toBe(true);
    expect(existsSync(`public${wasmURL}`)).toBe(true);
    expect(ffmpeg.terminate).toHaveBeenCalledOnce();
  });

  it("reads files where they are, without a copy of them", async () => {
    await convert(async () => {
      expect(ffmpeg.createDir).toHaveBeenCalledExactlyOnceWith("/source");
      expect(ffmpeg.mount).toHaveBeenCalledExactlyOnceWith(
        "WORKERFS",
        { blobs: files },
        "/source",
      );
    });
    expect(pathOf("two")).toBe("/source/two");
  });

  it("says that it is missing, and what works without it", async () => {
    const cause = new Error("failed to import ffmpeg-core.js");
    ffmpeg.load.mockRejectedValue(cause);
    const work = vi.fn(nothing);
    await expect(convert(work)).rejects.toMatchObject({
      message:
        "The tool could not load. Check your connection and try again. Paper needs none.",
      cause,
    });
    vi.stubGlobal("navigator", { onLine: false });
    await expect(convert(work)).rejects.toThrow(
      "The tool is not on this device yet.",
    );
    expect(work).not.toHaveBeenCalled();
    expect(ffmpeg.terminate).toHaveBeenCalledTimes(2);
  });

  it("has a minute to load", async () => {
    vi.useFakeTimers();
    ffmpeg.load.mockImplementation(never);
    const converting = expect(convert(nothing)).rejects.toThrow(
      "The tool could not load within 60 seconds. Check your connection and try again.",
    );
    await vi.advanceTimersByTimeAsync(59_999);
    expect(ffmpeg.terminate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await converting;
    expect(ffmpeg.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not even load if nobody waits for it any more", async () => {
    await expect(convert(nothing, AbortSignal.abort())).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(ffmpeg.load).not.toHaveBeenCalled();
  });

  it.each(["load", "mount", "exec", "ffprobe", "createSink"] as const)(
    "stops at once in the middle of `%s`",
    async (name) => {
      const controller = new AbortController();
      const started = Promise.withResolvers<void>();
      ffmpeg[name].mockImplementationOnce(() => {
        started.resolve();
        return never();
      });
      const after = vi.fn();
      const converting = convert(async ({ probe, run }) => {
        await probe("one");
        await run([], { out: () => {} });
        after();
      }, controller.signal);
      const stopped = expect(converting).rejects.toMatchObject({
        name: "AbortError",
      });
      await started.promise;
      expect(ffmpeg.terminate).not.toHaveBeenCalled();
      controller.abort();
      await stopped;
      expect(ffmpeg.terminate).toHaveBeenCalledOnce();
      expect(after).not.toHaveBeenCalled();
    },
  );

  it("has nothing to give to somebody who has left meanwhile", async () => {
    const controller = new AbortController();
    const converting = convert(async ({ run }) => {
      ffmpeg.exec.mockImplementationOnce(async () => {
        controller.abort();
        return 0;
      });
      await run([], {});
      return "too late";
    }, controller.signal);
    await expect(converting).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("what a converter knows about a file", () => {
  it("is what `ffprobe` writes down, whatever its status says", async () => {
    const facts = { format: { duration: "1.5" }, streams: [] };
    ffmpeg.readFile.mockResolvedValue(JSON.stringify(facts));
    expect(await convert(({ probe }) => probe("two"))).toEqual(facts);
    expect(ffmpeg.ffprobe).toHaveBeenCalledExactlyOnceWith([
      ...["-v", "error", "-show_format", "-show_streams", "-show_chapters"],
      ...["-of", "json", "-o", "facts.json", "/source/two"],
    ]);
    expect(ffmpeg.readFile).toHaveBeenCalledExactlyOnceWith(
      "facts.json",
      "utf8",
    );
  });

  it("can be nothing at all, with a reason", async () => {
    ffmpeg.ffprobe.mockImplementation(async () => {
      tell("log", { message: "moov atom not found" });
      return 1;
    });
    ffmpeg.readFile.mockRejectedValue(new Error("FS error"));
    const probing = convert(({ probe }) => probe("one"));
    await expect(probing).rejects.toThrow(CommandError);
    await expect(probing).rejects.toThrow(/^moov atom not found$/);
  });
});

describe("a command", () => {
  const bytes = (...values: number[]) => new Uint8Array(values);

  it("hands over what it writes, in order, and is done when all is taken", async () => {
    const taken: string[] = [];
    const take =
      (name: string, ms: number) =>
      async ({ position, data }: { position: number; data: Uint8Array }) => {
        await new Promise((resolve) => setTimeout(resolve, ms));
        taken.push(`${name} ${position}: ${data.join()}`);
      };
    ffmpeg.exec.mockImplementationOnce(async (args) => {
      expect(args).toEqual(["-i", "/source/one", "/a", "/b"]);
      tell("write", { path: "/a", position: 0, data: bytes(1, 2) });
      tell("write", { path: "/b", position: 0, data: bytes(9) });
      tell("write", { path: "/a", position: 2, data: bytes(3) });
      // Many formats have something at their beginning that comes last.
      tell("write", { path: "/a", position: 0, data: bytes(7) });
      return 0;
    });
    await convert(({ run }) =>
      run(["-i", "/source/one", "/a", "/b"], {
        "/a": take("a", 5),
        "/b": take("b", 0),
      }),
    );
    expect(taken).toEqual(["a 0: 1,2", "b 0: 9", "a 2: 3", "a 0: 7"]);
    expect(
      ffmpeg.createSink.mock.calls.map(([path]: string[]) => path),
    ).toEqual(["/a", "/b"]);
  });

  it("waits while too much of it is not taken yet", async () => {
    let waiting: Int32Array = new Int32Array();
    ffmpeg.createSink.mockImplementationOnce((async (
      _path: string,
      sink: { waiting: Int32Array; most: number },
    ) => {
      waiting = sink.waiting;
      expect(sink.most).toBe(64 * 1024 * 1024);
      return true;
    }) as never);
    const slow = Promise.withResolvers<void>();
    const notified = vi.spyOn(Atomics, "notify");
    ffmpeg.exec.mockImplementationOnce(async () => {
      for (const position of [0, 3]) {
        Atomics.add(waiting, 0, 3);
        tell("write", { path: "/a", position, data: bytes(1, 2, 3) });
      }
      return 0;
    });
    const take = vi.fn(() => slow.promise);
    const converting = convert(({ run }) => run([], { "/a": take }));
    await vi.waitFor(() => expect(take).toHaveBeenCalledOnce());
    // Other threads see this, so a command knows that it has to wait.
    expect(waiting.buffer).toBeInstanceOf(SharedArrayBuffer);
    expect(Atomics.load(waiting, 0)).toBe(6);
    expect(notified).not.toHaveBeenCalled();
    slow.resolve();
    await converting;
    expect(Atomics.load(waiting, 0)).toBe(0);
    expect(notified.mock.calls).toEqual([
      [waiting, 0],
      [waiting, 0],
    ]);
  });

  it("does not wait where pages cannot share memory", async () => {
    vi.stubGlobal("SharedArrayBuffer", undefined);
    const take = vi.fn();
    writes("/a", [1], [2]);
    await convert(({ run }) => run([], { "/a": take }));
    expect(ffmpeg.createSink).toHaveBeenCalledExactlyOnceWith("/a", undefined);
    expect(take).toHaveBeenCalledTimes(2);
  });

  it("ends as soon as nobody can take what it writes", async () => {
    ffmpeg.exec.mockImplementationOnce(() => {
      tell("write", { path: "/a", position: 0, data: bytes(1) });
      tell("write", { path: "/a", position: 1, data: bytes(2) });
      return never();
    });
    const full = new Error("The device is full.");
    const take = vi.fn().mockRejectedValueOnce(full);
    await expect(convert(({ run }) => run([], { "/a": take }))).rejects.toBe(
      full,
    );
    expect(take).toHaveBeenCalledOnce();
    expect(ffmpeg.terminate).toHaveBeenCalledOnce();
  });

  it("gives nothing more to anybody once it is called off", async () => {
    ffmpeg.exec.mockImplementationOnce(() => {
      tell("write", { path: "/a", position: 0, data: bytes(1) });
      tell("write", { path: "/a", position: 1, data: bytes(2) });
      return never();
    });
    const controller = new AbortController();
    const slow = Promise.withResolvers<void>();
    const take = vi.fn(() => slow.promise);
    const stopped = expect(
      convert(({ run }) => run([], { "/a": take }), controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(take).toHaveBeenCalledOnce());
    controller.abort();
    await stopped;
    slow.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(take).toHaveBeenCalledOnce();
  });

  it.each([1, 7, -1])(
    "fails with the status %i, and says why",
    async (status) => {
      ffmpeg.exec.mockImplementationOnce(async () => {
        for (let line = 1; line <= 20; line++)
          tell("log", { message: `Line ${line}` });
        return status;
      });
      const running = convert(({ run }) => run([], {}));
      await expect(running).rejects.toThrow(CommandError);
      // Only the last lines matter.
      await expect(running).rejects.toThrow(
        /^Line 9\n(Line \d+\n){10}Line 20$/,
      );
    },
  );

  it("tells how far it is, as far as it knows", async () => {
    const onProgress = vi.fn();
    ffmpeg.exec.mockImplementationOnce(async () => {
      // It does not know how long some files are.
      for (const progress of [-0.1, NaN, Infinity, 0, 0.4, 1.2])
        tell("progress", { progress });
      return 0;
    });
    await convert(({ run }) => run([], {}, onProgress));
    expect(onProgress.mock.calls).toEqual([[0], [0.4], [1]]);
  });

  it("has nothing to do with the one before", async () => {
    const [first, second, follow] = [vi.fn(), vi.fn(), vi.fn()];
    await convert(async ({ run }) => {
      tell("log", { message: "An old line" });
      writes("/a", [1]);
      await run([], { "/a": first }, follow);
      ffmpeg.exec.mockImplementationOnce(async () => {
        tell("write", { path: "/a", position: 0, data: bytes(2) });
        tell("progress", { progress: 0.5 });
        tell("log", { message: "A new line" });
        return 1;
      });
      await expect(run([], { "/a": second })).rejects.toThrow(/^A new line$/);
    });
    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
    expect(follow).not.toHaveBeenCalled();
  });

  it("is given up after two minutes in which nothing happens", async () => {
    vi.useFakeTimers();
    ffmpeg.exec.mockImplementationOnce(never);
    const stuck = expect(convert(({ run }) => run([], {}))).rejects.toThrow(
      "It is stuck.",
    );
    await vi.advanceTimersByTimeAsync(119_999);
    expect(ffmpeg.terminate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await stuck;
    expect(ffmpeg.terminate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("has these two minutes for itself, however long the way there was", async () => {
    vi.useFakeTimers();
    const wait = (ms: number) =>
      new Promise((resolve) => setTimeout(resolve, ms));
    ffmpeg.load.mockImplementationOnce(() => wait(50_000).then(() => true));
    ffmpeg.exec.mockImplementationOnce(() => wait(119_000).then(() => 0));
    const converting = convert(({ run }) => run([], {}).then(() => "done"));
    await vi.advanceTimersByTimeAsync(169_000);
    expect(await converting).toBe("done");
  });

  it("has all the time it needs, as long as it goes on", async () => {
    vi.useFakeTimers();
    const end = Promise.withResolvers<number>();
    ffmpeg.exec.mockImplementationOnce(() => end.promise);
    const converting = convert(({ run }) => run([], { "/a": () => {} }));
    for (let minute = 0; minute < 30; minute++) {
      await vi.advanceTimersByTimeAsync(100_000);
      // Either of them shows that something happens.
      if (minute % 2) tell("progress", { progress: NaN });
      else tell("write", { path: "/a", position: minute, data: bytes(1) });
    }
    await vi.advanceTimersByTimeAsync(100_000);
    end.resolve(0);
    await converting;
    expect(vi.getTimerCount()).toBe(0);
  });
});
