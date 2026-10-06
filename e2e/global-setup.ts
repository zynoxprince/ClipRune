import { mkdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
export default function setup() {
  const directory = path.join(process.cwd(), "e2e/fixtures");
  mkdirSync(directory, { recursive: true });
  const target = path.join(directory, "test-video.mp4");
  if (existsSync(target)) return;
  try {
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=320x180:rate=10",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:sample_rate=48000",
        "-t",
        "6",
        "-c:v",
        "libx264",
        "-crf",
        "38",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "32k",
        "-movflags",
        "+faststart",
        target,
      ],
      { stdio: "inherit" },
    );
  } catch {
    throw new Error(
      "Browser tests need FFmpeg to generate synthetic media. Install ffmpeg and run npm run test:e2e again.",
    );
  }
}
