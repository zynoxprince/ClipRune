import * as bunny from "mediabunny";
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
} from "mediabunny";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openAacSound, type AacSound } from "../src/lib/aac-sound";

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
/** Contents that tell one packet from the next. */
const payload = (seed: number, size: number) =>
  Uint8Array.from({ length: size }, (_, i) => (seed * 31 + i * 7) % 251);

function emptyMp4() {
  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: false }),
    target,
  });
  const finish = async () => {
    await output.finalize();
    return new Blob([target.buffer!], { type: "video/mp4" });
  };
  return { output, finish };
}

/** What the converter returns, with the lead-in that AAC needs. */
async function converted() {
  const { output, finish } = emptyMp4();
  const audio = new EncodedAudioPacketSource("aac");
  output.addAudioTrack(audio);
  await output.start();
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
  return finish();
}

/** Writes a picture with this sound beside it, half a second at a time. */
async function filmWith(sound: AacSound) {
  const { output, finish } = emptyMp4();
  const video = new EncodedVideoPacketSource("avc");
  output.addVideoTrack(video, { frameRate: 30 });
  const track = sound.addTo(output);
  await output.start();
  for (let i = 0; i < FRAMES; i++) {
    if (i % 15 === 0) await track.advanceUntil((i + 15) / 30);
    await video.add(
      new EncodedPacket(
        payload(i, 900 + i),
        i % 30 === 0 ? "key" : "delta",
        i / 30,
        1 / 30,
      ),
      {
        decoderConfig: {
          codec: "avc1.64001f",
          codedWidth: 720,
          codedHeight: 1280,
          description: avcConfig,
        },
      },
    );
  }
  await track.finish();
  video.close();
  return finish();
}

async function packetsOf(blob: Blob, kind: "video" | "audio") {
  const input = new Input({ source: new BlobSource(blob), formats: [MP4] });
  const track =
    kind === "video"
      ? await input.getPrimaryVideoTrack()
      : await input.getPrimaryAudioTrack();
  const packets = [];
  for await (const packet of new EncodedPacketSink(track!).packets())
    packets.push(packet);
  return { packets, codec: await track!.getCodec() };
}

const { signal } = new AbortController();
const webm = new Blob(["sound as the browser could encode it"]);

beforeEach(() => {
  toAac.mockReset().mockImplementation(async () => converted());
});

describe("sound in AAC for browsers that cannot encode it", () => {
  it("goes into a video packet by packet, exactly as converted", async () => {
    const film = await filmWith(
      await openAacSound(bunny, webm, vi.fn(), signal),
    );
    const { packets: sound, codec } = await packetsOf(film, "audio");
    expect(codec).toBe("aac");
    expect(sound).toHaveLength(72);
    // Without it, the sound would start early or lose its first moment.
    expect(sound[0].timestamp).toBeCloseTo(-AAC_PACKET, 5);
    expect(sound[1].timestamp).toBeCloseTo(0, 5);
    sound.forEach((packet, i) =>
      expect(packet.data).toEqual(payload(i + 900, 400)),
    );
    const { packets: pictures } = await packetsOf(film, "video");
    expect(pictures).toHaveLength(FRAMES);
  });

  it("only goes as far as the picture", async () => {
    const sound = await openAacSound(bunny, webm, vi.fn(), signal);
    const add = vi
      .spyOn(EncodedAudioPacketSource.prototype, "add")
      .mockResolvedValue();
    try {
      const { output } = emptyMp4();
      const track = sound.addTo(output);
      await output.start();
      await track.advanceUntil(0.5);
      const until = () => add.mock.lastCall![0].timestamp;
      expect(until()).toBeLessThan(0.5);
      expect(until()).toBeGreaterThan(0.5 - 2 * AAC_PACKET);
      const added = add.mock.calls.length;
      await track.advanceUntil(0.5);
      expect(add).toHaveBeenCalledTimes(added);
      await track.finish();
      expect(add).toHaveBeenCalledTimes(72);
    } finally {
      add.mockRestore();
    }
  });

  it("tells the converter what to do, how far it is and when to stop", async () => {
    const onProgress = vi.fn();
    await openAacSound(bunny, webm, onProgress, signal);
    expect(toAac).toHaveBeenCalledExactlyOnceWith(webm, onProgress, signal);
  });

  it("passes on why the sound could not be converted", async () => {
    toAac.mockRejectedValueOnce(new Error("MP4 conversion failed."));
    await expect(openAacSound(bunny, webm, vi.fn(), signal)).rejects.toThrow(
      "MP4 conversion failed.",
    );
    toAac.mockResolvedValueOnce(new Blob(["not a file"]));
    await expect(openAacSound(bunny, webm, vi.fn(), signal)).rejects.toThrow();
  });
});
