import { describe, expect, it } from "vitest";
import { factsOf } from "../src/lib/source-facts";

/** What `ffprobe` says about the parts of a usual film. */
const film = {
  index: 0,
  codec_name: "mpeg2video",
  codec_type: "video",
  width: 1920,
  height: 1080,
  pix_fmt: "yuv420p",
  sample_aspect_ratio: "1:1",
  color_space: "bt470bg",
  color_transfer: "gamma28",
  color_primaries: "bt709",
  r_frame_rate: "30000/1001",
  avg_frame_rate: "30000/1001",
  disposition: { default: 0, attached_pic: 0 },
};
const sound = {
  index: 1,
  codec_name: "ac3",
  codec_type: "audio",
  channels: 6,
  r_frame_rate: "0/0",
  avg_frame_rate: "0/0",
  disposition: { default: 0 },
};
const factsIn = (...streams: object[]) => factsOf({ streams });
const pictureOf = (changes: object) =>
  factsIn({ ...film, ...changes }).picture!;

describe("what is in a file", () => {
  it("is told by FFmpeg, in its own words", () => {
    expect(
      factsOf({
        streams: [film, sound],
        chapters: [],
        format: { duration: "61.500000", format_name: "mpegts" },
      }),
    ).toEqual({
      picture: {
        track: 0,
        codec: "mpeg2video",
        pixels: "yuv420p",
        width: 1920,
        height: 1080,
        rate: { pictures: 30_000, seconds: 1001 },
        colors: { primaries: "bt709", transfer: "gamma28", matrix: "bt470bg" },
      },
      sound: { track: 1, codec: "ac3", channels: 6 },
      duration: 61.5,
      chapters: [],
    });
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["an empty answer", {}],
    ["lists that are none", { streams: "?", chapters: 3, format: [] }],
    [
      "parts without a kind or a size",
      {
        streams: [
          null,
          { index: 0 },
          { index: -1, codec_type: "audio", codec_name: "aac", channels: 2 },
          { ...film, width: 0 },
          { ...film, height: "tall" },
          { ...sound, channels: 0 },
          { ...sound, codec_type: "data" },
        ],
        chapters: [{ tags: { title: "Nowhere" } }, { start_time: "soon" }],
        format: { duration: "N/A" },
      },
    ],
  ])("is nothing if the answer is %s", (_, answer) => {
    expect(factsOf(answer)).toEqual({ chapters: [] });
  });

  it("can be known in parts", () => {
    // Raw streams do not say how long they are.
    for (const duration of ["N/A", "0.000000", undefined])
      expect(factsOf({ format: { duration } }).duration).toBeUndefined();
    expect(factsOf({ format: { duration: "0.25" } }).duration).toBe(0.25);
    expect(pictureOf({ pix_fmt: undefined }).pixels).toBe("");
    expect(
      pictureOf({
        color_space: undefined,
        color_transfer: undefined,
        color_primaries: undefined,
        disposition: undefined,
      }).colors,
    ).toEqual({});
  });
});

describe("the picture of a file", () => {
  const sizeOf = (changes: object) => {
    const { width, height } = pictureOf(changes);
    return [width, height];
  };

  it("has square pixels, whatever they were on a disc or a tape", () => {
    const disc = { width: 720, height: 480 };
    expect(sizeOf({ ...disc, sample_aspect_ratio: "32:27" })).toEqual([
      854, 480,
    ]);
    expect(sizeOf({ ...disc, sample_aspect_ratio: "8:9" })).toEqual([640, 480]);
    // Many files do not know.
    for (const sample_aspect_ratio of ["0:1", "N/A", undefined])
      expect(sizeOf({ ...disc, sample_aspect_ratio })).toEqual([720, 480]);
  });

  it("stands upright if the camera did", () => {
    const turned = (...rotations: unknown[]) =>
      sizeOf({
        side_data_list: rotations.map((rotation) => ({
          side_data_type: "Display Matrix",
          rotation,
        })),
      });
    expect(turned(-90)).toEqual([1080, 1920]);
    expect(turned(90)).toEqual([1080, 1920]);
    expect(turned(270)).toEqual([1080, 1920]);
    expect(turned(180)).toEqual([1920, 1080]);
    expect(turned(0)).toEqual([1920, 1080]);
    expect(turned("up", undefined)).toEqual([1920, 1080]);
    // First its pixels become square, then it is turned.
    expect(
      sizeOf({
        width: 1440,
        sample_aspect_ratio: "4:3",
        side_data_list: [{ rotation: -90 }],
      }),
    ).toEqual([1080, 1920]);
  });

  it("is no larger than what this app can work with", () => {
    expect(sizeOf({ width: 3840, height: 2160 })).toEqual([2560, 1440]);
    expect(sizeOf({ width: 2160, height: 3840 })).toEqual([1440, 2560]);
    // Encoders want whole pairs of pixels.
    expect(sizeOf({ width: 641, height: 359 })).toEqual([642, 360]);
  });

  it("changes as often as it did", () => {
    const rateOf = (r_frame_rate?: string, avg_frame_rate?: string) => {
      const { pictures, seconds } = pictureOf({
        r_frame_rate,
        avg_frame_rate,
      }).rate;
      return `${pictures}/${seconds}`;
    };
    expect(rateOf("25/1", "25/1")).toBe("25/1");
    expect(rateOf("60/1", "60/1")).toBe("60/1");
    // Some are left out where nothing moves.
    expect(rateOf("60/1", "45/1")).toBe("60/1");
    // Two halves of a picture count as one.
    expect(rateOf("30000/1001", "60000/1001")).toBe("30000/1001");
    // This only says how exact the times are.
    expect(rateOf("1000/1", "30/1")).toBe("30/1");
    expect(rateOf("90000/1", "2997/100")).toBe("2997/100");
    // Slow motion: every second or fourth one of them.
    expect(rateOf("120/1", "120/1")).toBe("120/2");
    expect(rateOf("240000/1001", "240000/1001")).toBe("240000/4004");
    expect(rateOf("90000/1", "120/1")).toBe("120/2");
    expect(rateOf("120/1", "0/0")).toBe("120/2");
    for (const nothing of ["0/0", "?", undefined])
      expect(rateOf(nothing, nothing)).toBe("30/1");
  });
});

describe("the parts of a file that are used", () => {
  const cover = {
    ...film,
    index: 3,
    codec_name: "mjpeg",
    disposition: { attached_pic: 1 },
  };

  it("are the film, and not a picture that belongs to it", () => {
    const facts = factsIn(sound, cover, { ...film, index: 4 });
    expect(facts.picture?.track).toBe(4);
    expect(facts).not.toHaveProperty("cover");
  });

  it("are the sound and its cover, if there is no film", () => {
    const facts = factsIn(sound, cover);
    expect(facts).not.toHaveProperty("picture");
    expect(facts).toMatchObject({ sound: { track: 1 }, cover: 3 });
    expect(factsIn(sound)).not.toHaveProperty("cover");
  });

  it("are the sound that the file itself would play", () => {
    const [english, french, unknown] = [
      sound,
      { ...sound, index: 2, codec_name: "dts" },
      { ...sound, index: 5, codec_name: undefined },
    ];
    expect(factsIn(film, english, french).sound?.track).toBe(1);
    expect(
      factsIn(film, english, { ...french, disposition: { default: 1 } }).sound,
    ).toEqual({ track: 2, codec: "dts", channels: 6 });
    // Newer phones add one that nobody else knows.
    expect(
      factsIn(film, { ...unknown, disposition: { default: 1 } }, french).sound
        ?.track,
    ).toBe(2);
    expect(factsIn(film)).not.toHaveProperty("sound");
  });

  it("are there even if FFmpeg has no name for them", () => {
    // Otherwise, a film would lose them without a word.
    const [picture, noise] = [
      { ...film, codec_name: undefined },
      { ...sound, codec_name: undefined, disposition: { default: 1 } },
    ];
    const facts = factsIn(picture, noise);
    expect(facts).toMatchObject({
      picture: { track: 0, codec: "", width: 1920, height: 1080 },
      sound: { track: 1, codec: "", channels: 6 },
    });
    // One that it knows is better, wherever it is.
    expect(
      factsIn(picture, noise, { ...film, index: 2 }, { ...sound, index: 3 }),
    ).toMatchObject({ picture: { track: 2 }, sound: { track: 3 } });
  });

  it("are its chapters, with or without a title", () => {
    const { chapters } = factsOf({
      chapters: [
        { id: 0, start_time: "0.000000", tags: { title: "Hello" } },
        { id: 1, start_time: "62.500000" },
        { id: 2, start_time: "80.000000", tags: { title: 7 } },
        { id: 3, start_time: "-1.000000", tags: { title: "Before" } },
        { id: 4 },
      ],
    });
    expect(chapters).toEqual([
      { time: 0, title: "Hello" },
      { time: 62.5, title: "" },
      { time: 80, title: "" },
    ]);
  });
});
