import { describe, expect, it } from "vitest";
import { SpeechChannel, awaitWithSignal } from "../src/lib/speech-channel";

describe("one-chunk speech channel", () => {
  it("acknowledges after consumption resumes and rejects a second outstanding chunk", async () => {
    const channel = new SpeechChannel<number>(new AbortController().signal);
    const iterator = channel[Symbol.asyncIterator]();
    let acknowledged = false;
    const first = channel.write(1).then(() => {
      acknowledged = true;
    });
    expect(await iterator.next()).toEqual({ value: 1, done: false });
    await Promise.resolve();
    expect(acknowledged).toBe(false);
    await expect(channel.write(2)).rejects.toThrow("single-chunk");
    const next = iterator.next();
    await first;
    expect(acknowledged).toBe(true);
    const second = channel.write(2);
    expect(await next).toEqual({ value: 2, done: false });
    channel.finish();
    expect(await iterator.next()).toEqual({ value: undefined, done: true });
    await second;
  });
  it("rejects both sides when cancelled while a consumer holds a chunk", async () => {
    const controller = new AbortController();
    const channel = new SpeechChannel<number>(controller.signal);
    const iterator = channel[Symbol.asyncIterator]();
    const sent = channel.write(1);
    await iterator.next();
    controller.abort(new Error("cancelled"));
    await expect(sent).rejects.toThrow("cancelled");
    await expect(iterator.next()).rejects.toThrow("cancelled");
  });
  it("does not allow abandoned or duplicate consumers to resume production", async () => {
    const channel = new SpeechChannel<number>(new AbortController().signal);
    const iterator = channel[Symbol.asyncIterator]();
    const sent = channel.write(1);
    await iterator.next();
    await expect(channel[Symbol.asyncIterator]().next()).rejects.toThrow(
      "one consumer",
    );
    await iterator.return(undefined);
    await sent;
    await expect(channel.write(2)).rejects.toThrow("stopped");
  });
  it("preserves an undefined failure as a terminal rejection", async () => {
    const channel = new SpeechChannel<number>(new AbortController().signal);
    channel.fail(undefined);
    await expect(channel.write(1)).rejects.toBeUndefined();
    await expect(
      channel[Symbol.asyncIterator]().next(),
    ).rejects.toBeUndefined();
  });
  it("observes late work rejection when cancellation wins", async () => {
    const controller = new AbortController();
    let fail!: (error: unknown) => void;
    const work = new Promise<void>((_, reject) => {
      fail = reject;
    });
    const guarded = awaitWithSignal(work, controller.signal);
    controller.abort(new Error("cancelled"));
    await expect(guarded).rejects.toThrow("cancelled");
    fail(new Error("late failure"));
    await Promise.resolve();
  });
});
