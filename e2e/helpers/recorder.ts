import type { TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import { SOUND_RATE } from "../../src/lib/waveform";
import { between, fromAfar, talk } from "../../tests/fixtures/made-up-talk";
import { wavOf } from "../../tests/helpers/wav";
import { makeFilm, type Film } from "./talk";

/** What only the camera hears, in Hz, and what only the recorder does. */
export const CAMERA = 6500;
export const RECORDER = 5000;
/** Seconds of the same talk, which is a little longer than any of them. */
type Span = readonly [from: number, to: number];
const SECONDS = 40;

/** What somebody says in every test. */
let said: Float32Array | undefined;
const hear = (span: Span) => between((said ??= talk(SECONDS, 7)), ...span);

/** The same with a tone on top of it, for a while. */
function withTone(sound: Float32Array, frequency: number, [from, to]: Span) {
  return sound.map((value, at) => {
    const time = at / SOUND_RATE;
    if (time < from || time >= to) return value;
    return value + 0.05 * Math.sin(2 * Math.PI * frequency * time);
  });
}
const writeWav = async (file: string, sound: Float32Array) =>
  fs.writeFile(
    file,
    Buffer.from(await wavOf([sound], SOUND_RATE).arrayBuffer()),
  );

/** A microphone that was close to whoever talks, and a tone in what it heard. */
export async function recorded(
  testInfo: TestInfo,
  span: Span,
  /** When the tone is on, in seconds of the talk. */
  [from, to]: Span = span,
  name = "ZOOM0003.wav",
): Promise<string> {
  const file = testInfo.outputPath(name);
  const wav = name.endsWith(".wav") ? file : `${file}.wav`;
  const tone: Span = [from - span[0], to - span[0]];
  await writeWav(wav, withTone(hear(span), RECORDER, tone));
  if (wav !== file)
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", wav, file]);
  return file;
}
/** The same, filmed from the other side of a room. */
export async function filmed(
  testInfo: TestInfo,
  span: Span,
  film: Partial<Film> = {},
  name = "camera.mp4",
): Promise<string> {
  const sound = testInfo.outputPath(`${name}.wav`);
  const [from, to] = span;
  const seconds = to - from;
  await writeWav(sound, withTone(fromAfar(hear(span)), CAMERA, [0, seconds]));
  return makeFilm(
    testInfo,
    { width: 320, height: 180, ...film, seconds, sound },
    name,
  );
}
