import { execFileSync } from "node:child_process";

/** Measure a stable tone change on the decoded presentation timeline. */
export function measureAudioTransition(file: string, fromHz = 440, toHz = 880) {
  const sampleRate = 48_000;
  const pcm = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      file,
      "-map",
      "0:a:0",
      "-ac",
      "1",
      "-ar",
      String(sampleRate),
      "-f",
      "f32le",
      "pipe:1",
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  const frames: { frames: { pts_time?: string }[] } = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-show_frames",
        "-show_entries",
        "frame=pts_time",
        "-of",
        "json",
        file,
      ],
      { encoding: "utf8" },
    ),
  );
  // AAC/Opus packets may have negative priming timestamps. The first decoded
  // frame reflects the container's skip-sample metadata, as actual playback does.
  const firstDecodedTime = Number(frames.frames[0]?.pts_time);
  if (!Number.isFinite(firstDecodedTime) || !pcm.length || pcm.length % 4)
    throw new Error("Expected decoded audio with a presentation timestamp.");
  const signal = Float32Array.from({ length: pcm.length / 4 }, (_, index) =>
    pcm.readFloatLE(index * 4),
  );
  const windowLength = Math.round(0.02 * sampleRate);
  const stride = Math.round(0.002 * sampleRate);
  const half = windowLength / 2;
  const templates = [fromHz, toHz].map((frequency) => {
    const real = new Float64Array(windowLength);
    const imaginary = new Float64Array(windowLength);
    for (let index = 0; index < windowLength; index++) {
      const weight =
        0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (windowLength - 1));
      const angle = (2 * Math.PI * frequency * index) / sampleRate;
      real[index] = weight * Math.cos(angle);
      imaginary[index] = weight * Math.sin(angle);
    }
    return { real, imaginary };
  });
  const windows: { time: number; fraction: number }[] = [];
  for (let center = half; center + half <= signal.length; center += stride) {
    const powers = templates.map(({ real, imaginary }) => {
      let re = 0;
      let im = 0;
      for (let index = 0; index < windowLength; index++) {
        const value = signal[center - half + index];
        re += value * real[index];
        im += value * imaginary[index];
      }
      return re * re + im * im;
    });
    windows.push({
      time: firstDecodedTime + center / sampleRate,
      fraction: powers[1] / Math.max(1e-12, powers[0] + powers[1]),
    });
  }
  const decodedDuration = signal.length / sampleRate;
  const average = (values: number[]) =>
    values.reduce((sum, value) => sum + value, 0) / values.length;
  const beforeFraction = average(
    windows
      .filter(
        ({ time }) =>
          time > firstDecodedTime + 0.05 &&
          time < firstDecodedTime + decodedDuration * 0.25,
      )
      .map(({ fraction }) => fraction),
  );
  const afterFraction = average(
    windows
      .filter(
        ({ time }) =>
          time > firstDecodedTime + decodedDuration * 0.75 &&
          time < firstDecodedTime + decodedDuration - 0.05,
      )
      .map(({ fraction }) => fraction),
  );
  if (!(beforeFraction < 0.1 && afterFraction > 0.9))
    throw new Error(
      `Expected stable ${fromHz}→${toHz} Hz sections; measured power fractions ${beforeFraction}, ${afterFraction}.`,
    );
  const stabilitySteps = Math.round((0.04 * sampleRate) / stride);
  const candidates: number[] = [];
  for (let index = 1; index < windows.length; index++) {
    const previous = windows[index - 1];
    const current = windows[index];
    if (
      previous.fraction < 0.5 &&
      current.fraction >= 0.5 &&
      windows[Math.max(0, index - stabilitySteps)].fraction < 0.1 &&
      windows[Math.min(windows.length - 1, index + stabilitySteps)].fraction >
        0.9
    ) {
      const amount =
        (0.5 - previous.fraction) / (current.fraction - previous.fraction);
      candidates.push(previous.time + amount * (current.time - previous.time));
    }
  }
  if (candidates.length !== 1)
    throw new Error(
      `Expected one stable tone transition; found ${candidates.length}.`,
    );
  return {
    firstDecodedTime,
    decodedDuration,
    transitionTime: candidates[0],
    beforeFraction,
    afterFraction,
  };
}
