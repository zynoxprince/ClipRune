import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

type Box = { type: string; data: Buffer; children?: Box[] };
const CONTAINERS = new Set(["moov", "trak", "mdia", "edts"]);

// Only the small, nonfragmented, version-0 MP4s generated below are supported.
function boxes(data: Buffer, depth = 0, budget = { count: 0 }): Box[] {
  if (depth > 4) throw new Error("Unexpected fixture MP4 box nesting.");
  const result: Box[] = [];
  for (let offset = 0; offset < data.length;) {
    if (++budget.count > 256 || data.length - offset < 8)
      throw new Error("Invalid fixture MP4 box table.");
    const size = data.readUInt32BE(offset);
    if (size < 8 || size > data.length - offset)
      throw new Error("Expected bounded 32-bit fixture MP4 boxes.");
    const type = data.toString("ascii", offset + 4, offset + 8);
    const payload = data.subarray(offset + 8, offset + size);
    result.push({
      type,
      data: payload,
      children: CONTAINERS.has(type)
        ? boxes(payload, depth + 1, budget)
        : undefined,
    });
    offset += size;
  }
  return result;
}

function one(items: Box[], type: string): Box {
  const matches = items.filter((box) => box.type === type);
  if (matches.length !== 1)
    throw new Error(`Expected one ${type} box in fixture MP4.`);
  return matches[0];
}

function child(box: Box, type: string): Box {
  return one(box.children ?? [], type);
}

function pack(box: Box): Buffer {
  const data = box.children ? Buffer.concat(box.children.map(pack)) : box.data;
  const header = Buffer.alloc(8);
  header.writeUInt32BE(data.length + 8);
  header.write(box.type, 4, 4, "ascii");
  return Buffer.concat([header, data]);
}

function presentationEdit(file: string, leadingSilence: boolean): Buffer {
  if (statSync(file).size > 8 * 1024 * 1024)
    throw new Error("Fixture MP4 exceeds the 8 MB edit-patching limit.");
  const top = boxes(readFileSync(file));
  const movie = one(top, "moov");
  const media = one(top, "mdat");
  // Growing moov must never move media bytes referenced by chunk offsets.
  if (top.indexOf(media) >= top.indexOf(movie))
    throw new Error("Fixture edit patching requires mdat before moov.");
  const header = child(movie, "mvhd").data;
  if (header.length < 20 || header[0] !== 0)
    throw new Error("Expected a version-0 fixture movie header.");
  const timescale = header.readUInt32BE(12);
  if (!timescale || timescale > 0x7fffffff)
    throw new Error("Invalid fixture movie timescale.");
  const audioTracks = (movie.children ?? []).filter((box) => {
    if (box.type !== "trak") return false;
    const handler = child(child(box, "mdia"), "hdlr").data;
    return handler.length >= 12 && handler.toString("ascii", 8, 12) === "soun";
  });
  if (audioTracks.length !== 1)
    throw new Error("Expected one fixture audio track.");
  const audio = audioTracks[0];
  const trackHeader = child(audio, "tkhd");
  const editList = child(child(audio, "edts"), "elst");
  if (
    trackHeader.data.length < 24 ||
    trackHeader.data[0] !== 0 ||
    editList.data.length !== 20 ||
    editList.data[0] !== 0 ||
    editList.data.readUInt32BE(4) !== 1 ||
    editList.data.readUInt32BE(16) !== 0x10000
  )
    throw new Error("Expected one version-0, rate-one fixture audio edit.");
  const mediaStart = editList.data.readInt32BE(12);
  if (mediaStart < 0)
    throw new Error(
      "Expected the fixture AAC priming edit to reference media.",
    );
  const starts = leadingSilence ? [-1, mediaStart] : [mediaStart];
  editList.data = Buffer.alloc(8 + 12 * starts.length);
  editList.data.writeUInt32BE(starts.length, 4);
  starts.forEach((start, index) => {
    const offset = 8 + index * 12;
    editList.data.writeUInt32BE(timescale, offset); // Each edit lasts one second.
    editList.data.writeInt32BE(start, offset + 4);
    editList.data.writeUInt32BE(0x10000, offset + 8);
  });
  trackHeader.data = Buffer.from(trackHeader.data);
  trackHeader.data.writeUInt32BE(starts.length * timescale, 20);
  return Buffer.concat(top.map(pack));
}

function ffmpeg(target: string, args: string[]): void {
  const temporary = `${target}.${process.pid}.tmp.mp4`;
  try {
    execFileSync(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-y",
        ...args,
        "-threads",
        "1",
        temporary,
      ],
      { timeout: 30_000, maxBuffer: 2 * 1024 * 1024 },
    );
    renameSync(temporary, target);
  } catch (error) {
    throw new Error(
      `Could not generate ${path.basename(target)}. Browser timing tests require FFmpeg with libx264 and AAC support.`,
      { cause: error },
    );
  } finally {
    rmSync(temporary, { force: true });
  }
}

const VIDEO_ENCODING = [
  "-map",
  "0:v:0",
  "-map",
  "1:a:0",
  "-c:v",
  "libx264",
  "-preset",
  "ultrafast",
  "-crf",
  "36",
  "-pix_fmt",
  "yuv420p",
  "-c:a",
  "aac",
];

/** Generate ignored, synthetic regression inputs; existing fixtures are reused. */
export function ensureAudioTimingFixtures(directory: string): void {
  mkdirSync(directory, { recursive: true });
  const gap = path.join(directory, "aac-gap.mp4");
  if (!existsSync(gap))
    ffmpeg(gap, [
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=320x180:rate=30:duration=5",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:sample_rate=48000:duration=5",
      ...VIDEO_ENCODING,
      "-b:a",
      "64k",
      // Drop encoded packets without closing their timestamp hole.
      "-bsf:a",
      "noise=drop='between(pts*tb,2,3)'",
    ]);
  // The same packets in containers that other tools and phones write.
  for (const [file, format] of [
    ["aac-gap.mov", "mov"],
    ["aac-gap.mkv", "matroska"],
  ])
    if (!existsSync(path.join(directory, file)))
      ffmpeg(path.join(directory, file), [
        "-copyts",
        "-i",
        gap,
        "-c",
        "copy",
        "-f",
        format,
      ]);

  // Four recordings joined without encoding them again. Every part starts with
  // a fifth of a second of sound.
  const joined = path.join(directory, "aac-joined.mp4");
  if (!existsSync(joined)) {
    const part = path.join(directory, `.aac-part-${process.pid}.mp4`);
    const list = path.join(directory, `.aac-parts-${process.pid}.txt`);
    try {
      ffmpeg(part, [
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=320x180:rate=30:duration=1.5",
        "-f",
        "lavfi",
        "-i",
        "aevalsrc=0.3*sin(2*PI*440*t)*lt(t\\,0.2):sample_rate=48000:duration=1.5",
        ...VIDEO_ENCODING,
        "-b:a",
        "64k",
      ]);
      writeFileSync(list, `file ${path.basename(part)}\n`.repeat(4));
      ffmpeg(joined, ["-f", "concat", "-safe", "0", "-i", list, "-c", "copy"]);
    } finally {
      rmSync(part, { force: true });
      rmSync(list, { force: true });
    }
  }

  for (const rate of [48000, 24000]) {
    const prefix = rate === 48000 ? "aac" : "aac-24k";
    const presentations = [
      { file: `${prefix}-short-presentation.mp4`, leadingSilence: false },
      { file: `${prefix}-offset-presentation.mp4`, leadingSilence: true },
    ].filter(({ file }) => !existsSync(path.join(directory, file)));
    if (!presentations.length) continue;
    const base = path.join(
      directory,
      `.aac-presentation-base-${rate}-${process.pid}.mp4`,
    );
    try {
      // Do not use +faststart: the edit patch grows moov after all media bytes.
      ffmpeg(base, [
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=320x180:rate=30:duration=5",
        "-f",
        "lavfi",
        "-i",
        `sine=frequency=440:sample_rate=${rate}:duration=4`,
        ...VIDEO_ENCODING,
        "-b:a",
        "64k",
      ]);
      for (const { file, leadingSilence } of presentations)
        writeFileSync(
          path.join(directory, file),
          presentationEdit(base, leadingSilence),
        );
    } finally {
      rmSync(base, { force: true });
    }
  }

  const stereo = path.join(directory, "aac-stereo-offset.mp4");
  if (!existsSync(stereo))
    ffmpeg(stereo, [
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=320x180:rate=30:duration=4",
      "-itsoffset",
      "0.5",
      "-f",
      "lavfi",
      "-i",
      "aevalsrc=0.1*sin(2*PI*440*t)|0.1*sin(2*PI*880*t):s=44100:d=3",
      ...VIDEO_ENCODING,
      "-b:a",
      "192k",
    ]);
}
