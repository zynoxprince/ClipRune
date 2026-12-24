import type { Page, TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";

/** As many columns say which picture it is, each of them one binary digit. */
const DIGITS = 10;
/** The columns of a picture, from dark to light. */
function numberOf(columns: readonly number[]) {
  const gray = columns.filter((light) => light > 90 && light < 166).length;
  if (gray > DIGITS / 2) return -1;
  return columns.reduce(
    (sum, light, digit) => sum + (light > 128 ? 2 ** digit : 0),
    0,
  );
}

/** What is heard in such a video, in Hz: every second has its own pitch. */
export const pitchOf = (second: number) => 500 + 250 * second;

/** Makes a video whose pictures say which one of them it is, from 0 on. */
export function numberedFilm(
  testInfo: TestInfo,
  name: string,
  { seconds = 10, rate = 30, silent = false } = {},
): string {
  const file = testInfo.outputPath(name);
  execFileSync("ffmpeg", [
    ...["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i"],
    `color=black:size=640x360:rate=${rate}:duration=${seconds}`,
    ...["-f", "lavfi", "-i"],
    `aevalsrc=0.1*sin(2*PI*t*(${pitchOf(0)}+${pitchOf(1) - pitchOf(0)}*floor(t))):s=48000:d=${seconds}`,
    "-vf",
    `format=gray,geq=lum='255*mod(floor(N/pow(2\\,floor(X/64)))\\,2)',format=yuv420p`,
    ...["-c:v", "libx264", "-crf", "12", "-g", "60"],
    ...(silent ? ["-an"] : ["-c:a", "aac"]),
    file,
  ]);
  return file;
}

/** Which picture of such a video the preview shows, or -1 where it is gray. */
export async function numberIn(page: Page): Promise<number> {
  const columns = await page
    .locator(".preview-canvas")
    .evaluate((element, digits) => {
      const canvas = element as HTMLCanvasElement;
      const context = canvas.getContext("2d")!;
      const { data } = context.getImageData(
        ...[0, canvas.height >> 1, canvas.width, 1],
      );
      return Array.from(
        { length: digits },
        (_, digit) =>
          data[Math.floor(((digit + 0.5) * canvas.width) / digits) * 4],
      );
    }, DIGITS);
  return numberOf(columns);
}

/**
 * Which pictures of such a video a finished file shows, one after the other. A
 * recording has pictures whenever there was time for one: with a rate, it is
 * looked at so many times per second.
 */
export function numbersOf(file: string, rate?: number): number[] {
  const width = DIGITS * 16;
  const pixels = execFileSync(
    "ffmpeg",
    [
      ...["-v", "error", "-i", file, "-fps_mode", "passthrough"],
      "-vf",
      `scale=${width}:1:flags=area,format=gray${rate ? `,fps=${rate}` : ""}`,
      ...["-f", "rawvideo", "-"],
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  return Array.from({ length: pixels.length / width }, (_, picture) =>
    numberOf(
      Array.from(
        { length: DIGITS },
        (_, digit) => pixels[picture * width + digit * 16 + 8],
      ),
    ),
  );
}
