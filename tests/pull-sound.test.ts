import { describe, expect, it, vi } from "vitest";
import { readerOf, type AudioReader } from "../src/lib/audio-reader";
import { chunksOf } from "../src/lib/pull-sound";

const RATE = 8000;
const counting = (frames: number) =>
  Float32Array.from({ length: frames }, (_, index) => index);

describe("reading a sound piece by piece", () => {
  it("gives all of it, one piece whenever somebody asks", async () => {
    const samples = counting(10_000);
    const decode = vi.fn(readerOf([samples], RATE).decode);
    const source = { ...readerOf([samples], RATE), decode };
    let handed = 0;
    const counted: AudioReader = {
      ...source,
      decode: (consume, options) =>
        source.decode((chunk) => {
          handed++;
          return consume(chunk);
        }, options),
    };
    const options = { startTime: 0.1 };
    const chunks = chunksOf(counted, options);
    expect(decode).not.toHaveBeenCalled();
    const heard: number[] = [];
    for await (const { startFrame, planes } of chunks) {
      expect(startFrame).toBe(800 + heard.length);
      heard.push(...planes[0]);
      // Nothing is read before somebody wants it.
      await new Promise((resolve) => setTimeout(resolve));
      expect(handed).toBe(Math.ceil(heard.length / 4096));
    }
    expect(heard).toEqual([...samples.subarray(800)]);
    expect(decode.mock.calls[0][1]).toBe(options);
    expect(await chunks.next()).toEqual({ done: true, value: undefined });
  });

  it("lets several be read at once", async () => {
    const both = [counting(9000), counting(9000).map((value) => -value)];
    const [one, two] = both.map((plane) => chunksOf(readerOf([plane], RATE)));
    for (let piece = 0; piece < 3; piece++) {
      const [a, b] = await Promise.all([one.next(), two.next()]);
      expect(a.value!.planes[0].map((value) => -value)).toEqual(
        b.value!.planes[0],
      );
    }
    expect((await one.next()).done).toBe(true);
  });

  it("closes a sound that nobody listens to any more", async () => {
    let isOpen = false;
    let handed = 0;
    const source: AudioReader = {
      ...readerOf([counting(50_000)], RATE),
      async decode(consume, options) {
        isOpen = true;
        handed = 0;
        try {
          await readerOf([counting(50_000)], RATE).decode((chunk) => {
            handed++;
            return consume(chunk);
          }, options);
        } finally {
          await Promise.resolve();
          isOpen = false;
        }
      },
    };
    for await (const { startFrame } of chunksOf(source)) {
      expect(isOpen).toBe(true);
      if (startFrame) break;
    }
    expect(isOpen).toBe(false);
    // Nothing is read that nobody will hear.
    expect(handed).toBe(2);
    const chunks = chunksOf(source);
    await chunks.next();
    expect(isOpen).toBe(true);
    await chunks.return();
    expect(isOpen).toBe(false);
    expect(handed).toBe(1);
  });

  it("passes on what goes wrong, however late somebody asks", async () => {
    const problem = new Error("Broken");
    const unnoticed = vi.fn();
    process.on("unhandledRejection", unnoticed);
    try {
      const broken: AudioReader = {
        ...readerOf([counting(100)], RATE),
        async decode(consume) {
          const chunk = { startFrame: 0, sampleRate: RATE };
          const planes = [counting(100)];
          const size = { numberOfFrames: 100, numberOfChannels: 1 };
          // Some readers give up although nobody has answered yet.
          await Promise.race([
            consume({ ...chunk, ...size, planes }),
            Promise.resolve(),
          ]);
          throw problem;
        },
      };
      const chunks = chunksOf(broken);
      expect((await chunks.next()).value!.numberOfFrames).toBe(100);
      await new Promise((resolve) => setTimeout(resolve, 20));
      await expect(chunks.next()).rejects.toBe(problem);
      // Nobody has to hear about it who has had enough.
      const others = chunksOf(broken);
      await others.next();
      await others.return();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unnoticed).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unnoticed);
    }
  });
});
