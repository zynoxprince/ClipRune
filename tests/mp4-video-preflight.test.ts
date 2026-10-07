import assert from "node:assert/strict";
import { test } from "vitest";
import {
  Mp4VideoPreflightError,
  preflightMp4Video,
} from "../src/lib/mp4-video-preflight";

const concat = (...parts: Buffer[]) => Buffer.concat(parts);
function box(
  type: string,
  payload: Buffer = Buffer.alloc(0),
  extended = false,
) {
  const header = Buffer.alloc(extended ? 16 : 8);
  header.writeUInt32BE(extended ? 1 : header.length + payload.length);
  header.write(type, 4, "latin1");
  if (extended)
    header.writeBigUInt64BE(BigInt(header.length + payload.length), 8);
  return concat(header, payload);
}
function words(...numbers: number[]) {
  const data = Buffer.alloc(numbers.length * 4);
  numbers.forEach((n, i) => data.writeUInt32BE(n >>> 0, i * 4));
  return data;
}
function matrix(rotation = 0) {
  const [a, b, c, d] = (
    {
      0: [65536, 0, 0, 65536],
      90: [0, 65536, -65536, 0],
      180: [-65536, 0, 0, -65536],
      270: [0, -65536, 65536, 0],
    } as Record<number, number[]>
  )[rotation];
  return words(a, b, 0, c, d, 0, 0, 0, 0x40000000);
}
function timed(
  type: "mvhd" | "tkhd" | "mdhd",
  { version = 0, scale = 1000, duration = 4000, id = 1, rotation = 0 } = {},
) {
  const data = Buffer.alloc(
    { mvhd: 100, tkhd: 84, mdhd: 24 }[type] + (version === 1 ? 12 : 0),
  );
  data[0] = version;
  const at = version === 1 ? 20 : 12;
  data.writeUInt32BE(type === "tkhd" ? id : scale, at);
  if (version === 1)
    data.writeBigUInt64BE(BigInt(duration), at + (type === "tkhd" ? 8 : 4));
  else data.writeUInt32BE(duration, at + (type === "tkhd" ? 8 : 4));
  if (type === "mvhd") matrix(rotation).copy(data, version === 1 ? 48 : 36);
  if (type === "tkhd") {
    matrix(rotation).copy(data, version === 1 ? 52 : 40);
    data.writeUInt32BE(320 * 65536, version === 1 ? 88 : 76);
    data.writeUInt32BE(180 * 65536, version === 1 ? 92 : 80);
  }
  return box(type, data);
}
function editList(edits: number[][], version = 0) {
  const data = Buffer.alloc(8 + edits.length * (version === 1 ? 20 : 12));
  data[0] = version;
  data.writeUInt32BE(edits.length, 4);
  edits.forEach(([duration, time, rate = 65536], i) => {
    const at = 8 + i * (version === 1 ? 20 : 12);
    if (version === 1) {
      data.writeBigUInt64BE(BigInt(duration), at);
      data.writeBigInt64BE(BigInt(time), at + 8);
    } else {
      data.writeUInt32BE(duration, at);
      data.writeInt32BE(time, at + 4);
    }
    data.writeInt32BE(rate, at + (version === 1 ? 16 : 8));
  });
  return box("edts", box("elst", data));
}
type TrackOptions = {
  id?: number;
  audio?: boolean;
  version?: number;
  rotation?: number;
  duration?: number;
  scale?: number;
  samples?: number;
  sampleSize?: number;
  variableSizes?: number[];
  offsets?: number[];
  co64?: bigint[];
  ctts?: number[];
  cttsVersion?: number;
  edits?: number[][];
  sync?: number[];
  extra?: Buffer;
  entryExtra?: Buffer;
  external?: boolean;
  mediaExtra?: Buffer;
  chunkSamples?: number;
};
function track({
  id = 1,
  audio = false,
  version = 0,
  rotation = 0,
  duration = 4000,
  scale = 1000,
  samples = 4,
  sampleSize = 1,
  variableSizes,
  offsets = [8],
  co64,
  ctts,
  cttsVersion = 0,
  edits,
  sync = [1],
  extra = Buffer.alloc(0),
  entryExtra = Buffer.alloc(0),
  external = false,
  mediaExtra = Buffer.alloc(0),
  chunkSamples = samples,
}: TrackOptions = {}) {
  const handler = Buffer.alloc(24);
  handler.write(audio ? "soun" : "vide", 8);
  const entry = Buffer.alloc(audio ? 28 : 78);
  entry.writeUInt16BE(1, 6);
  if (!audio) {
    entry.writeUInt16BE(320, 24);
    entry.writeUInt16BE(180, 26);
  }
  const description = box(
    "stsd",
    concat(
      words(0, 1),
      box(
        audio ? "mp4a" : "avc1",
        concat(
          entry,
          box(
            audio ? "esds" : "avcC",
            audio ? Buffer.alloc(4) : Buffer.from([1, 100, 0, 10, 255, 224, 0]),
          ),
          entryExtra,
        ),
      ),
    ),
  );
  const sizes = box(
    "stsz",
    concat(
      words(0, variableSizes ? 0 : sampleSize, samples),
      variableSizes ? words(...variableSizes) : Buffer.alloc(0),
    ),
  );
  const composition = ctts
    ? box(
        "ctts",
        concat(
          words(cttsVersion << 24, ctts.length),
          ...ctts.map((n) => words(1, n)),
        ),
      )
    : Buffer.alloc(0);
  const chunks = co64
    ? box(
        "co64",
        concat(
          words(0, co64.length),
          ...co64.map((n) => {
            const b = Buffer.alloc(8);
            b.writeBigUInt64BE(n);
            return b;
          }),
        ),
      )
    : box("stco", words(0, offsets.length, ...offsets));
  const tables = concat(
    description,
    sizes,
    box("stts", words(0, 1, samples, 1000)),
    composition,
    chunks,
    box("stsc", words(0, 1, 1, chunkSamples, 1)),
    box("stss", words(0, sync.length, ...sync)),
    extra,
  );
  const dref = box(
    "dinf",
    box("dref", concat(words(0, 1), box("url ", words(external ? 0 : 1)))),
  );
  return box(
    "trak",
    concat(
      timed("tkhd", { id, version, duration, rotation }),
      edits ? editList(edits, version) : Buffer.alloc(0),
      box(
        "mdia",
        concat(
          timed("mdhd", { version, scale, duration: samples * 1000 }),
          box("hdlr", handler),
          box(
            "minf",
            concat(
              box(audio ? "smhd" : "vmhd", Buffer.alloc(audio ? 8 : 12)),
              dref,
              box("stbl", tables),
            ),
          ),
          mediaExtra,
        ),
      ),
    ),
  );
}
function movie({
  tracks = [track()],
  version = 0,
  duration = 4000,
  rotation = 0,
  extra = Buffer.alloc(0),
  payload = Buffer.alloc(16),
  extended = false,
}: {
  tracks?: Buffer[];
  version?: number;
  duration?: number;
  rotation?: number;
  extra?: Buffer;
  payload?: Buffer;
  extended?: boolean;
} = {}) {
  return concat(
    box("mdat", payload),
    box(
      "moov",
      concat(timed("mvhd", { version, duration, rotation }), ...tracks, extra),
      extended,
    ),
  );
}
const parse = (
  bytes: Buffer,
  options: Parameters<typeof preflightMp4Video>[1] = {},
) => preflightMp4Video(new Blob([Uint8Array.from(bytes)]), options);
const invalid = (bytes: Buffer, pattern: RegExp) =>
  assert.rejects(
    parse(bytes),
    (error) =>
      error instanceof Mp4VideoPreflightError && pattern.test(error.message),
  );
function replaceWord(
  bytes: Buffer,
  type: string,
  relative: number,
  value: number,
) {
  const copy = Buffer.from(bytes);
  copy.writeUInt32BE(value, copy.indexOf(type) + 4 + relative);
  return copy;
}

for (const version of [0, 1])
  test(`validates version ${version} headers and B-frame composition beyond decode duration`, async () => {
    const result = await parse(
      movie({
        version,
        extended: true,
        tracks: [
          track({
            version,
            id: 7,
            ctts: [1000, 3000, 0, 0],
            edits: [[4000, 1000]],
          }),
        ],
      }),
    );
    assert.equal(result.trackId, 7);
    assert.equal(result.videoSampleCount, 4);
    assert.equal(result.totalSampleCount, 4);
    assert.deepEqual(result.presentation, {
      trackId: 7,
      movieTimescale: 1000,
      mediaTimescale: 1000,
      movieDuration: 4,
      mediaDuration: 4,
      trackDuration: 4,
      presentationStart: 0,
      presentationEnd: 4,
      mediaTimeOffset: -1,
      hasEdit: true,
      compositionStart: 1,
      compositionEnd: 5,
    });
    assert.equal(result.timingTolerance, 0.002);
  });
test("returns shortened and leading edit boundaries without silently rebasing them", async () => {
  const shortened = await parse(
    movie({ tracks: [track({ duration: 1000, edits: [[1000, 0]] })] }),
  );
  assert.equal(shortened.presentation.presentationEnd, 1);
  assert.equal(shortened.presentation.compositionEnd, 4);
  const leading = await parse(
    movie({
      duration: 5000,
      tracks: [
        track({
          duration: 5000,
          edits: [
            [1000, -1],
            [4000, 0],
          ],
        }),
      ],
    }),
  );
  assert.equal(leading.presentation.presentationStart, 1);
  assert.equal(leading.presentation.presentationEnd, 5);
  assert.equal(leading.presentation.mediaTimeOffset, 1);
});
test("keeps overall movie duration separate from video presentation when audio is longer", async () => {
  const result = await parse(
    movie({
      duration: 6000,
      tracks: [
        track(),
        track({ audio: true, id: 2, samples: 6, duration: 6000 }),
      ],
    }),
  );
  assert.equal(result.presentation.movieDuration, 6);
  assert.equal(result.presentation.presentationEnd, 4);
  assert.equal(result.totalSampleCount, 10);
});
for (const rotation of [0, 90, 180, 270])
  test(`accepts quarter-turn ${rotation} track transform`, async () =>
    assert.equal(
      (await parse(movie({ tracks: [track({ rotation })] }))).rotation,
      rotation,
    ));
test("accepts signed composition offsets without sorting decode order", async () => {
  const result = await parse(
    movie({
      tracks: [track({ ctts: [0, 2000, -1000, -1000], cttsVersion: 1 })],
    }),
  );
  assert.equal(result.presentation.compositionStart, 0);
  assert.equal(result.presentation.compositionEnd, 4);
});
test("validates ordinary self-contained audio roll groups", async () => {
  const groups = concat(
    box(
      "sgpd",
      concat(words(1 << 24), Buffer.from("roll"), words(2, 1), Buffer.alloc(2)),
    ),
    box("sbgp", concat(words(0), Buffer.from("roll"), words(1, 4, 1))),
  );
  assert.equal(
    (
      await parse(
        movie({
          tracks: [track(), track({ audio: true, id: 2, extra: groups })],
        }),
      )
    ).totalSampleCount,
    8,
  );
});
test("accepts variable-size samples, multiple chunks and safe 64-bit offsets", async () => {
  const result = await parse(
    movie({
      tracks: [
        track({
          variableSizes: [1, 2, 3, 4],
          co64: [8n, 11n],
          chunkSamples: 2,
        }),
      ],
    }),
  );
  assert.equal(result.videoSampleCount, 4);
});
test("does not read media payload or call a browser decoder", async () => {
  const bytes = movie({ payload: Buffer.alloc(1024 * 1024) });
  const source = new Blob([Uint8Array.from(bytes)]);
  const reads: [number, number][] = [];
  const original = source.slice.bind(source);
  source.slice = (start = 0, end = source.size, type) => {
    reads.push([start, end]);
    return original(start, end, type);
  };
  await preflightMp4Video(source);
  assert.ok(reads.every(([a, b]) => a >= 1024 * 1024 + 8 || b <= 16));
  assert.ok(reads.reduce((sum, [a, b]) => sum + b - a, 0) < 8192);
});
test("rejects invalid, duplicate and ambiguous video tracks", async () => {
  await invalid(movie({ tracks: [track({ id: 0 })] }), /track IDs/);
  await invalid(
    movie({ tracks: [track(), track({ id: 1, audio: true })] }),
    /track IDs/,
  );
  await invalid(
    movie({ tracks: [track(), track({ id: 2 })] }),
    /ambiguous video/,
  );
  await invalid(movie({ tracks: [track({ audio: true })] }), /ambiguous video/);
  await invalid(
    movie({
      tracks: Array.from({ length: 9 }, (_, i) =>
        track({ id: i + 1, audio: i > 0 }),
      ),
    }),
    /track count/,
  );
});
test("rejects non-unit, repeated, out-of-bounds and contradictory edits", async () => {
  for (const edits of [
    [[4000, 0, 131072]],
    [
      [1000, 0],
      [3000, 1000],
    ],
    [[4000, 1000]],
    [[1000, -1]],
    [
      [1000, 0],
      [1000, -1],
    ],
  ])
    await invalid(movie({ tracks: [track({ edits })] }), /edit/);
  await invalid(movie({ tracks: [track({ edits: [[1000, 0]] })] }), /endpoint/);
  await invalid(
    movie({
      tracks: [
        track({
          scale: 12800,
          duration: 251,
          edits: [
            [1, -1],
            [250, 0],
          ],
        }),
      ],
    }),
    /whole media ticks/,
  );
});
test("rejects malformed and over-budget metadata before sample expansion", async () => {
  await invalid(
    movie({ tracks: [track({ samples: 100001, scale: 2000 })] }),
    /expanded sample/,
  );
  await invalid(replaceWord(movie(), "stts", 8, 0xffffffff), /expansion/);
  await invalid(replaceWord(movie(), "stts", 4, 0xffffffff), /entries/);
  await invalid(replaceWord(movie(), "stsz", 8, 0xffffffff), /expanded sample/);
  await invalid(
    movie({ extra: box("free", Buffer.alloc(8 * 1024 * 1024)) }),
    /metadata size/,
  );
  await invalid(
    concat(...Array.from({ length: 129 }, () => box("free")), movie()),
    /top-level box/,
  );
  await invalid(
    movie({
      extra: concat(...Array.from({ length: 4097 }, () => box("free"))),
    }),
    /box count/,
  );
});
test("rejects recursive table injection, fragments, protected and unknown layouts", async () => {
  for (const type of ["sinf", "wave", "mdia", "stz2", "senc"])
    await invalid(
      movie({
        tracks: [
          track({ extra: box(type, box("stts", words(0, 1, 0xffffffff, 1))) }),
        ],
      }),
      /child|protected/,
    );
  for (const type of ["moof", "sidx"])
    await invalid(concat(box(type), movie()), /fragmented/);
  await invalid(movie({ extra: box("mvex") }), /fragmented/);
  await invalid(
    movie({ tracks: [track({ entryExtra: box("sinf") })] }),
    /sample entry child/,
  );
});
test("rejects duplicate, near-identical and demuxer-ambiguous presentation times", async () => {
  await invalid(
    movie({ tracks: [track({ ctts: [1000, 0, 0, 0] })] }),
    /duplicate/,
  );
  await invalid(
    movie({ tracks: [track({ ctts: [0x80000000, 0, 0, 0] })] }),
    /signed range/,
  );
  await invalid(
    movie({ tracks: [track({ scale: 1_000_000_000, ctts: [999, 0, 0, 0] })] }),
    /ambiguous/,
  );
});
test("rejects sample sizes and offsets that escape actual mdat bytes", async () => {
  await invalid(
    movie({ tracks: [track({ sampleSize: 0xffffffff })] }),
    /outside media/,
  );
  await invalid(
    movie({ tracks: [track({ variableSizes: [1, 0, 1, 1] })] }),
    /empty packet/,
  );
  for (const offsets of [[0], [7], [23], [1024]])
    await invalid(movie({ tracks: [track({ offsets })] }), /outside media/);
  await invalid(
    movie({ tracks: [track({ co64: [0xffffffffffffffffn] })] }),
    /precision/,
  );
  await invalid(
    movie({ tracks: [track({ offsets: [8, 9], chunkSamples: 3 })] }),
    /chunk expansion/,
  );
});
test("rejects unsorted/out-of-range keys, external references and unsupported geometry", async () => {
  for (const sync of [[1, 1], [3, 1], [0], [5]])
    await invalid(movie({ tracks: [track({ sync })] }), /key index/);
  await invalid(
    movie({ tracks: [track({ external: true })] }),
    /full-box header/,
  );
  await invalid(movie({ rotation: 90 }), /movie-level rotation/);
  await invalid(replaceWord(movie(), "tkhd", 40, 32768), /transform/);
  await invalid(
    movie({ tracks: [track({ entryExtra: box("pasp", words(0, 1)) })] }),
    /aspect ratio/,
  );
  await invalid(
    movie({ tracks: [track({ entryExtra: box("clap", Buffer.alloc(32)) })] }),
    /clean aperture/,
  );
  await invalid(
    movie({
      tracks: [track({ entryExtra: box("colr", Buffer.from("nclx")) })],
    }),
    /color/,
  );
});
test("rejects malformed ancillary headers even when video is valid", async () => {
  const bytes = movie({ tracks: [track({ audio: true, id: 2 }), track()] });
  await invalid(replaceWord(bytes, "mdhd", 0, 2 << 24), /timed header/);
  await invalid(replaceWord(bytes, "mdhd", 12, 0), /zero timescale/);
  await invalid(replaceWord(bytes, "stsz", 0, 1), /full-box/);
});
test("rejects truncated boxes, unsupported limits and aborted reads", async () => {
  const bytes = movie();
  await invalid(bytes.subarray(0, bytes.length - 1), /top-level size/);
  await invalid(replaceWord(bytes, "moov", -8, 7), /top-level size/);
  for (const maxSourceBytes of [7, Infinity, 500 * 1024 * 1024 + 1])
    await assert.rejects(
      parse(bytes, { maxSourceBytes }),
      Mp4VideoPreflightError,
    );
  await assert.rejects(
    parse(bytes, { maxSourceBytes: bytes.length - 1 }),
    /source bytes/,
  );
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(parse(bytes, { signal: controller.signal }), {
    name: "AbortError",
  });
});

test("rejects malformed unused audio edits before whole-movie demuxing", async () => {
  const bytes = movie({
    tracks: [track({ audio: true, id: 2, edits: [[4000, 0]] }), track()],
  });
  await invalid(replaceWord(bytes, "elst", 0, 2 << 24), /edit list version/);
  await invalid(replaceWord(bytes, "elst", 4, 0xffffffff), /edit list entry/);
  await invalid(replaceWord(bytes, "elst", 16, 131072), /playback rate/);
});
test("rejects movie translation and oversized file type metadata", async () => {
  await invalid(replaceWord(movie(), "mvhd", 60, 100 * 65536), /movie-level/);
  await invalid(concat(box("ftyp", Buffer.alloc(4100)), movie()), /file type/);
  assert.equal(
    (
      await parse(
        concat(
          box("ftyp", Buffer.from("isom0000isomavc1")),
          movie({ tracks: [track({ offsets: [32] })] }),
        ),
      )
    ).trackId,
    1,
  );
});
test("enforces aggregate expanded sample bounds across otherwise valid tracks", async () => {
  await invalid(
    movie({
      tracks: [
        track({ samples: 75000 }),
        track({ samples: 75000, audio: true, id: 2 }),
        track({ samples: 75000, audio: true, id: 3 }),
      ],
      payload: Buffer.alloc(75000),
    }),
    /total expanded samples/,
  );
});
test("honors cancellation that arrives during an asynchronous Blob read", async () => {
  const source = new Blob([Uint8Array.from(movie())]),
    controller = new AbortController();
  const slice = source.slice.bind(source);
  source.slice = (start, end, type) => {
    const chunk = slice(start, end, type),
      read = chunk.arrayBuffer.bind(chunk);
    chunk.arrayBuffer = async () => {
      const data = await read();
      controller.abort();
      return data;
    };
    return chunk;
  };
  await assert.rejects(
    preflightMp4Video(source, { signal: controller.signal }),
    { name: "AbortError" },
  );
});
