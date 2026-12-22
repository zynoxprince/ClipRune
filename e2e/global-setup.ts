import { mkdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { ensureAudioTimingFixtures } from "./helpers/audio-timing-fixtures";
export default function setup() {
  const directory = path.join(process.cwd(), "e2e/fixtures");
  mkdirSync(directory, { recursive: true });
  const target = path.join(directory, "test-video.mp4");
  try {
    if (!existsSync(target))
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
    const tones = path.join(directory, "three-tone-video.mp4");
    if (!existsSync(tones))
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
          "testsrc2=size=320x180:rate=30:duration=12",
          "-f",
          "lavfi",
          "-i",
          "aevalsrc=0.15*sin(2*PI*t*if(lt(t\\,4)\\,440\\,if(lt(t\\,8)\\,880\\,1320))):sample_rate=48000:duration=12",
          "-t",
          "12",
          "-c:v",
          "libx264",
          "-crf",
          "38",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-b:a",
          "96k",
          "-movflags",
          "+faststart",
          tones,
        ],
        { stdio: "inherit" },
      );
    // Tones that rest: shortly, and long enough for music to take over.
    for (const [name, rests] of [
      ["tone-with-pauses", "between(t\\,3\\,4.5)+between(t\\,8\\,9)"],
      ["tone-with-break", "between(t\\,2\\,5)"],
    ]) {
      const pauses = path.join(directory, `${name}.mp4`);
      if (!existsSync(pauses))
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
            "testsrc2=size=320x180:rate=30:duration=12",
            "-f",
            "lavfi",
            "-i",
            `aevalsrc=0.3*sin(2*PI*440*t)*not(${rests}):sample_rate=48000:duration=12`,
            "-t",
            "12",
            "-c:v",
            "libx264",
            "-crf",
            "38",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "96k",
            "-movflags",
            "+faststart",
            pauses,
          ],
          { stdio: "inherit" },
        );
    }
    // A high tone that starts after half a second of silence.
    const music = path.join(directory, "music.wav");
    if (!existsSync(music))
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
          "aevalsrc=0.3*sin(2*PI*2500*t)*gte(t\\,0.5):sample_rate=44100:duration=6",
          music,
        ],
        { stdio: "inherit" },
      );
    // Long enough for a transcription that is stopped halfway.
    const long = path.join(directory, "long-tone.mp4");
    if (!existsSync(long))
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
          "color=color=0x335544:size=320x180:rate=5:duration=100",
          "-f",
          "lavfi",
          "-i",
          "sine=frequency=440:sample_rate=48000:duration=100",
          "-c:v",
          "libx264",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-b:a",
          "32k",
          "-movflags",
          "+faststart",
          long,
        ],
        { stdio: "inherit" },
      );
    const silent = path.join(directory, "video-only.mp4");
    if (!existsSync(silent))
      execFileSync(
        "ffmpeg",
        [
          "-y",
          "-hide_banner",
          "-loglevel",
          "error",
          "-i",
          tones,
          "-map",
          "0:v:0",
          "-c",
          "copy",
          "-an",
          "-movflags",
          "+faststart",
          silent,
        ],
        { stdio: "inherit" },
      );
    ensureAudioTimingFixtures(directory);
  } catch {
    throw new Error(
      "Browser tests need FFmpeg to generate synthetic media. Install ffmpeg and run npm run test:e2e again.",
    );
  }
}
