// Independent, deliberately narrow ISO-BMFF presentation metadata reader.
// This is not a demuxer: sample tables, compressed packets and mdat are skipped.
const DEFAULT_MAX_FILE_BYTES = 100 * 1024 * 1024;
const HARD_MAX_FILE_BYTES = 500 * 1024 * 1024;
const MAX_MOOV_BYTES = 8 * 1024 * 1024;
const MAX_BOXES = 4096;
const MAX_TRACKS = 64;
const MAX_DEPTH = 4;
const MAX_SECONDS = 24 * 60 * 60;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

export type Mp4PresentationOptions = {
  trackId: number;
  timeResolution?: number;
  signal?: AbortSignal;
  /** Speech defaults to 100 MiB; export may explicitly use its 500 MiB limit. */
  maxSourceBytes?: number;
};

export type Mp4AudioPresentation = {
  trackId: number;
  movieTimescale: number;
  mediaTimescale: number;
  movieDuration: number | null;
  mediaDuration: number | null;
  trackDuration: number | null;
  presentationStart: number;
  presentationEnd: number | null;
  mediaTimeOffset: number;
  hasEdit: boolean;
};

type Box = {
  type: string;
  start: number;
  payload: number;
  end: number;
  size: number;
};

export class Mp4PresentationError extends Error {
  constructor(message: string) {
    super(`Unsupported MP4 audio presentation: ${message}`);
    this.name = "Mp4PresentationError";
  }
}

function reject(message: string): never {
  throw new Mp4PresentationError(message);
}

function fourcc(view: DataView, offset: number) {
  return String.fromCharCode(
    ...new Uint8Array(view.buffer, view.byteOffset + offset, 4),
  );
}

function safeNumber(value: bigint, label: string) {
  if (value > MAX_SAFE || value < -MAX_SAFE)
    reject(`${label} exceeds safe integer precision.`);
  return Number(value);
}

function seconds(ticks: number, timescale: number, label: string) {
  const value = ticks / timescale;
  if (!Number.isFinite(value) || value < 0 || value > MAX_SECONDS)
    reject(`${label} must fit within 24 hours.`);
  return value;
}

/**
 * Read only bounded presentation metadata for a known ISO-BMFF source.
 * `trackId` is the ID of the already selected public audio track;
 * `timeResolution`, when supplied, must match its public timestamp timescale.
 *
 * Raw media time maps to source time by adding `mediaTimeOffset` (seconds).
 * Mediabunny already applies that offset: callers using its packets should
 * only clip to [presentationStart, presentationEnd), then pad the video tail.
 * Unknown/zero metadata durations are returned as null. With no edit list,
 * presentation starts at zero and ends at tkhd duration, or mdhd if unknown.
 */
export async function readMp4AudioPresentation(
  source: Blob,
  options: Mp4PresentationOptions,
): Promise<Mp4AudioPresentation> {
  const {
    trackId,
    timeResolution,
    signal,
    maxSourceBytes = DEFAULT_MAX_FILE_BYTES,
  } = options ?? {};
  if (
    !Number.isSafeInteger(maxSourceBytes) ||
    maxSourceBytes < 8 ||
    maxSourceBytes > HARD_MAX_FILE_BYTES
  )
    reject(
      "The source byte limit must be an integer between 8 bytes and 500 MiB.",
    );
  if (
    !(source instanceof Blob) ||
    source.size < 8 ||
    source.size > maxSourceBytes
  )
    reject(
      `The source must contain 8 bytes to ${maxSourceBytes / (1024 * 1024)} MiB.`,
    );
  if (!Number.isInteger(trackId) || trackId < 1 || trackId > 0xffffffff)
    reject("A positive 32-bit selected track ID is required.");
  if (
    timeResolution !== undefined &&
    (!Number.isInteger(timeResolution) ||
      timeResolution < 1 ||
      timeResolution > 0xffffffff)
  )
    reject("The public track timescale is invalid.");
  signal?.throwIfAborted();
  let boxCount = 0;

  async function read(start: number, end: number) {
    signal?.throwIfAborted();
    const buffer = await source.slice(start, end).arrayBuffer();
    signal?.throwIfAborted();
    if (buffer.byteLength !== end - start)
      reject("The source returned truncated bytes.");
    return new DataView(buffer);
  }

  function header(
    view: DataView,
    offset: number,
    absoluteOffset: number,
    parentEnd: number,
  ): Box {
    signal?.throwIfAborted();
    if (++boxCount > MAX_BOXES) reject("Too many metadata boxes.");
    if (view.byteLength - offset < 8) reject("Truncated box header.");
    const shortSize = view.getUint32(offset);
    const type = fourcc(view, offset + 4);
    let headerSize = 8;
    let size = shortSize;
    if (shortSize === 1) {
      if (view.byteLength - offset < 16)
        reject("Truncated extended box header.");
      headerSize = 16;
      size = safeNumber(view.getBigUint64(offset + 8), "Box size");
    } else if (shortSize === 0) size = parentEnd - absoluteOffset;
    const end = absoluteOffset + size;
    if (size < headerSize || !Number.isSafeInteger(end) || end > parentEnd)
      reject("Box size falls outside its parent.");
    return {
      type,
      start: absoluteOffset,
      payload: absoluteOffset + headerSize,
      end,
      size,
    };
  }

  let moov: Box | null = null;
  for (let offset = 0; offset < source.size;) {
    const bytes = await read(offset, Math.min(source.size, offset + 16));
    const box = header(bytes, 0, offset, source.size);
    if (box.type === "moov") {
      if (moov) reject("Multiple movie metadata boxes are not supported.");
      if (box.size > MAX_MOOV_BYTES) reject("Movie metadata exceeds 8 MiB.");
      moov = box;
    }
    offset = box.end;
  }
  if (!moov) reject("Movie metadata is missing.");
  const view = await read(moov.start, moov.end);

  function children(start: number, end: number, depth: number): Box[] {
    if (depth > MAX_DEPTH) reject("Metadata nesting is too deep.");
    const result: Box[] = [];
    for (let offset = start; offset < end;) {
      const box = header(view, offset, offset, end);
      result.push(box);
      offset = box.end;
    }
    return result;
  }

  function unique(boxes: Box[], type: string, required?: true): Box;
  function unique(boxes: Box[], type: string, required: false): Box | null;
  function unique(boxes: Box[], type: string, required = true): Box | null {
    const found = boxes.filter((box) => box.type === type);
    if (found.length > 1 || (required && found.length !== 1))
      reject(
        `Expected ${required ? "exactly one" : "at most one"} ${type} box.`,
      );
    return found[0] ?? null;
  }

  function fullBox(box: Box, sizes: readonly number[]) {
    if (box.end - box.payload < 4)
      reject(`Truncated ${box.type} full-box header.`);
    const version = view.getUint8(box.payload);
    const required = sizes[version];
    if (required === undefined || box.end - box.payload < required)
      reject(`Unsupported or truncated ${box.type} version.`);
    return version;
  }

  function duration(
    offset: number,
    version: number,
    scale: number,
    label: string,
  ) {
    const raw =
      version === 1
        ? view.getBigUint64(offset)
        : BigInt(view.getUint32(offset));
    const unknown = version === 1 ? 0xffffffffffffffffn : 0xffffffffn;
    if (raw === 0n || raw === unknown) return null;
    return seconds(safeNumber(raw, label), scale, label);
  }

  function timedHeader(box: Box) {
    const isMovie = box.type === "mvhd";
    const version = fullBox(box, isMovie ? [100, 112] : [24, 36]);
    const timeOffset = box.payload + (version === 1 ? 20 : 12);
    const timescale = view.getUint32(timeOffset);
    if (!timescale) reject(`${box.type} has a zero timescale.`);
    return {
      timescale,
      duration: duration(
        timeOffset + 4,
        version,
        timescale,
        `${box.type} duration`,
      ),
    };
  }

  // Offsets below are relative to the bounded moov buffer, including its header.
  const movieChildren = children(moov.payload - moov.start, moov.size, 1);
  const movie = timedHeader(unique(movieChildren, "mvhd"));
  const tracks = movieChildren.filter((box) => box.type === "trak");
  if (!tracks.length || tracks.length > MAX_TRACKS)
    reject("The movie must contain 1–64 tracks.");
  const ids = new Set<number>();
  let selected: Mp4AudioPresentation | null = null;
  for (const track of tracks) {
    const trackChildren = children(track.payload, track.end, 2);
    const tkhd = unique(trackChildren, "tkhd");
    const version = fullBox(tkhd, [84, 96]);
    const id = view.getUint32(tkhd.payload + (version === 1 ? 20 : 12));
    if (!id || ids.has(id)) reject("Track IDs must be positive and unique.");
    ids.add(id);
    if (id !== trackId) continue;
    const trackDuration = duration(
      tkhd.payload + (version === 1 ? 28 : 20),
      version,
      movie.timescale,
      "Track presentation duration",
    );
    const mdia = unique(trackChildren, "mdia");
    const mediaChildren = children(mdia.payload, mdia.end, 3);
    const hdlr = unique(mediaChildren, "hdlr");
    fullBox(hdlr, [24]);
    if (fourcc(view, hdlr.payload + 8) !== "soun")
      reject("The selected track is not audio.");
    const media = timedHeader(unique(mediaChildren, "mdhd"));
    if (timeResolution !== undefined && timeResolution !== media.timescale)
      reject(
        "The selected track timescale does not match the public audio track.",
      );
    const edts = unique(trackChildren, "edts", false);
    const elst = edts
      ? unique(children(edts.payload, edts.end, 3), "elst", false)
      : null;
    let presentationStart = 0;
    let presentationEnd = trackDuration ?? media.duration;
    let mediaTimeOffset = 0;
    if (elst) {
      const editVersion = fullBox(elst, [8, 8]);
      const count = view.getUint32(elst.payload + 4);
      const stride = editVersion === 1 ? 20 : 12;
      if (
        count < 1 ||
        count > 2 ||
        elst.end - elst.payload !== 8 + count * stride
      )
        reject(
          "Only one media edit with an optional leading empty edit is supported.",
        );
      let playable = false;
      for (let index = 0; index < count; index++) {
        const offset = elst.payload + 8 + index * stride;
        const segmentTicks =
          editVersion === 1
            ? safeNumber(view.getBigUint64(offset), "Edit duration")
            : view.getUint32(offset);
        const mediaTime =
          editVersion === 1
            ? safeNumber(view.getBigInt64(offset + 8), "Edit media time")
            : view.getInt32(offset + 4);
        const rate = view.getInt32(offset + (editVersion === 1 ? 16 : 8));
        const segment = seconds(segmentTicks, movie.timescale, "Edit duration");
        if (!segmentTicks || rate !== 0x10000)
          reject("Edits require positive duration and playback rate 1.");
        if (mediaTime === -1) {
          if (index !== 0 || count !== 2)
            reject("Only one leading empty edit is supported.");
          presentationStart = segment;
          continue;
        }
        if (mediaTime < 0 || playable || index !== count - 1)
          reject("Repeated, reordered, or trailing edits are not supported.");
        playable = true;
        const mediaStart = seconds(
          mediaTime,
          media.timescale,
          "Edit media time",
        );
        const tolerance = 1 / movie.timescale + 1 / media.timescale;
        if (
          media.duration !== null &&
          mediaStart + segment > media.duration + tolerance
        )
          reject("The edit extends beyond its stored media duration.");
        presentationEnd = presentationStart + segment;
        if (presentationEnd > MAX_SECONDS)
          reject("The edit presentation exceeds 24 hours.");
        mediaTimeOffset = presentationStart - mediaStart;
      }
      if (!playable || presentationEnd === null)
        reject("An audio media edit is required.");
      const tolerance = 1 / movie.timescale;
      if (
        trackDuration !== null &&
        Math.abs(presentationEnd - trackDuration) > tolerance + 1e-9
      )
        reject(
          "The audio edit endpoint disagrees with track presentation duration.",
        );
    }
    selected = {
      trackId: id,
      movieTimescale: movie.timescale,
      mediaTimescale: media.timescale,
      movieDuration: movie.duration,
      mediaDuration: media.duration,
      trackDuration,
      presentationStart,
      presentationEnd,
      mediaTimeOffset,
      hasEdit: elst !== null,
    };
  }
  if (!selected) reject("The selected audio track ID is absent.");
  signal?.throwIfAborted();
  return selected;
}
