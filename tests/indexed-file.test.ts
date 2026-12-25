import * as bunny from "mediabunny";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasIndex, openInput, withIndex } from "../src/lib/indexed-file";
import { boxesOf, isFragmented } from "../src/lib/mp4-boxes";
import { makeMedia } from "./helpers/media-files";
import { wavOf } from "./helpers/wav";

afterEach(() => void vi.restoreAllMocks());
const both = { picture: "avc", sound: "aac" } as const;
const zeros = new Uint8Array(4);
const pieces = () => new bunny.Mp4OutputFormat({ fastStart: "fragmented" });
/** An hour of an MP3 would do as well. */
const mp3 = new Blob(
  Array.from({ length: 20 }, () => {
    const frame = new Uint8Array(417);
    frame.set([0xff, 0xfb, 0x90, 0]);
    return frame;
  }),
  { type: "audio/mpeg" },
);
async function look(file: Blob) {
  const input = openInput(bunny, file);
  const tracks = await input.getTracks();
  const times = await Promise.all(
    tracks.map(async (track) => {
      const sink = new bunny.EncodedPacketSink(track as bunny.InputVideoTrack);
      const packets: string[] = [];
      for await (const { timestamp, data } of sink.packets())
        packets.push(`${timestamp.toFixed(3)}: ${data.join()}`);
      return packets;
    }),
  );
  return { name: (await input.getFormat()).name, times };
}

describe("files in which every moment can be found", () => {
  it("are those that list where everything is", async () => {
    const isIndexed = (file: Blob) => hasIndex(openInput(bunny, file), file);
    expect(
      await isIndexed(await makeMedia(new bunny.Mp4OutputFormat(), both)),
    ).toBe(true);
    expect(await isIndexed(wavOf([new Float32Array(80)], 8000))).toBe(true);
    const mkv = await makeMedia(new bunny.MkvOutputFormat(), both);
    expect(await isIndexed(mkv)).toBe(true);
    expect(await isIndexed(mp3)).toBe(false);
    // Browsers record like this, and so do programs for live streams.
    expect(await isIndexed(await makeMedia(pieces(), both))).toBe(false);
    const mov = new bunny.MovOutputFormat({ fastStart: "fragmented" });
    expect(await isIndexed(await makeMedia(mov, both))).toBe(false);
  });

  it("are also those of QuickTime, whose lists can end with zeros", async () => {
    const mov = new bunny.MovOutputFormat({ fastStart: false });
    const film = await makeMedia(mov, both);
    const list = (await boxesOf(film)).at(-1)!;
    expect(list).toMatchObject({ type: "moov", end: film.size });
    const longer = new DataView(await new Blob([film, zeros]).arrayBuffer());
    longer.setUint32(list.start, list.end - list.start + zeros.length);
    const file = new Blob([longer], { type: film.type });
    expect(await look(file)).toEqual(await look(film));
    expect(await hasIndex(openInput(bunny, file), file)).toBe(true);
  });

  it("can be made of the others, with the same in them", async () => {
    const recorded = await makeMedia(pieces(), both);
    const media = (await withIndex(bunny, recorded))!;
    expect(media.type).toBe("video/mp4");
    expect(await isFragmented(media)).toBe(false);
    // Nobody has to read all of it to find that out.
    const names = (await boxesOf(media)).map(({ type }) => type);
    expect(names).toEqual(["ftyp", "moov", "mdat"]);
    expect(await look(media)).toEqual(await look(recorded));
    const sound = (await withIndex(bunny, mp3))!;
    expect((await look(sound)).times).toEqual((await look(mp3)).times);
    // It has an index of its own, which refers to the frames that are there.
    expect(sound.type).toBe("audio/mp4");
  });

  it("keep the codecs of the web in a file of the web", async () => {
    const mkv = new bunny.MkvOutputFormat();
    const ofTheWeb = { picture: "vp9", sound: "opus" } as const;
    const film = await makeMedia(mkv, ofTheWeb);
    expect((await withIndex(bunny, film))!.type).toBe("video/webm");
    // Nothing else can be in there.
    const other = await makeMedia(mkv, both);
    expect((await withIndex(bunny, other))!.type).toBe("video/mp4");
    // Nothing gets lost if only one of both fits.
    const mixed = await makeMedia(mkv, { picture: "vp9", sound: "aac" });
    const media = (await withIndex(bunny, mixed))!;
    expect(media.type).toBe("video/mp4");
    expect(await look(media)).toEqual({ ...(await look(mixed)), name: "MP4" });
  });

  it("cannot be made of something that fits nowhere", async () => {
    const closed = vi.spyOn(bunny.Input.prototype, "dispose");
    vi.spyOn(bunny.Conversion.prototype, "execute").mockRejectedValue(
      new Error("Broken in the middle"),
    );
    const film = await makeMedia(new bunny.MkvOutputFormat(), both);
    expect(await withIndex(bunny, film)).toBeUndefined();
    expect(closed).toHaveBeenCalledOnce();
  });

  it("tell how much of them is there", async () => {
    const onProgress = vi.fn();
    await withIndex(bunny, await makeMedia(pieces(), both), { onProgress });
    const shares = onProgress.mock.calls.map(([share]) => share as number);
    expect(shares.length).toBeGreaterThan(1);
    expect(shares).toEqual(shares.toSorted((a, b) => a - b));
    expect(shares.at(-1)).toBe(1);
  });

  it("are not made for somebody who has gone", async () => {
    const controller = new AbortController();
    const { signal } = controller;
    const film = await makeMedia(pieces(), both);
    const cancel = vi.spyOn(bunny.Conversion.prototype, "cancel");
    const closed = vi.spyOn(bunny.Input.prototype, "dispose");
    const removed = vi.spyOn(signal, "removeEventListener");
    await expect(
      withIndex(bunny, film, { signal, onProgress: () => controller.abort() }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(cancel).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledOnce();
    expect(removed).toHaveBeenCalledOnce();
  });
});
