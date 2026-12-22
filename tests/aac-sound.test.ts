import {
  BlobSource,
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  MP4,
  Mp4OutputFormat,
  Output,
  WEBM,
} from "mediabunny";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withAacSound } from "../src/lib/aac-sound";

const toAac = vi.hoisted(() =>
  vi.fn<
    (
      input: Blob,
      onProgress: (progress: number) => void,
      signal: AbortSignal,
    ) => Promise<Blob>
  >(),
);
vi.mock("../src/lib/transcode", () => ({ toAac }));

const FRAMES = 45;
const AAC_PACKET = 1024 / 48_000;
/** A profile, a level, and one parameter set of each kind. */
const avcConfig = new Uint8Array([
  1, 100, 0, 31, 255, 225, 0, 8, 103, 100, 0, 31, 172, 217, 64, 80, 1, 0, 4,
  104, 235, 227, 203,
]);
const opusHead = new Uint8Array([
  79, 112, 117, 115, 72, 101, 97, 100, 1, 2, 56, 1, 128, 187, 0, 0, 0, 0, 0,
]);
/** Contents that tell one packet from the next. */
const payload = (seed: number, size: number) =>
  Uint8Array.from({ length: size }, (_, i) => (seed * 31 + i * 7) % 251);
const picturePacket = (i: number) =>
  new EncodedPacket(
    payload(i, 900 + i),
    i % 30 === 0 ? "key" : "delta",
    i / 30,
    1 / 30,
  );

async function mp4(
  build: (output: Output) => {
    tracks: () => void;
    packets: () => Promise<void>;
  },
) {
  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: false }),
    target,
  });
  const { tracks, packets } = build(output);
  tracks();
  await output.start();
  await packets();
  await output.finalize();
  return new Blob([target.buffer!], { type: "video/mp4" });
}

/** What the exporter hands over: a picture in AVC with sound in Opus. */
const rendered = ({ sound = true } = {}) =>
  mp4((output) => {
    const video = new EncodedVideoPacketSource("avc");
    const audio = new EncodedAudioPacketSource("opus");
    return {
      tracks() {
        output.addVideoTrack(video, { frameRate: 30 });
        if (sound) output.addAudioTrack(audio);
      },
      async packets() {
        for (let i = 0; i < FRAMES; i++)
          await video.add(picturePacket(i), {
            decoderConfig: {
              codec: "avc1.64001f",
              codedWidth: 720,
              codedHeight: 1280,
              description: avcConfig,
            },
          });
        if (!sound) return;
        for (let i = 0; i < FRAMES / 30 / 0.02; i++)
          await audio.add(
            new EncodedPacket(payload(i + 500, 300), "key", i * 0.02, 0.02),
            {
              decoderConfig: {
                codec: "opus",
                sampleRate: 48_000,
                numberOfChannels: 2,
                description: opusHead,
              },
            },
          );
      },
    };
  });

/** What the converter makes of it, with the lead-in that AAC needs. */
const converted = () =>
  mp4((output) => {
    const audio = new EncodedAudioPacketSource("aac");
    return {
      tracks: () => void output.addAudioTrack(audio),
      async packets() {
        for (let i = 0; i < 72; i++)
          await audio.add(
            new EncodedPacket(
              payload(i + 900, 400),
              "key",
              (i - 1) * AAC_PACKET,
              AAC_PACKET,
            ),
            {
              decoderConfig: {
                codec: "mp4a.40.2",
                sampleRate: 48_000,
                numberOfChannels: 2,
                description: new Uint8Array([0x11, 0x90]),
              },
            },
          );
      },
    };
  });

const open = (blob: Blob) =>
  new Input({ source: new BlobSource(blob), formats: [MP4, WEBM] });
async function packetsOf(blob: Blob, kind: "video" | "audio") {
  const input = open(blob);
  const track =
    kind === "video"
      ? await input.getPrimaryVideoTrack()
      : await input.getPrimaryAudioTrack();
  const packets = [];
  for await (const packet of new EncodedPacketSink(track!).packets())
    packets.push(packet);
  return packets;
}

const signal = new AbortController().signal;
const roomy = { maxOutputBytes: 1e9 };

beforeEach(() => {
  toAac.mockReset().mockImplementation(async (_, onProgress) => {
    onProgress(0.5);
    onProgress(1);
    return converted();
  });
});

describe("an MP4 with its sound in AAC", () => {
  it("keeps the picture exactly and puts the new sound next to it", async () => {
    const original = await rendered();
    const onProgress = vi.fn();
    const result = await withAacSound(original, onProgress, signal, roomy);
    expect(result.type).toBe("video/mp4");

    const before = await packetsOf(original, "video");
    const after = await packetsOf(result, "video");
    expect(after).toHaveLength(FRAMES);
    after.forEach((packet, i) => {
      expect(packet.data).toEqual(before[i].data);
      expect(packet.timestamp).toBeCloseTo(i / 30, 5);
      expect(packet.type).toBe(before[i].type);
    });
    const input = open(result);
    expect(await (await input.getPrimaryAudioTrack())!.getCodec()).toBe("aac");
    const sound = await packetsOf(result, "audio");
    expect(sound).toHaveLength(72);
    // Without it, the sound would start early or lose its first moment.
    expect(sound[0].timestamp).toBeCloseTo(-AAC_PACKET, 5);
    expect(sound[1].timestamp).toBeCloseTo(0, 5);
    sound.forEach((packet, i) =>
      expect(packet.data).toEqual(payload(i + 900, 400)),
    );
    const steps = onProgress.mock.calls.map(([value]) => value);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(steps.at(-1)).toBeGreaterThan(0.95);
    expect(steps.at(-1)).toBeLessThanOrEqual(1);
  });

  it("only sends the sound through the converter, as it was", async () => {
    const original = await rendered();
    await withAacSound(original, vi.fn(), signal, roomy);
    const [sent, , passedSignal] = toAac.mock.calls[0];
    expect(passedSignal).toBe(signal);
    const input = open(sent);
    expect(await input.getFormat()).toBe(WEBM);
    expect(await input.getPrimaryVideoTrack()).toBeNull();
    const packets = await packetsOf(sent, "audio");
    expect(packets.map(({ data }) => data)).toEqual(
      (await packetsOf(original, "audio")).map(({ data }) => data),
    );
  });

  it("can start playing before all of it is there", async () => {
    const result = await withAacSound(await rendered(), vi.fn(), signal, roomy);
    const text = Buffer.from(await result.arrayBuffer()).toString("latin1");
    expect(text.indexOf("moov")).toBeLessThan(text.indexOf("mdat"));
  });

  it("keeps to its size limit", async () => {
    const original = await rendered();
    await expect(
      withAacSound(original, vi.fn(), signal, { maxOutputBytes: 50_000 }),
    ).rejects.toMatchObject({
      name: "ExportSizeLimitError",
      limitBytes: 50_000,
    });
  });

  it("stops between packets when the export is cancelled", async () => {
    const controller = new AbortController();
    const onProgress = vi.fn((value: number) => {
      if (value > 0.9) controller.abort();
    });
    await expect(
      withAacSound(await rendered(), onProgress, controller.signal, roomy),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(onProgress.mock.lastCall![0]).toBeLessThan(0.95);
  });

  it("passes on why the sound could not be converted", async () => {
    toAac.mockRejectedValueOnce(new Error("MP4 conversion failed."));
    await expect(
      withAacSound(await rendered(), vi.fn(), signal, roomy),
    ).rejects.toThrow("MP4 conversion failed.");
    await expect(
      withAacSound(await rendered({ sound: false }), vi.fn(), signal, roomy),
    ).rejects.toThrow("lost its picture or its sound");
  });
});
