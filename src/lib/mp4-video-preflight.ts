/** Conservative MP4 validation before any demuxer expands its sample tables.
 * Only a single ordinary AVC video plus ordinary MP4 audio tracks is admitted.
 * This bounds metadata work; it does not validate the compressed bitstream or
 * assert that a decoder can decode it. No browser codec APIs are required.
 */
export type Mp4VideoPreflightOptions = {
  signal?: AbortSignal;
  maxSourceBytes?: number;
};
export type Mp4VideoPresentation = {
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
  /** Raw media seconds, before mediaTimeOffset. Mediabunny already applies the offset. */
  compositionStart: number;
  compositionEnd: number;
};
export type Mp4VideoPreflight = {
  trackId: number;
  presentation: Mp4VideoPresentation;
  timingTolerance: number;
  rotation: 0 | 90 | 180 | 270;
  metadataBytes: number;
  videoSampleCount: number;
  totalSampleCount: number;
};
export class Mp4VideoPreflightError extends Error {
  constructor(message: string) {
    super(
      `Unsupported MP4 video layout: ${message}. Use a standard H.264 MP4 or adjust framing manually.`,
    );
    this.name = "Mp4VideoPreflightError";
  }
}
type Box = { type: string; start: number; payload: number; end: number };
type Run = { count: number; value: number };
type TimedHeader = { timescale: number; duration: number | null };
type TrackRecord = {
  id: number;
  handler: string;
  codec: string;
  samples: number;
  rotation: 0 | 90 | 180 | 270;
  presentation?: Mp4VideoPresentation;
};
const MAX_FILE = 500 * 1024 * 1024,
  MAX_MOOV = 8 * 1024 * 1024,
  MAX_SAMPLES = 100_000;
function bad(message: string): never {
  throw new Mp4VideoPreflightError(message);
}
const typeAt = (view: DataView, at: number) =>
  String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + at, 4));
export async function preflightMp4Video(
  blob: Blob,
  { signal, maxSourceBytes = 100 * 1024 * 1024 }: Mp4VideoPreflightOptions = {},
): Promise<Mp4VideoPreflight> {
  if (
    !Number.isSafeInteger(maxSourceBytes) ||
    maxSourceBytes < 8 ||
    maxSourceBytes > MAX_FILE
  )
    bad("source byte limit must be between 8 bytes and 500 MiB");
  signal?.throwIfAborted();
  if (!(blob instanceof Blob) || blob.size < 8 || blob.size > maxSourceBytes)
    bad("source bytes");
  let top = 0,
    position = 0,
    moov: { offset: number; size: number; head: number } | undefined;
  const mediaRanges: { start: number; end: number }[] = [];
  let fileTypeSeen = false;
  while (position < blob.size) {
    signal?.throwIfAborted();
    if (++top > 128) bad("top-level box count");
    const view = new DataView(
      await blob
        .slice(position, Math.min(position + 16, blob.size))
        .arrayBuffer(),
    );
    signal?.throwIfAborted();
    if (view.byteLength < 8) bad("truncated top-level box");
    const short = view.getUint32(0),
      type = typeAt(view, 4);
    let size = short,
      head = 8;
    if (short === 1) {
      if (view.byteLength < 16) bad("truncated large box");
      size = Number(view.getBigUint64(8));
      head = 16;
    }
    if (short === 0) size = blob.size - position;
    if (
      !Number.isSafeInteger(size) ||
      size < head ||
      position + size > blob.size
    )
      bad("top-level size");
    if (["moof", "mfra", "styp", "sidx"].includes(type))
      bad("fragmented/indexed input");
    if (!["ftyp", "moov", "mdat", "free", "skip", "wide"].includes(type))
      bad(`top-level ${type} box`);
    if (type === "ftyp") {
      if (
        fileTypeSeen ||
        size - head < 8 ||
        size - head > 4096 ||
        (size - head) % 4 !== 0
      )
        bad("file type metadata size/count");
      fileTypeSeen = true;
    }
    if (type === "moov") {
      if (moov || size > MAX_MOOV) bad("movie metadata size/count");
      moov = { offset: position, size, head };
    }
    if (type === "mdat")
      mediaRanges.push({ start: position + head, end: position + size });
    position += size;
  }
  if (!moov) bad("missing movie metadata");
  const view = new DataView(
    await blob.slice(moov.offset, moov.offset + moov.size).arrayBuffer(),
  );
  if (view.byteLength !== moov.size) bad("truncated movie metadata");
  signal?.throwIfAborted();

  function safeNumber(value: bigint) {
    if (
      value > BigInt(Number.MAX_SAFE_INTEGER) ||
      value < BigInt(-Number.MAX_SAFE_INTEGER)
    )
      bad("integer precision");
    return Number(value);
  }
  function seconds(ticks: number, scale: number) {
    const value = ticks / scale;
    if (!Number.isFinite(value) || value < 0 || value > 86400)
      bad("duration must fit within 24 hours");
    return value;
  }
  function durationAt(at: number, version: number, scale: number) {
    const n =
      version === 1 ? view.getBigUint64(at) : BigInt(view.getUint32(at));
    return n === 0n || n === (version === 1 ? 0xffffffffffffffffn : 0xffffffffn)
      ? null
      : seconds(safeNumber(n), scale);
  }
  function timedHeader(box: Box): TimedHeader {
    if (box.end - box.payload < 4) bad("timed header");
    const version = view.getUint8(box.payload);
    if (
      (version !== 0 && version !== 1) ||
      box.end - box.payload <
        (box.type === "mvhd"
          ? version === 1
            ? 112
            : 100
          : version === 1
            ? 36
            : 24)
    )
      bad("timed header version/size");
    if ((view.getUint32(box.payload) & 0xffffff) !== 0)
      bad("timed header flags");
    const at = box.payload + (version === 1 ? 20 : 12),
      timescale = view.getUint32(at);
    if (!timescale) bad("zero timescale");
    return { timescale, duration: durationAt(at + 4, version, timescale) };
  }
  function rotationAt(at: number): 0 | 90 | 180 | 270 {
    const a = view.getInt32(at),
      b = view.getInt32(at + 4),
      u = view.getInt32(at + 8),
      c = view.getInt32(at + 12),
      d = view.getInt32(at + 16),
      v = view.getInt32(at + 20),
      w = view.getInt32(at + 32);
    // Translation is allowed; perspective, skew, scale and mirroring are not.
    if (u || v || w !== 0x40000000) bad("unsupported video transform");
    if (a === 65536 && b === 0 && c === 0 && d === 65536) return 0;
    if (a === 0 && b === 65536 && c === -65536 && d === 0) return 90;
    if (a === -65536 && b === 0 && c === 0 && d === -65536) return 180;
    if (a === 0 && b === -65536 && c === 65536 && d === 0) return 270;
    return bad("unsupported video transform");
  }
  function readPresentation({
    id,
    media,
    trackDuration,
    edit,
    compositionStartTicks,
    compositionEndTicks,
  }: {
    id: number;
    media: TimedHeader;
    trackDuration: number | null;
    edit?: Box;
    compositionStartTicks: number;
    compositionEndTicks: number;
  }): Mp4VideoPresentation {
    const compositionStart = compositionStartTicks / media.timescale,
      compositionEnd = seconds(compositionEndTicks, media.timescale);
    if (
      !Number.isFinite(compositionStart) ||
      Math.abs(compositionStart) > 86400
    )
      bad("composition start exceeds 24 hours");
    let presentationStart = 0,
      presentationEnd = trackDuration ?? media.duration,
      mediaTimeOffset = 0;
    const elst = edit ? once(children(edit), "elst") : undefined;
    if (elst) {
      if (elst.end - elst.payload < 8) bad("edit list header");
      const version = view.getUint8(elst.payload);
      if (version !== 0 && version !== 1) bad("edit list version");
      full(elst, version, 0, 8);
      const count = view.getUint32(elst.payload + 4),
        stride = version === 1 ? 20 : 12;
      if (
        count < 1 ||
        count > 2 ||
        elst.end - elst.payload !== 8 + count * stride
      )
        bad(
          "only one playable edit with an optional leading empty edit is supported",
        );
      let playable = false;
      for (let i = 0; i < count; i++) {
        const at = elst.payload + 8 + i * stride,
          segmentTicks =
            version === 1
              ? safeNumber(view.getBigUint64(at))
              : view.getUint32(at),
          mediaTime =
            version === 1
              ? safeNumber(view.getBigInt64(at + 8))
              : view.getInt32(at + 4);
        const rate = view.getInt32(at + (version === 1 ? 16 : 8)),
          segment = seconds(segmentTicks, movie.timescale);
        if (!segmentTicks || rate !== 0x10000)
          bad("edits require positive duration and playback rate 1");
        if (mediaTime === -1) {
          if (i !== 0 || count !== 2)
            bad("only one leading empty edit is supported");
          if (
            !Number.isInteger(
              (segmentTicks * media.timescale) / movie.timescale,
            )
          )
            bad("leading edit must map to whole media ticks");
          presentationStart = segment;
          continue;
        }
        if (mediaTime < 0 || playable || i !== count - 1)
          bad("repeated, reordered or trailing edits");
        playable = true;
        const mediaStart = seconds(mediaTime, media.timescale),
          tolerance = 1 / movie.timescale + 1 / media.timescale;
        // B-frame composition can extend beyond mdhd decode duration. Compare the
        // edit to the validated stts/ctts composition endpoint, never mdhd alone.
        if (mediaStart + segment > compositionEnd + tolerance)
          bad("edit extends beyond the composition endpoint");
        presentationEnd = presentationStart + segment;
        if (presentationEnd > 86400) bad("presentation exceeds 24 hours");
        mediaTimeOffset = presentationStart - mediaStart;
      }
      if (!playable || presentationEnd === null)
        bad("a playable video edit is required");
      if (
        trackDuration !== null &&
        Math.abs(presentationEnd - trackDuration) > 1 / movie.timescale + 1e-9
      )
        bad("edit endpoint disagrees with track duration");
    }
    return {
      trackId: id,
      movieTimescale: movie.timescale,
      mediaTimescale: media.timescale,
      movieDuration: movie.duration,
      mediaDuration: media.duration,
      trackDuration,
      presentationStart,
      presentationEnd,
      mediaTimeOffset,
      hasEdit: Boolean(elst),
      compositionStart,
      compositionEnd,
    };
  }

  let boxCount = 0;
  function boxes(start: number, end: number): Box[] {
    signal?.throwIfAborted();
    const result = [];
    while (start < end) {
      if (++boxCount > 4096 || end - start < 8)
        bad("metadata box count/header");
      let size = view.getUint32(start),
        head = 8;
      const type = typeAt(view, start + 4);
      if (size === 1) {
        if (end - start < 16) bad("large metadata header");
        size = Number(view.getBigUint64(start + 8));
        head = 16;
      }
      if (size === 0) size = end - start;
      if (!Number.isSafeInteger(size) || size < head || start + size > end)
        bad("metadata box extent");
      result.push({ type, start, payload: start + head, end: start + size });
      start += size;
    }
    return result;
  }
  function once(list: Box[], type: string, required?: true): Box;
  function once(list: Box[], type: string, required: false): Box | undefined;
  function once(list: Box[], type: string, required = true): Box | undefined {
    const matches = list.filter((x) => x.type === type);
    if (matches.length > 1 || (required && !matches.length))
      bad(`box ${type} count`);
    return matches[0];
  }
  const children = (box: Box) => boxes(box.payload, box.end);
  // The demuxer recursively traverses several container names regardless of their
  // location. Every reachable container therefore needs a structural allowlist;
  // bounding only the normal stbl children leaves nested table injection possible.
  const allow = (list: Box[], names: string[], label: string) => {
    for (const box of list)
      if (!names.includes(box.type)) bad(`${label} child ${box.type}`);
  };
  const full = (box: Box, version = 0, flags = 0, min = 4) => {
    if (
      box.end - box.payload < min ||
      view.getUint8(box.payload) !== version ||
      (view.getUint32(box.payload) & 0xffffff) !== flags
    )
      bad(`${box.type} full-box header`);
  };
  function metadata(box: Box) {
    full(box);
    const list = boxes(box.payload + 4, box.end);
    allow(list, ["hdlr", "ilst", "free", "skip"], "meta");
    const handler = once(list, "hdlr");
    full(handler, 0, 0, 24);
    const items = once(list, "ilst", false);
    if (items)
      for (const item of children(items)) {
        const values = children(item);
        allow(values, ["data"], "metadata item");
        const value = once(values, "data");
        if (value.end - value.payload < 8) bad("metadata data header");
      }
  }
  function userData(box: Box) {
    const list = children(box);
    allow(
      list,
      [
        "meta",
        "name",
        "\u00a9nam",
        "\u00a9des",
        "\u00a9ART",
        "\u00a9alb",
        "albr",
        "\u00a9gen",
        "\u00a9day",
        "\u00a9cmt",
        "\u00a9lyr",
        "\u00a9too",
        "free",
        "skip",
      ],
      "udta",
    );
    const meta = once(list, "meta", false);
    if (meta) metadata(meta);
  }
  function dataReferences(box: Box) {
    const list = children(box);
    allow(list, ["dref"], "dinf");
    const dref = once(list, "dref");
    full(dref, 0, 0, 8);
    if (view.getUint32(dref.payload + 4) !== 1) bad("data-reference count");
    const entries = boxes(dref.payload + 8, dref.end);
    allow(entries, ["url "], "dref");
    const url = once(entries, "url ");
    full(url, 0, 1);
    if (url.end - url.payload !== 4) bad("external data reference");
  }
  function sampleDescription(box: Box, handler: string) {
    full(box, 0, 0, 8);
    if (view.getUint32(box.payload + 4) !== 1) bad("sample-description count");
    const descriptions = boxes(box.payload + 8, box.end);
    if (descriptions.length !== 1) bad("sample descriptions");
    const entry = descriptions[0],
      codec = entry.type;
    if (handler === "vide" && codec !== "avc1")
      bad("only ordinary avc1 video is supported");
    if (handler === "soun" && codec !== "mp4a")
      bad("only ordinary mp4a audio is supported");
    const headerSize = handler === "vide" ? 78 : 28;
    if (entry.end - entry.payload < headerSize) bad("sample-entry header");
    if (view.getUint16(entry.payload + 6) !== 1)
      bad("sample-entry data reference");
    // Only ISO AudioSampleEntry v0 is supported: QuickTime versions have different
    // child offsets and would need an independent validator before admission.
    if (handler === "soun" && view.getUint16(entry.payload + 8) !== 0)
      bad("audio sample-entry version");
    const list = boxes(entry.payload + headerSize, entry.end);
    allow(
      list,
      handler === "vide"
        ? ["avcC", "pasp", "btrt", "colr", "clap"]
        : ["esds", "btrt"],
      "sample entry",
    );
    const config = once(list, handler === "vide" ? "avcC" : "esds");
    if (config.end - config.payload < (handler === "vide" ? 7 : 4))
      bad("codec configuration header");
    if (handler === "soun") full(config);
    if (
      handler === "vide" &&
      (!view.getUint16(entry.payload + 24) ||
        !view.getUint16(entry.payload + 26))
    )
      bad("zero coded video dimensions");
    const pasp = once(list, "pasp", false);
    if (
      pasp &&
      (pasp.end - pasp.payload !== 8 ||
        !view.getUint32(pasp.payload) ||
        !view.getUint32(pasp.payload + 4))
    )
      bad("pixel aspect ratio");
    const btrt = once(list, "btrt", false);
    if (btrt && btrt.end - btrt.payload !== 12) bad("bitrate header");
    const colr = once(list, "colr", false);
    if (colr) {
      if (colr.end - colr.payload < 4) bad("color header");
      const kind = typeAt(view, colr.payload);
      if (!(
        (kind === "nclx" && colr.end - colr.payload === 11) ||
        (kind === "nclc" && colr.end - colr.payload === 10)
      ))
        bad("unsupported color metadata");
    }
    // Clean aperture changes require independent pixel/presentation validation.
    if (once(list, "clap", false)) bad("clean aperture is unsupported");
    return codec;
  }
  const roots = boxes(moov.head, moov.size);
  if (roots.some((x) => x.type === "mvex")) bad("fragmented movie");
  allow(roots, ["mvhd", "trak", "udta", "meta", "free", "skip"], "moov");
  const movieBox = once(roots, "mvhd");
  const movie = timedHeader(movieBox);
  const movieVersion = view.getUint8(movieBox.payload);
  const movieMatrix = movieBox.payload + (movieVersion === 1 ? 48 : 36);
  if (
    rotationAt(movieMatrix) !== 0 ||
    view.getInt32(movieMatrix + 24) !== 0 ||
    view.getInt32(movieMatrix + 28) !== 0
  )
    bad("movie-level rotation is unsupported");
  const movieData = once(roots, "udta", false);
  if (movieData) userData(movieData);
  const movieMeta = once(roots, "meta", false);
  if (movieMeta) metadata(movieMeta);
  const tracks = roots.filter((x) => x.type === "trak");
  if (!tracks.length || tracks.length > 8) bad("track count");
  const records: TrackRecord[] = [];
  let totalSamples = 0;
  const ids = new Set<number>();
  for (const track of tracks) {
    const t = children(track);
    allow(t, ["tkhd", "edts", "mdia", "udta", "free", "skip"], "trak");
    const trackData = once(t, "udta", false);
    if (trackData) userData(trackData);
    const edit = once(t, "edts", false);
    if (edit) {
      const edits = children(edit);
      allow(edits, ["elst"], "edts");
      const elst = once(edits, "elst");
      if (elst.end - elst.payload < 8) bad("edit list header");
      const editVersion = view.getUint8(elst.payload);
      if (editVersion !== 0 && editVersion !== 1) bad("edit list version");
      full(elst, editVersion, 0, 8);
      const editCount = view.getUint32(elst.payload + 4),
        stride = editVersion === 1 ? 20 : 12;
      if (
        editCount < 1 ||
        editCount > 2 ||
        elst.end - elst.payload !== 8 + editCount * stride
      )
        bad("edit list entry count/size");
      // All tracks are parsed by the demuxer, including unused audio tracks.
      for (let i = 0; i < editCount; i++) {
        const at = elst.payload + 8 + i * stride;
        const segment =
          editVersion === 1
            ? safeNumber(view.getBigUint64(at))
            : view.getUint32(at);
        const time =
          editVersion === 1
            ? safeNumber(view.getBigInt64(at + 8))
            : view.getInt32(at + 4);
        if (
          !segment ||
          time < -1 ||
          view.getInt32(at + (editVersion === 1 ? 16 : 8)) !== 65536
        )
          bad("edits require positive duration and playback rate 1");
        seconds(segment, movie.timescale);
      }
    }
    const tkhd = once(t, "tkhd"),
      mdia = children(once(t, "mdia"));
    allow(mdia, ["mdhd", "hdlr", "minf", "free", "skip"], "mdia");
    const mdhd = once(mdia, "mdhd");
    const hdlr = once(mdia, "hdlr");
    full(hdlr, 0, 0, 24);
    if (tkhd.end - tkhd.payload < 4) bad("track-header size");
    const version = view.getUint8(tkhd.payload);
    if (version !== 0 && version !== 1) bad("track-header version");
    const idOffset = tkhd.payload + (version === 1 ? 20 : 12);
    if (idOffset + 4 > tkhd.end || hdlr.payload + 12 > hdlr.end)
      bad("track header size");
    const id = view.getUint32(idOffset),
      handler = typeAt(view, hdlr.payload + 8);
    if (!id || ids.has(id)) bad("track IDs must be positive and unique");
    ids.add(id);
    if (tkhd.end - tkhd.payload < (version === 1 ? 96 : 84))
      bad("track header size");
    const media = timedHeader(mdhd);
    const trackDuration = durationAt(
      tkhd.payload + (version === 1 ? 28 : 20),
      version,
      movie.timescale,
    );
    const rotation = rotationAt(tkhd.payload + (version === 1 ? 52 : 40));
    if (
      handler === "vide" &&
      (!view.getUint32(tkhd.payload + (version === 1 ? 88 : 76)) ||
        !view.getUint32(tkhd.payload + (version === 1 ? 92 : 80)))
    )
      bad("zero video display dimensions");
    if (handler !== "vide" && handler !== "soun")
      bad("unsupported track handler");
    const minf = children(once(mdia, "minf"));
    allow(
      minf,
      [handler === "vide" ? "vmhd" : "smhd", "dinf", "stbl", "free", "skip"],
      "minf",
    );
    once(minf, handler === "vide" ? "vmhd" : "smhd");
    dataReferences(once(minf, "dinf"));
    const stbl = children(once(minf, "stbl"));
    if (stbl.some((x) => ["stz2", "senc", "saiz", "saio"].includes(x.type)))
      bad("compact/protected/grouped sample table");
    allow(
      stbl,
      [
        "stsd",
        "stsz",
        "stts",
        "ctts",
        "stco",
        "co64",
        "stsc",
        "stss",
        "sgpd",
        "sbgp",
        "free",
        "skip",
      ],
      "stbl",
    );
    const codec = sampleDescription(once(stbl, "stsd"), handler);
    if (
      handler === "vide" &&
      stbl.some((x) => ["sgpd", "sbgp"].includes(x.type))
    )
      bad("grouped video samples");
    const size = once(stbl, "stsz");
    full(size, 0, 0, 12);
    const fixed = view.getUint32(size.payload + 4),
      count = view.getUint32(size.payload + 8);
    if (
      count < 1 ||
      count > MAX_SAMPLES ||
      size.end - size.payload !== 12 + (fixed ? 0 : count * 4)
    )
      bad("expanded sample count/size");
    totalSamples += count;
    if (totalSamples > 200_000) bad("total expanded samples");
    // FFmpeg AAC files carry an ordinary roll-recovery group. Other grouping
    // schemes (notably seig encryption) are outside this preflight's contract.
    const group = once(stbl, "sgpd", false),
      mapping = once(stbl, "sbgp", false);
    if (Boolean(group) !== Boolean(mapping))
      bad("unpaired audio sample groups");
    if (group && mapping) {
      full(group, 1, 0, 16);
      if (
        typeAt(view, group.payload + 4) !== "roll" ||
        view.getUint32(group.payload + 8) !== 2
      )
        bad("unsupported sample group");
      const n = view.getUint32(group.payload + 12);
      if (n < 1 || n > count || group.end - group.payload !== 16 + n * 2)
        bad("sample-group descriptions");
      full(mapping, 0, 0, 12);
      if (typeAt(view, mapping.payload + 4) !== "roll")
        bad("sample-group mapping type");
      const runs = view.getUint32(mapping.payload + 8);
      if (
        runs < 1 ||
        runs > count ||
        mapping.end - mapping.payload !== 12 + runs * 8
      )
        bad("sample-group mapping entries");
      let grouped = 0;
      for (let i = 0; i < runs; i++) {
        const at = mapping.payload + 12 + i * 8,
          run = view.getUint32(at),
          index = view.getUint32(at + 4);
        if (!run || index > n) bad("sample-group mapping");
        grouped += run;
        if (grouped > count) bad("sample-group expansion");
      }
      if (grouped !== count) bad("sample-group sample mismatch");
    }
    const timing: Run[] = [];
    const composition: Run[] = [];
    for (const name of ["stts", "ctts"]) {
      const box = once(stbl, name, false);
      if (!box) {
        if (name === "stts") bad("missing stts");
        continue;
      }
      if (box.end - box.payload < 8) bad(`${name} header`);
      const entries = view.getUint32(box.payload + 4);
      if (entries > MAX_SAMPLES || box.end - box.payload !== 8 + entries * 8)
        bad(`${name} entries`);
      let sum = 0;
      const version = view.getUint8(box.payload);
      if ((view.getUint32(box.payload) & 0xffffff) !== 0) bad(`${name} flags`);
      if (version !== 0 && !(name === "ctts" && version === 1))
        bad(`${name} version`);
      for (let i = 0; i < entries; i++) {
        const at = box.payload + 8 + i * 8,
          n = view.getUint32(at),
          value =
            name === "ctts" && version === 1
              ? view.getInt32(at + 4)
              : view.getUint32(at + 4);
        if (n < 1 || (name === "stts" && value < 1)) bad(`${name} empty run`);
        if (name === "ctts" && version === 0 && value > 0x7fffffff)
          bad("ctts v0 offset exceeds demuxer signed range");
        sum += n;
        if (sum > MAX_SAMPLES) bad(`${name} expansion`);
        (name === "stts" ? timing : composition).push({ count: n, value });
      }
      if (sum !== count) bad(`${name} sample mismatch`);
    }
    const chunkBoxes = stbl.filter(
      (x) => x.type === "stco" || x.type === "co64",
    );
    if (chunkBoxes.length !== 1) bad("chunk-offset table count");
    const offsets = chunkBoxes[0];
    full(offsets, 0, 0, 8);
    const chunks = view.getUint32(offsets.payload + 4),
      stride = offsets.type === "co64" ? 8 : 4;
    if (
      chunks < 1 ||
      chunks > MAX_SAMPLES ||
      offsets.end - offsets.payload !== 8 + chunks * stride
    )
      bad("chunk offsets");
    const sc = once(stbl, "stsc");
    full(sc, 0, 0, 8);
    const entries = view.getUint32(sc.payload + 4);
    if (
      entries < 1 ||
      entries > chunks ||
      sc.end - sc.payload !== 8 + entries * 12
    )
      bad("sample-chunk entries");
    let assigned = 0,
      last = 0;
    for (let i = 0; i < entries; i++) {
      const at = sc.payload + 8 + i * 12,
        first = view.getUint32(at),
        per = view.getUint32(at + 4),
        desc = view.getUint32(at + 8),
        next = i + 1 < entries ? view.getUint32(at + 12) : chunks + 1;
      if (
        first <= last ||
        first > chunks ||
        (i === 0 && first !== 1) ||
        next <= first ||
        per < 1 ||
        per > count ||
        desc !== 1
      )
        bad("sample-chunk mapping");
      assigned += (next - first) * per;
      if (assigned > count) bad("sample-chunk expansion");
      last = first;
    }
    if (assigned !== count) bad("sample-chunk count mismatch");
    const sync = once(stbl, "stss", false);
    if (sync) {
      full(sync, 0, 0, 8);
      const n = view.getUint32(sync.payload + 4);
      let previous = 0;
      if (n > count || sync.end - sync.payload !== 8 + n * 4)
        bad("key entries");
      for (let i = 0; i < n; i++) {
        const sample = view.getUint32(sync.payload + 8 + i * 4);
        if (sample <= previous || sample > count) bad("key index/order");
        previous = sample;
      }
    }
    let sampleIndex = 0,
      chunkRun = 0;
    for (let chunk = 1; chunk <= chunks; chunk++) {
      while (
        chunkRun + 1 < entries &&
        view.getUint32(sc.payload + 8 + (chunkRun + 1) * 12) <= chunk
      )
        chunkRun++;
      const per = view.getUint32(sc.payload + 12 + chunkRun * 12);
      let bytes = 0;
      for (let j = 0; j < per; j++) {
        const n = fixed || view.getUint32(size.payload + 12 + sampleIndex * 4);
        if (!n) bad("empty packet size");
        bytes += n;
        sampleIndex++;
      }
      const at = offsets.payload + 8 + (chunk - 1) * stride;
      const offset =
        stride === 8 ? safeNumber(view.getBigUint64(at)) : view.getUint32(at);
      const end = offset + bytes;
      if (
        !Number.isSafeInteger(end) ||
        !mediaRanges.some((range) => offset >= range.start && end <= range.end)
      )
        bad("packet chunk lies outside media payload");
    }
    if (!composition.length) composition.push({ count, value: 0 });
    const presentationTicks =
      handler === "vide" ? new Float64Array(count) : null;
    let sampleCursor = 0;
    let ti = 0,
      ci = 0,
      tr = timing[0].count,
      cr = composition[0].count,
      dts = 0,
      compositionEndTicks = 0,
      compositionStartTicks = Infinity;
    while (ti < timing.length && ci < composition.length) {
      const n = Math.min(tr, cr),
        delta = timing[ti].value,
        offset = composition[ci].value;
      compositionEndTicks = Math.max(
        compositionEndTicks,
        dts + n * delta + offset,
      );
      compositionStartTicks = Math.min(compositionStartTicks, dts + offset);
      if (presentationTicks)
        for (let j = 0; j < n; j++)
          presentationTicks[sampleCursor++] = dts + j * delta + offset;
      dts += n * delta;
      if (
        !Number.isSafeInteger(dts) ||
        !Number.isSafeInteger(compositionEndTicks)
      )
        bad("composition precision");
      tr -= n;
      cr -= n;
      if (tr === 0) {
        ti++;
        tr = timing[ti]?.count ?? 0;
      }
      if (cr === 0) {
        ci++;
        cr = composition[ci]?.count ?? 0;
      }
    }
    if (ti !== timing.length || ci !== composition.length)
      bad("composition run mismatch");
    if (presentationTicks) {
      if (mdhd.end - mdhd.payload < 4) bad("media header");
      const version = view.getUint8(mdhd.payload),
        offset = version === 1 ? 20 : version === 0 ? 12 : -1;
      if (offset < 0 || mdhd.payload + offset + 4 > mdhd.end)
        bad("media timescale header");
      const scale = view.getUint32(mdhd.payload + offset);
      if (!scale) bad("media timescale");
      presentationTicks.sort();
      for (let i = 1; i < presentationTicks.length; i++)
        if (presentationTicks[i] - presentationTicks[i - 1] <= scale * 0.000002)
          bad("ambiguous or duplicate video presentation timestamps");
    }
    const presentation =
      handler === "vide"
        ? readPresentation({
            id,
            media,
            trackDuration,
            edit,
            compositionStartTicks,
            compositionEndTicks,
          })
        : undefined;
    records.push({
      id,
      handler,
      codec,
      samples: count,
      rotation,
      presentation,
    });
  }
  const videos = records.filter((t) => t.handler === "vide");
  if (videos.length !== 1) bad("ambiguous video track");
  const video = videos[0],
    presentation = video.presentation!;
  signal?.throwIfAborted();
  return {
    trackId: video.id,
    presentation,
    rotation: video.rotation,
    metadataBytes: moov.size,
    totalSampleCount: totalSamples,
    videoSampleCount: video.samples,
    timingTolerance:
      1 / presentation.movieTimescale + 1 / presentation.mediaTimescale,
  };
}
