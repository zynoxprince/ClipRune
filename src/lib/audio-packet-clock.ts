export type AudioPacketConfig = {
  codec: string;
  sampleRate: number;
  numberOfChannels: number;
  description?: AllowSharedBufferSource;
};

export type AudioPacket = {
  data: Uint8Array<ArrayBufferLike>;
  timestamp: number;
  duration: number;
};

export type AudioPacketSample = {
  numberOfFrames: number;
  timestamp: number;
};

export type AudioPacketShape =
  | { codec: "aac-lc"; frames: 960 | 1024; preSkip: 0 }
  | { codec: "opus"; preSkip: number };

function bytes(value?: AllowSharedBufferSource): Uint8Array<ArrayBufferLike> {
  if (value === undefined) return new Uint8Array(0);
  return ArrayBuffer.isView(value)
    ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    : new Uint8Array(value);
}

/** Codec geometry only; the source adapter decides which codecs it enables. */
export function packetShape(config: AudioPacketConfig): AudioPacketShape {
  const data = bytes(config.description);
  if (config.codec === "mp4a.40.2") {
    let position = 0;
    const read = (count: number) => {
      let result = 0;
      for (let i = 0; i < count; i++) {
        if (position >= data.length * 8)
          throw new Error("Truncated AAC configuration.");
        result =
          (result << 1) | ((data[position >> 3] >> (7 - (position & 7))) & 1);
        position++;
      }
      return result;
    };
    const objectType = read(5);
    const rateIndex = read(4);
    const rates = [
      96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000,
      11025, 8000, 7350,
    ];
    const rate = rateIndex === 15 ? read(24) : rates[rateIndex];
    const channels = read(4);
    const frameLengthFlag = read(1);
    const core = read(1);
    const extension = read(1);
    if (
      objectType !== 2 ||
      rate !== config.sampleRate ||
      channels !== config.numberOfChannels ||
      core ||
      extension
    )
      throw new Error("Unsupported AAC frame geometry.");
    return {
      codec: "aac-lc",
      frames: frameLengthFlag ? 960 : 1024,
      preSkip: 0,
    };
  }
  if (config.codec === "opus") {
    const signature = new TextDecoder().decode(data.subarray(0, 8));
    if (
      signature !== "OpusHead" ||
      data.length < 19 ||
      data[8] !== 1 ||
      data[9] !== config.numberOfChannels ||
      data[18] !== 0 ||
      config.sampleRate !== 48000
    )
      throw new Error("Unsupported Opus channel mapping.");
    return { codec: "opus", preSkip: data[10] | (data[11] << 8) };
  }
  throw new Error("Unsupported packet clock codec.");
}

export function packetFrames(
  packet: AudioPacket,
  shape: AudioPacketShape,
): number {
  if (!packet.data || packet.data.length < 1 || packet.data.length > 65536)
    throw new Error("Invalid compressed audio packet length.");
  if (shape.codec === "aac-lc") return shape.frames;
  const toc = packet.data[0];
  const config = toc >> 3;
  const code = toc & 3;
  const milliseconds =
    config >= 16
      ? 2.5 * 2 ** (config & 3)
      : config >= 12
        ? 10 * 2 ** (config & 1)
        : (config & 3) === 3
          ? 60
          : 10 * 2 ** (config & 3);
  const count =
    code === 0
      ? 1
      : code === 1 || code === 2
        ? 2
        : packet.data.length > 1
          ? packet.data[1] & 63
          : 0;
  if (!count || milliseconds * count > 120)
    throw new Error("Invalid Opus frame count.");
  return Math.round(milliseconds * count * 48);
}

/**
 * Containers round timestamps, some to a whole millisecond, and recorders
 * jitter a little more. Within this many seconds, sound simply goes on.
 */
export const TIMESTAMP_ROUNDING = 0.01;

/**
 * Retains the source clock despite decoded timestamps being snapped to a
 * continuous grid. A packet that is late, early or drifting starts where it
 * says it does: gaps, joined recordings and cut ones have such seams. Early
 * ones reach back over sound that was already heard, for the caller to skip.
 * Packet/output mismatches fail closed.
 */
export class PacketClock {
  readonly shape: AudioPacketShape;
  readonly rate: number;
  readonly tolerance: number;
  private nextFrame: number | null = null;
  gapFrames = 0;
  count = 0;
  anchorTimestamp: number | null = null;
  anchorFrame: number | null = null;
  maxResidualFrames = 0;

  constructor(config: AudioPacketConfig, timeResolution: number) {
    this.shape = packetShape(config);
    this.rate = config.sampleRate;
    if (!Number.isFinite(timeResolution) || timeResolution < 1000)
      throw new Error("Unknown packet timestamp resolution.");
    this.tolerance = Math.round(TIMESTAMP_ROUNDING * this.rate);
  }

  map(packet: AudioPacket, sample: AudioPacketSample, isLast: boolean): number {
    if (
      !Number.isFinite(packet.timestamp) ||
      !Number.isFinite(packet.duration) ||
      packet.duration < 0
    )
      throw new Error("Invalid encoded packet timing.");
    const encodedFrames = packetFrames(packet, this.shape);
    const expected =
      this.count === 0 ? encodedFrames - this.shape.preSkip : encodedFrames;
    if (
      expected <= 0 ||
      (sample.numberOfFrames !== expected &&
        !(
          isLast &&
          sample.numberOfFrames > 0 &&
          sample.numberOfFrames < expected
        ))
    )
      throw new Error("Decoder packet/output frame counts do not match.");
    let start: number;
    if (this.nextFrame === null) {
      if (!Number.isFinite(sample.timestamp))
        throw new Error("Invalid decoded sample origin.");
      start = Math.round(sample.timestamp * this.rate);
      this.anchorFrame = start;
      this.anchorTimestamp = packet.timestamp;
    } else {
      const stated =
        this.anchorFrame! +
        Math.round((packet.timestamp - this.anchorTimestamp!) * this.rate) -
        this.shape.preSkip;
      const residual = Math.abs(stated - this.nextFrame);
      if (residual > this.tolerance) {
        start = stated;
        this.gapFrames += Math.max(0, stated - this.nextFrame);
      } else {
        start = this.nextFrame;
        this.maxResidualFrames = Math.max(this.maxResidualFrames, residual);
      }
    }
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(start + sample.numberOfFrames)
    )
      throw new Error("Encoded audio lies outside any timeline.");
    this.nextFrame = start + sample.numberOfFrames;
    this.count++;
    return start;
  }
}
