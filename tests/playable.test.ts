import * as bunny from "mediabunny";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoAudioError } from "../src/lib/no-audio-error";
import { SoundUnsupportedError } from "../src/lib/open-sound";
import { lookAt } from "../src/lib/playable";
import { withEdits, type Part } from "./helpers/edits";
import { makeMedia, renamed } from "./helpers/media-files";
import { wavOf } from "./helpers/wav";

const inspectMedia = vi.hoisted(() => vi.fn());
const openSound = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/media", () => ({ inspectMedia }));
vi.mock("../src/lib/open-sound", async (original) => ({
  ...(await original<typeof import("../src/lib/open-sound")>()),
  openSound,
}));

const dispose = vi.fn();
const seen = { duration: 1, width: 64, height: 36 };
const heard = { duration: 1, width: 0, height: 0 };
beforeEach(() => {
  inspectMedia.mockResolvedValue(seen);
  openSound.mockResolvedValue({ kind: "generic", reader: {}, dispose });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const signal = new AbortController().signal;
const look = (file: Blob) => lookAt(bunny, file, signal);

const mp4 = () => new bunny.Mp4OutputFormat();
describe("a file that is looked at", () => {
  it("is good if everything in it can be seen and heard", async () => {
    const file = await makeMedia(mp4(), { picture: "avc", sound: "aac" });
    expect(await look(file)).toEqual({
      ...{ seen, reason: undefined, isFilm: true },
      ...{ plays: true, isGood: true, hasIndex: true, canMove: true },
    });
    expect(openSound).toHaveBeenCalledExactlyOnceWith(file, {
      ...{ duration: 1, signal },
    });
    expect(dispose).toHaveBeenCalledOnce();
  });

  it("is good without any sound", async () => {
    expect(
      await look(await makeMedia(mp4(), { picture: "avc" })),
    ).toMatchObject({ isGood: true });
    expect(openSound).not.toHaveBeenCalled();
    // This is only known after a while in some files.
    openSound.mockRejectedValue(new NoAudioError());
    const file = await makeMedia(mp4(), { picture: "avc", sound: "ac3" });
    expect(await look(file)).toMatchObject({ isGood: true });
  });

  it("only plays if nobody would hear its sound", async () => {
    openSound.mockRejectedValue(new SoundUnsupportedError("Unknown"));
    const file = await makeMedia(mp4(), { picture: "avc", sound: "ac3" });
    expect(await look(file)).toMatchObject({
      ...{ plays: true, isGood: false, canMove: false },
    });
  });

  it("only plays if ClipRune would be the only one who hears it", async () => {
    const mov = new bunny.MovOutputFormat();
    const usual = await makeMedia(mov, { picture: "avc", sound: "pcm-s32" });
    expect(await look(usual)).toMatchObject({ isGood: true, canMove: true });
    // The same with its bytes in the order of older programs.
    const old = await makeMedia(mov, { picture: "avc", sound: "pcm-s32be" });
    expect(await look(old)).toMatchObject({
      ...{ plays: true, isGood: false, canMove: false },
    });
  });

  it("is not good if something comes back that was cut out", async () => {
    const both = { picture: "avc", sound: "aac" } as const;
    const format = new bunny.Mp4OutputFormat({ fastStart: false });
    const film = await makeMedia(format, both);
    const lookAtParts = async (vide?: readonly Part[], soun = vide) =>
      look(await withEdits(film, { vide, soun }));
    const parts = [
      [0.3, 0],
      [0.2, 0.7],
    ] as const;
    const whole = [[1, 0]] as const;
    const cut = { plays: true, isGood: false, canMove: false };
    expect(await lookAtParts(parts)).toMatchObject(cut);
    expect(await lookAtParts(parts, whole)).toMatchObject(cut);
    expect(await lookAtParts(whole, parts)).toMatchObject(cut);

    // Nobody looks for more of it once a film is over.
    const until = [[0.5, 0]] as const;
    const ended = { isGood: true, canMove: false };
    expect(await lookAtParts(until)).toMatchObject(ended);
    // Most readers would let one go on without the other.
    expect(await lookAtParts(until, whole)).toMatchObject(cut);
    expect(await lookAtParts(whole, until)).toMatchObject(cut);
    openSound.mockResolvedValue({ kind: "native", reader: {}, dispose });
    expect(await lookAtParts(whole, until)).toMatchObject(ended);
    expect(await lookAtParts(until, whole)).toMatchObject(cut);

    // The beginning is what all of them know about.
    expect(await lookAtParts([[0.6, 0.4]])).toMatchObject({
      ...{ isGood: true, canMove: true },
    });
  });

  it("is good if only all of its sound can be decoded at once", async () => {
    // There is no decoder in Node.js, as in some browsers.
    openSound.mockRejectedValue(new SoundUnsupportedError("No decoder"));
    const file = await makeMedia(mp4(), { picture: "avc", sound: "aac" });
    expect(await look(file)).toMatchObject({ isGood: true, canMove: true });
    // With one, there is something wrong with the sound itself.
    vi.spyOn(bunny.InputAudioTrack.prototype, "canDecode").mockResolvedValue(
      true,
    );
    expect(await look(file)).toMatchObject({ isGood: false, canMove: true });
  });

  it("does not play if there is only sound where a picture is", async () => {
    inspectMedia.mockResolvedValue(heard);
    const file = await makeMedia(mp4(), { picture: "avc", sound: "aac" });
    expect(await look(file)).toMatchObject({
      ...{ isFilm: true, plays: false, isGood: false, canMove: false },
    });
    expect(openSound).not.toHaveBeenCalled();
    // Some podcasts have pictures for their chapters.
    const podcast = new Blob([file], { type: "audio/x-m4a" });
    expect(await look(podcast)).toMatchObject({
      ...{ isFilm: false, plays: true, isGood: true },
    });
  });

  it("may only be the wrong kind of file for this browser", async () => {
    const reason = new Error("Your browser cannot read this file.");
    inspectMedia.mockRejectedValue(reason);
    const mkv = new bunny.MkvOutputFormat();
    const file = await makeMedia(mkv, { picture: "avc", sound: "aac" });
    expect(await look(file)).toMatchObject({
      ...{ reason, plays: false, isGood: false, canMove: true },
    });
    // Without a picture, there is nothing to ask.
    const sound = await makeMedia(mkv, { sound: "aac" });
    expect(await look(sound)).toMatchObject({ isFilm: false, canMove: true });
    // Another kind of file does not help where nobody knows the pictures.
    const film = await makeMedia(mp4(), { picture: "avc", sound: "aac" });
    for (const name of ["mp4v", "apch"]) {
      const strange = await renamed(film, "avc1", name);
      expect(await look(strange)).toMatchObject({
        ...{ isFilm: true, canMove: false },
      });
    }
    const other = await renamed(film, "mp4a", "QDM2");
    expect(await look(await renamed(other, "esds", "wave"))).toMatchObject({
      isFilm: true,
      canMove: false,
    });
  });

  it("is moved into another one if anybody here can decode its sound", async () => {
    inspectMedia.mockRejectedValue(new Error("Unknown"));
    const mkv = new bunny.MkvOutputFormat();
    const file = await makeMedia(mkv, { picture: "avc", sound: "ac3" });
    expect(await look(file)).toMatchObject({ canMove: false });
    vi.spyOn(bunny.InputAudioTrack.prototype, "canDecode").mockResolvedValue(
      true,
    );
    expect(await look(file)).toMatchObject({ canMove: true });
  });

  it("is only moved into another one if this browser knows its pictures", async () => {
    inspectMedia.mockRejectedValue(new Error("Unknown"));
    vi.stubGlobal("VideoDecoder", class {});
    const canDecode = vi.spyOn(bunny.InputVideoTrack.prototype, "canDecode");
    const mkv = new bunny.MkvOutputFormat();
    const file = await makeMedia(mkv, { picture: "avc", sound: "aac" });
    canDecode.mockResolvedValue(false);
    expect(await look(file)).toMatchObject({ canMove: false });
    canDecode.mockResolvedValue(true);
    expect(await look(file)).toMatchObject({ canMove: true });
    // Whatever it says about them, they are shown already.
    canDecode.mockResolvedValue(false);
    inspectMedia.mockResolvedValue({ ...seen, duration: Infinity });
    expect(await look(file)).toMatchObject({ plays: false, canMove: true });
  });

  it.each([Infinity, 0, NaN])(
    "does not play if it says that it is %s seconds long",
    async (duration) => {
      inspectMedia.mockResolvedValue({ ...seen, duration });
      const webm = new bunny.WebMOutputFormat();
      const file = await makeMedia(webm, { picture: "vp9", sound: "opus" });
      expect(await look(file)).toMatchObject({
        ...{ plays: false, isGood: false, canMove: true },
      });
      expect(openSound).not.toHaveBeenCalled();
    },
  );

  it("may keep something to itself", async () => {
    inspectMedia.mockRejectedValue(new Error("Unknown"));
    const ts = new bunny.MpegTsOutputFormat();
    const both = await makeMedia(ts, { picture: "avc", sound: "aac" });
    expect(await look(both)).toMatchObject({ isFilm: true, canMove: true });
    // Old cameras have pictures or a sound that are just not mentioned.
    const sound = await makeMedia(ts, { sound: "aac" });
    expect(await look(sound)).toMatchObject({ isFilm: true, canMove: false });
    const picture = await makeMedia(ts, { picture: "avc" });
    expect(await look(picture)).toMatchObject({ canMove: false });

    inspectMedia.mockResolvedValue(heard);
    const ogg = new bunny.OggOutputFormat();
    const film = await makeMedia(ogg, { sound: "opus", type: "video/ogg" });
    expect(await look(film)).toMatchObject({ isFilm: true, plays: false });
    const podcast = await makeMedia(ogg, { sound: "opus", type: "audio/ogg" });
    expect(await look(podcast)).toMatchObject({ isFilm: false, isGood: true });
  });

  it("can be so strange that only the player knows it", async () => {
    const aiff = new Blob(["FORM....AIFF"]);
    const unknown = {
      ...{ isUnknown: true, isGood: false, canMove: false, hasIndex: false },
    };
    expect(await look(aiff)).toMatchObject({ ...unknown, seen, plays: true });
    const reason = new Error("Your browser cannot read this file.");
    inspectMedia.mockRejectedValue(reason);
    expect(await look(aiff)).toMatchObject({
      ...{ ...unknown, reason, plays: false },
    });
    // The sound of old telephone systems is too much for whoever opens it.
    const wav = wavOf([new Float32Array(800)], 8000);
    const bytes = new Uint8Array(await wav.arrayBuffer());
    bytes[20] = 0x31;
    expect(await look(new Blob([bytes]))).toMatchObject(unknown);
  });

  it("says whether every moment of it can be found", async () => {
    const pieces = new bunny.Mp4OutputFormat({ fastStart: "fragmented" });
    const parts = { picture: "avc", sound: "aac" } as const;
    expect(await look(await makeMedia(pieces, parts))).toMatchObject({
      ...{ isGood: true, hasIndex: false, canMove: true },
    });
  });

  it("is closed again, also if somebody has gone meanwhile", async () => {
    const closed = vi.spyOn(bunny.Input.prototype, "dispose");
    const file = await makeMedia(mp4(), { picture: "avc", sound: "aac" });
    await look(file);
    expect(closed).toHaveBeenCalledOnce();
    const controller = new AbortController();
    openSound.mockImplementation(async () => {
      controller.abort();
      throw new Error("Stopped");
    });
    await expect(lookAt(bunny, file, controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(closed).toHaveBeenCalledTimes(2);
    await expect(
      lookAt(bunny, file, AbortSignal.abort()),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(closed).toHaveBeenCalledTimes(2);
  });
});
