import assert from "node:assert/strict";
import { test } from "vitest";
import {
  readMp4AudioPresentation,
  type Mp4PresentationOptions,
} from "../src/lib/mp4-presentation";

const concat = (...parts: (Buffer | Buffer[])[]) => Buffer.concat(parts.flat());
function box(
  type: string,
  payload: Buffer = Buffer.alloc(0),
  header = "normal",
) {
  const bytes = Buffer.alloc(header === "extended" ? 16 : 8);
  bytes.writeUInt32BE(
    header === "extended"
      ? 1
      : header === "end"
        ? 0
        : bytes.length + payload.length,
  );
  bytes.write(type, 4);
  if (header === "extended")
    bytes.writeBigUInt64BE(BigInt(bytes.length + payload.length), 8);
  return concat(bytes, payload);
}
type TimingOptions = {
  version?: number;
  scale?: number;
  duration?: number | bigint;
  id?: number;
};
function timed(
  type: "mvhd" | "tkhd" | "mdhd",
  { version = 0, scale = 1000, duration = 0, id = 1 }: TimingOptions = {},
) {
  const bytes = Buffer.alloc(
    { mvhd: 100, tkhd: 84, mdhd: 24 }[type] + (version === 1 ? 12 : 0),
  );
  bytes[0] = version;
  const offset = version === 1 ? 20 : 12;
  bytes.writeUInt32BE(type === "tkhd" ? id : scale, offset);
  const durationOffset = offset + (type === "tkhd" ? 8 : 4);
  if (version === 1) bytes.writeBigUInt64BE(BigInt(duration), durationOffset);
  else bytes.writeUInt32BE(Number(duration), durationOffset);
  return box(type, bytes);
}
function edits(
  entries: readonly (readonly (number | bigint)[])[],
  version = 0,
) {
  const bytes = Buffer.alloc(8 + entries.length * (version === 1 ? 20 : 12));
  bytes[0] = version;
  bytes.writeUInt32BE(entries.length, 4);
  entries.forEach(([duration, mediaTime, rate = 1, fraction = 0], index) => {
    const offset = 8 + index * (version === 1 ? 20 : 12);
    if (version === 1) {
      bytes.writeBigUInt64BE(BigInt(duration), offset);
      bytes.writeBigInt64BE(BigInt(mediaTime), offset + 8);
    } else {
      bytes.writeUInt32BE(Number(duration), offset);
      bytes.writeInt32BE(Number(mediaTime), offset + 4);
    }
    bytes.writeInt16BE(Number(rate), offset + (version === 1 ? 16 : 8));
    bytes.writeInt16BE(Number(fraction), offset + (version === 1 ? 18 : 10));
  });
  return box("elst", bytes);
}
type TrackOptions = {
  id?: number;
  version?: number;
  mediaScale?: number;
  mediaDuration?: number | bigint;
  trackDuration?: number | bigint;
  handler?: string;
  editList?: Buffer;
  extra?: Buffer;
};
function track({
  id = 1,
  version = 0,
  mediaScale = 48000,
  mediaDuration = 240000,
  trackDuration = 8000,
  handler = "soun",
  editList,
  extra = Buffer.alloc(0),
}: TrackOptions = {}) {
  const hdlr = Buffer.alloc(24);
  hdlr.write(handler, 8);
  return box(
    "trak",
    concat(
      timed("tkhd", { id, version, duration: trackDuration }),
      editList ? box("edts", editList) : Buffer.alloc(0),
      box(
        "mdia",
        concat(
          timed("mdhd", {
            version,
            scale: mediaScale,
            duration: mediaDuration,
          }),
          box("hdlr", hdlr),
          extra,
        ),
      ),
    ),
  );
}
type MovieOptions = {
  version?: number;
  movieScale?: number;
  movieDuration?: number | bigint;
  tracks?: Buffer[];
  extra?: Buffer;
  header?: string;
};
function movie({
  version = 0,
  movieScale = 1000,
  movieDuration = 10000,
  tracks = [track()],
  extra = Buffer.alloc(0),
  header = "normal",
}: MovieOptions = {}) {
  return box(
    "moov",
    concat(
      timed("mvhd", { version, scale: movieScale, duration: movieDuration }),
      tracks,
      extra,
    ),
    header,
  );
}
const blob = (bytes: Uint8Array) => new Blob([Uint8Array.from(bytes)]);
const parse = (bytes: Uint8Array, options: Record<string, unknown> = {}) =>
  readMp4AudioPresentation(blob(bytes), {
    trackId: 1,
    ...options,
  } as Mp4PresentationOptions);
const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);

for (const version of [0, 1]) {
  test(`reads version ${version} timing fields and prefers positive track duration`, async () => {
    assert.deepEqual(
      await parse(movie({ version, tracks: [track({ version })] })),
      {
        trackId: 1,
        movieTimescale: 1000,
        mediaTimescale: 48000,
        movieDuration: 10,
        mediaDuration: 5,
        trackDuration: 8,
        presentationStart: 0,
        presentationEnd: 8,
        mediaTimeOffset: 0,
        hasEdit: false,
      },
    );
  });
  test(`reads version ${version} media edits and optional leading silence`, async () => {
    for (const [entries, start, end, offset] of [
      [[[2000, 48000]], 0, 2, -1],
      [
        [
          [1500, -1],
          [2000, 48000],
        ],
        1.5,
        3.5,
        0.5,
      ],
    ] as const) {
      const result = await parse(
        movie({
          version,
          tracks: [
            track({
              version,
              trackDuration: end * 1000,
              editList: edits(entries, version),
            }),
          ],
        }),
      );
      assert.equal(result.hasEdit, true);
      assert.equal(result.presentationStart, start);
      assert.equal(result.presentationEnd, end);
      assert.equal(result.mediaTimeOffset, offset);
    }
  });
  test(`treats zero and all-ones version ${version} metadata durations as unknown`, async () => {
    const unknown = version === 0 ? 0xffffffff : 0xffffffffffffffffn;
    for (const duration of [0, unknown]) {
      const result = await parse(
        movie({
          version,
          movieDuration: duration,
          tracks: [
            track({
              version,
              trackDuration: duration,
              mediaDuration: duration,
            }),
          ],
        }),
      );
      assert.equal(result.movieDuration, null);
      assert.equal(result.trackDuration, null);
      assert.equal(result.mediaDuration, null);
      assert.equal(result.presentationEnd, null);
    }
    const result = await parse(
      movie({
        tracks: [
          track({ version, trackDuration: unknown, mediaDuration: 96000 }),
        ],
      }),
    );
    assert.equal(result.presentationEnd, 2);
  });
}

test("selects the requested first or second audio track by ID and handler", async () => {
  const bytes = movie({
    tracks: [
      track({ id: 1, handler: "vide" }),
      track({ id: 7 }),
      track({
        id: 9,
        mediaScale: 44100,
        mediaDuration: 88200,
        trackDuration: 0,
      }),
    ],
  });
  assert.equal(
    (await parse(bytes, { trackId: 7, timeResolution: 48000 })).mediaDuration,
    5,
  );
  assert.equal(
    (await parse(bytes, { trackId: 9, timeResolution: 44100 })).presentationEnd,
    2,
  );
  await assert.rejects(parse(bytes, { trackId: 1 }));
  await assert.rejects(parse(bytes, { trackId: 99 }));
  await assert.rejects(parse(bytes, { trackId: 7, timeResolution: 44100 }));
  await assert.rejects(
    parse(movie({ tracks: [track(), track({ handler: "vide" })] })),
  );
});

test("supports extended headers and boxes extending to their parent end", async () => {
  for (const header of ["normal", "extended", "end"]) {
    const bytes = concat(
      box("ftyp", Buffer.from("isom0000")),
      box("free", Buffer.alloc(3), "extended"),
      movie({ header }),
    );
    assert.equal((await parse(bytes)).presentationEnd, 8);
  }
  const mdiaTail = track({ extra: box("free", Buffer.from([1, 2, 3]), "end") });
  assert.equal(
    (await parse(movie({ tracks: [mdiaTail] }))).mediaTimescale,
    48000,
  );
});

test("skips unknown subtrees including opaque stbl payloads", async () => {
  let nested = Buffer.from([1, 2, 3]);
  for (let index = 0; index < 12; index++) nested = box("moov", nested);
  const extra = concat(
    box("minf", box("stbl", Buffer.from([255, 0, 1]))),
    box("udta", nested),
  );
  assert.equal(
    (await parse(movie({ tracks: [track({ extra })] }))).presentationEnd,
    8,
  );
});

test("rejects unsupported edit schedules, rates, media times, and excessive source range", async () => {
  for (const entries of [
    [],
    [[0, 0]],
    [[1000, -1]],
    [
      [1000, 0],
      [1000, -1],
    ],
    [
      [1000, 0],
      [1000, 48000],
    ],
    [
      [1000, -1],
      [1000, -1],
    ],
    [
      [1000, -1],
      [1000, 0],
      [1000, 48000],
    ],
    [[1000, 0, 0]],
    [[1000, 0, 2]],
    [[1000, 0, 1, 1]],
    [[1000, -2]],
    [[2000, 240000]],
    [[86400001, 0]],
  ])
    await assert.rejects(
      parse(
        movie({
          tracks: [
            track({
              trackDuration: entries.reduce((sum, entry) => sum + entry[0], 0),
              editList: edits(entries),
            }),
          ],
        }),
      ),
    );
  await assert.rejects(
    parse(
      movie({
        tracks: [track({ editList: edits([[1000, 86400n * 48000n + 1n]], 1) })],
      }),
    ),
  );
});

test("accepts only positive uint32 track IDs and matching positive time resolutions", async () => {
  for (const trackId of [0, -1, 1.5, 2 ** 32, NaN, Infinity, "1"])
    await assert.rejects(parse(movie(), { trackId }));
  for (const timeResolution of [0, -1, NaN, Infinity, 48000.5])
    await assert.rejects(parse(movie(), { timeResolution }));
  assert.equal(
    (
      await parse(movie({ tracks: [track({ id: 0xffffffff })] }), {
        trackId: 0xffffffff,
      })
    ).trackId,
    0xffffffff,
  );
});

test("rejects malformed sizes, truncated metadata, missing boxes, and unsupported versions", async () => {
  const small = Buffer.alloc(8);
  small.writeUInt32BE(4);
  small.write("moov", 4);
  const outside = Buffer.alloc(8);
  outside.writeUInt32BE(1024);
  outside.write("moov", 4);
  const huge = box("moov", Buffer.alloc(0), "extended");
  huge.writeBigUInt64BE(2n ** 53n + 1n, 8);
  const badVersion = timed("mvhd", { duration: 1000 });
  badVersion[8] = 2;
  const truncatedEdit = edits([[1000, 0]]);
  truncatedEdit.writeUInt32BE(2, 12);
  for (const bytes of [
    Buffer.alloc(7),
    small,
    outside,
    huge,
    huge.subarray(0, 12),
    box("moov", Buffer.from([1, 2, 3])),
    movie().subarray(0, -1),
    box("moov", track()),
    box("moov", concat(badVersion, track())),
    movie({ tracks: [box("trak", timed("tkhd", { duration: 1000 }))] }),
    movie({ tracks: [track({ editList: truncatedEdit })] }),
  ])
    await assert.rejects(parse(bytes));
});

test("bounds timescales and all reported duration fields to 24 hours", async () => {
  for (const bytes of [
    movie({ movieScale: 0 }),
    movie({ tracks: [track({ mediaScale: 0 })] }),
    movie({ movieDuration: 86400001 }),
    movie({ tracks: [track({ trackDuration: 86400001 })] }),
    movie({ tracks: [track({ mediaDuration: 86400 * 48000 + 1 })] }),
    movie({ version: 1, movieDuration: BigInt(Number.MAX_SAFE_INTEGER) + 1n }),
  ])
    await assert.rejects(parse(bytes));
  const boundary = await parse(
    movie({
      movieDuration: 86400000,
      tracks: [
        track({ trackDuration: 86400000, mediaDuration: 86400 * 48000 }),
      ],
    }),
  );
  assert.equal(boundary.presentationEnd, 86400);
  const maximumScale = await parse(
    movie({
      movieScale: 0xffffffff,
      tracks: [track({ mediaScale: 0xffffffff })],
    }),
    { timeResolution: 0xffffffff },
  );
  assert.equal(maximumScale.movieTimescale, 0xffffffff);
  assert.equal(maximumScale.mediaTimescale, 0xffffffff);
});

test("enforces box and track counts", async () => {
  const tracks = Array.from({ length: 64 }, (_, index) =>
    track({ id: index + 1 }),
  );
  assert.equal((await parse(movie({ tracks }), { trackId: 64 })).trackId, 64);
  await assert.rejects(
    parse(movie({ tracks: [...tracks, track({ id: 65 })] })),
  );
  await assert.rejects(
    parse(
      concat(
        Array.from({ length: 4097 }, () => box("free")),
        movie(),
      ),
    ),
  );
});

test("rejects source and moov caps before issuing a large read", async () => {
  for (const [bytes, size] of [
    [Buffer.alloc(0), 100 * 1024 * 1024 + 1],
    [box("moov", Buffer.alloc(8)), 8 * 1024 * 1024 + 9],
  ] as const) {
    if (bytes.length) bytes.writeUInt32BE(size);
    const source = blob(bytes);
    Object.defineProperty(source, "size", { value: size });
    const slice = source.slice.bind(source);
    const requests: number[] = [];
    source.slice = (start = 0, end = source.size) => {
      requests.push(end - start);
      return slice(start, end);
    };
    await assert.rejects(
      readMp4AudioPresentation(source, { trackId: 1 }),
      /100 MiB|8 MiB/,
    );
    assert.ok(requests.every((length) => length <= 16));
  }
});

test("validates an explicit caller byte limit without increasing the speech default", async () => {
  for (const maxSourceBytes of [
    0,
    7,
    8.5,
    NaN,
    Infinity,
    500 * 1024 * 1024 + 1,
    "104857600",
  ])
    await assert.rejects(parse(movie(), { maxSourceBytes }));
  await assert.rejects(parse(movie(), { maxSourceBytes: 8 }));
  const bytes = movie();
  assert.equal(
    (await parse(bytes, { maxSourceBytes: bytes.length })).presentationEnd,
    8,
  );
});

test("allows export's existing 500 MiB limit while reading only bounded metadata", async () => {
  const metadata = movie();
  const size = 500 * 1024 * 1024;
  const mediaEnd = size - metadata.length;
  const firstHeader = Buffer.alloc(16);
  firstHeader.writeUInt32BE(mediaEnd);
  firstHeader.write("mdat", 4);
  const source = blob(firstHeader);
  Object.defineProperty(source, "size", { value: size });
  const requests: number[] = [];
  source.slice = (start = 0, end = size) => {
    requests.push(end - start);
    if (start === 0) return blob(firstHeader.subarray(0, end));
    assert.ok(start >= mediaEnd);
    return blob(metadata.subarray(start - mediaEnd, end - mediaEnd));
  };
  await assert.rejects(
    readMp4AudioPresentation(source, { trackId: 1 }),
    /100 MiB/,
  );
  assert.equal(requests.length, 0);
  assert.equal(
    (
      await readMp4AudioPresentation(source, {
        trackId: 1,
        maxSourceBytes: size,
      })
    ).presentationEnd,
    8,
  );
  assert.ok(requests.reduce((sum, length) => sum + length, 0) < 4096);
  assert.ok(requests.every((length) => length <= metadata.length));
});

test("reads small headers and moov while skipping mdat payloads", async () => {
  const ftyp = box("ftyp", Buffer.from("isom0000"));
  const mdat = box("mdat", Buffer.alloc(1024 * 1024));
  const source = blob(concat(ftyp, mdat, movie()));
  const requests: [number, number][] = [];
  const slice = source.slice.bind(source);
  source.slice = (start = 0, end = source.size) => {
    requests.push([start, end]);
    return slice(start, end);
  };
  assert.equal(
    (await readMp4AudioPresentation(source, { trackId: 1 })).presentationEnd,
    8,
  );
  assert.ok(
    requests.reduce((sum, [start, end]) => sum + end - start, 0) < 4096,
  );
  assert.ok(
    requests.every(
      ([start, end]) =>
        end <= ftyp.length + 16 || start >= ftyp.length + mdat.length,
    ),
  );
});

test("preserves cancellation before and during Blob reads", async () => {
  const reason = new Error("Stopped metadata read");
  const before = new AbortController();
  before.abort(reason);
  await assert.rejects(
    readMp4AudioPresentation(blob(movie()), {
      trackId: 1,
      signal: before.signal,
    }),
    (error) => error === reason,
  );
  const during = new AbortController();
  const source = blob(movie());
  const slice = source.slice.bind(source);
  source.slice = (...args) => {
    const part = slice(...args);
    const arrayBuffer = part.arrayBuffer.bind(part);
    part.arrayBuffer = async () => {
      const data = await arrayBuffer();
      during.abort(reason);
      return data;
    };
    return part;
  };
  await assert.rejects(
    readMp4AudioPresentation(source, { trackId: 1, signal: during.signal }),
    (error) => error === reason,
  );
});

// Captured moov metadata from a four-second FFmpeg AAC-LC 48 kHz fixture.
// Keeping only metadata makes this regression self-contained; no audio decoding occurs.
const aacMetadata = Buffer.from(
  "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",
  "base64",
);

test("reads real AAC metadata and respects a shortened presentation edit", async () => {
  const bytes = aacMetadata;
  const original = await parse(bytes, { timeResolution: 48000 });
  assert.equal(original.presentationStart, 0);
  assert.equal(original.presentationEnd, 4);
  near(original.mediaTimeOffset, -1024 / 48000);
  const shortened = Buffer.from(bytes);
  const tag = shortened.indexOf(Buffer.from("elst"));
  assert.ok(tag > 0);
  assert.equal(shortened[tag + 4], 0);
  assert.equal(shortened.readUInt32BE(tag + 8), 1);
  shortened.writeUInt32BE(original.movieTimescale, tag + 12);
  await assert.rejects(parse(shortened));
  const tkhd = shortened.indexOf(Buffer.from("tkhd"));
  assert.ok(tkhd > 0);
  assert.equal(shortened[tkhd + 4], 0);
  shortened.writeUInt32BE(original.movieTimescale, tkhd + 24);
  const result = await parse(shortened);
  assert.equal(result.presentationEnd, 1);
  assert.equal(result.mediaDuration, original.mediaDuration);
  assert.equal(result.mediaTimeOffset, original.mediaTimeOffset);
});
