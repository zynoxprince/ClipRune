import type { Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

type Encoders = { encodedVideo?: number[][][] };

/**
 * Keeps a copy of all that the browser's own video encoders make. Call it
 * before the page opens.
 */
export async function recordEncodedVideo(page: Page) {
  await page.addInitScript(() => {
    const browser = window as typeof window & Encoders;
    const encoders: number[][][] = (browser.encodedVideo = []);
    const NativeEncoder = browser.VideoEncoder;
    browser.VideoEncoder = class extends NativeEncoder {
      constructor(init: VideoEncoderInit) {
        const frames: number[][] = [];
        super({
          ...init,
          output(chunk, metadata) {
            const data = new Uint8Array(chunk.byteLength);
            chunk.copyTo(data);
            frames.push(Array.from(data));
            init.output(chunk, metadata);
          },
        });
        encoders.push(frames);
      }
    };
  });
}

/**
 * A hash for each frame of the last encoder. Another one may have tried a
 * single frame before it.
 */
export async function encodedVideoHashes(page: Page): Promise<string[]> {
  const frames = await page.evaluate(
    () => (window as typeof window & Encoders).encodedVideo?.at(-1) ?? [],
  );
  return frames.map(
    (frame) =>
      `SHA256:${createHash("sha256").update(Buffer.from(frame)).digest("hex")}`,
  );
}

/** A hash for each video packet of a file. */
export function videoPacketHashes(file: string): string[] {
  const result: { packets: { data_hash: string }[] } = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_packets",
        "-show_data_hash",
        "sha256",
        "-show_entries",
        "packet=data_hash",
        "-of",
        "json",
        file,
      ],
      { encoding: "utf8" },
    ),
  );
  return result.packets.map((packet) => packet.data_hash);
}
