import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";

type TimingProbe = {
  commands: string[][];
  intermediate?: number[];
  holdDecoderOutput: boolean;
  decoderWaiting: boolean;
  releaseDecoderOutput?: () => void;
};

test.setTimeout(120_000);
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const browser = window as typeof window & { timingProbe: TimingProbe };
    const supported = AudioEncoder.isConfigSupported.bind(AudioEncoder);
    AudioEncoder.isConfigSupported = (config) =>
      config.codec.startsWith("mp4a")
        ? Promise.resolve({ supported: false, config })
        : supported(config);
    Object.defineProperty(window, "MediaRecorder", {
      configurable: true,
      value: undefined,
    });
    const probe: TimingProbe = {
      commands: [],
      holdDecoderOutput: false,
      decoderWaiting: false,
    };
    browser.timingProbe = probe;
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (
      message: unknown,
      ...rest: unknown[]
    ) {
      const request = message as {
        type?: string;
        data?: { args?: string[]; path?: string; data?: Uint8Array };
      };
      if (request?.type === "EXEC" && request.data?.args)
        probe.commands.push([...request.data.args]);
      if (
        request?.type === "WRITE_FILE" &&
        request.data?.path === "input.mp4" &&
        request.data.data instanceof Uint8Array &&
        request.data.data.byteLength <= 5 * 1024 * 1024
      )
        probe.intermediate = Array.from(request.data.data);
      return Reflect.apply(post, this, [message, ...rest]);
    };
    const held: AudioData[] = [];
    probe.releaseDecoderOutput = () => {
      for (const sample of held.splice(0)) sample.close();
    };
    const NativeDecoder = AudioDecoder;
    Object.defineProperty(window, "AudioDecoder", {
      configurable: true,
      value: new Proxy(NativeDecoder, {
        get(target, property) {
          return property === "isConfigSupported"
            ? target.isConfigSupported.bind(target)
            : Reflect.get(target, property);
        },
        construct(target, args) {
          const init = args[0] as AudioDecoderInit;
          return new target({
            error: init.error,
            output(sample) {
              if (probe.holdDecoderOutput) {
                probe.decoderWaiting = true;
                held.push(sample);
              } else init.output(sample);
            },
          });
        },
      }),
    });
  });
});

async function openClip(
  page: Page,
  file: string,
  start: number,
  end: number,
  format = "webm",
) {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Import a video", exact: true })
    .click();
  await page
    .getByLabel("Upload video", { exact: true })
    .setInputFiles(path.join(process.cwd(), "e2e/fixtures", file));
  await page.getByRole("button", { name: "Clips 0", exact: true }).click();
  await page.getByRole("button", { name: "Create a clip manually" }).click();
  await page.getByLabel("Clip start seconds").fill(String(start));
  await page.getByLabel("Clip end seconds").fill(String(end));
  await page.getByRole("button", { name: "Export clip", exact: true }).click();
  await page.getByLabel("Video format", { exact: true }).selectOption(format);
  await expect(page.getByLabel("Export method", { exact: true })).toHaveValue(
    "auto",
  );
}

async function exportFile(page: Page, file: string) {
  const pending = page.waitForEvent("download", { timeout: 90_000 });
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  const download = await pending;
  await download.saveAs(file);
  await expect(
    page.getByText("Your video is ready. Check your browser’s downloads."),
  ).toBeVisible();
  return file;
}

type Stream = {
  codec_type: string;
  codec_name: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
  nb_read_frames?: string;
  sample_rate?: string;
  channels?: number;
};
function inspect(file: string, duration: number, channels = 1) {
  const metadata: { streams: Stream[]; format: { duration: string } } =
    JSON.parse(
      execFileSync(
        "ffprobe",
        [
          "-v",
          "error",
          "-count_frames",
          "-show_entries",
          "stream=codec_type,codec_name,width,height,r_frame_rate,nb_read_frames,sample_rate,channels:format=duration",
          "-of",
          "json",
          file,
        ],
        { encoding: "utf8" },
      ),
    );
  const video = metadata.streams.find(
    (stream) => stream.codec_type === "video",
  );
  const audio = metadata.streams.find(
    (stream) => stream.codec_type === "audio",
  );
  expect(video).toMatchObject({
    width: 720,
    height: 1280,
    r_frame_rate: "30/1",
    nb_read_frames: String(Math.round(duration * 30)),
  });
  expect(audio).toMatchObject({ sample_rate: "48000", channels });
  expect(Math.abs(Number(metadata.format.duration) - duration)).toBeLessThan(
    0.08,
  );
  const samples = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-threads",
      "1",
      "-copyts",
      "-i",
      file,
      "-map",
      "0:a:0",
      "-af",
      "aresample=48000:async=1:first_pts=0,apad",
      "-t",
      String(duration),
      "-ac",
      String(channels),
      "-f",
      "f32le",
      "pipe:1",
    ],
    { maxBuffer: 4 * 1024 * 1024 },
  );
  const rms = (start: number, end: number, channel = 0) => {
    let power = 0,
      frames = 0;
    for (
      let frame = Math.round(start * 48000);
      frame < Math.round(end * 48000);
      frame++
    ) {
      power += samples.readFloatLE((frame * channels + channel) * 4) ** 2;
      frames++;
    }
    return Math.sqrt(power / frames);
  };
  const frequency = (start: number, end: number, channel: number) => {
    let crossings = 0,
      previous = 0;
    for (
      let frame = Math.round(start * 48000);
      frame < Math.round(end * 48000);
      frame++
    ) {
      const value = samples.readFloatLE((frame * channels + channel) * 4);
      if (previous <= 0 && value > 0) crossings++;
      previous = value;
    }
    return crossings / (end - start);
  };
  return { metadata, video, audio, rms, frequency };
}

function videoHashes(file: string): string[] {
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

test("AAC gap stays silent in a nonzero WebM trim", async ({
  page,
}, testInfo) => {
  await openClip(page, "aac-gap.mp4", 1.5, 3.5);
  const output = inspect(
    await exportFile(page, testInfo.outputPath("gap.webm")),
    2,
  );
  expect(output.rms(0.7, 1.3)).toBeLessThan(1e-4);
  expect(output.rms(0.1, 0.3)).toBeGreaterThan(0.02);
  expect(output.rms(1.7, 1.9)).toBeGreaterThan(0.02);
});

for (const file of ["aac-gap.mov", "aac-gap.mkv"])
  test(`sound stays with the picture after a gap in ${file}`, async ({
    page,
  }, testInfo) => {
    await openClip(page, file, 1.5, 3.5);
    const output = inspect(
      await exportFile(page, testInfo.outputPath("gap.webm")),
      2,
    );
    expect(output.rms(0.7, 1.3)).toBeLessThan(1e-4);
    expect(output.rms(0.1, 0.3)).toBeGreaterThan(0.02);
    expect(output.rms(1.7, 1.9)).toBeGreaterThan(0.02);
  });

test("a joined recording can be exported across its seams", async ({
  page,
}, testInfo) => {
  await openClip(page, "aac-joined.mp4", 1, 5.5);
  const output = inspect(
    await exportFile(page, testInfo.outputPath("joined.webm")),
    4.5,
  );
  // Parts begin near 1.5, 3 and 4.5 seconds: 0.5, 2 and 3.5 in the clip.
  for (const start of [0.5, 2, 3.5]) {
    expect(output.rms(start - 0.3, start - 0.05)).toBeLessThan(0.002);
    expect(output.rms(start + 0.07, start + 0.17)).toBeGreaterThan(0.1);
    expect(output.rms(start + 0.35, start + 0.6)).toBeLessThan(0.002);
  }
});

test("AAC gap survives real browser hybrid MP4 conversion with unchanged video packets", async ({
  page,
}, testInfo) => {
  await openClip(page, "aac-gap.mp4", 1.5, 3.5, "mp4");
  const file = await exportFile(page, testInfo.outputPath("gap-final.mp4"));
  const output = inspect(file, 2);
  expect(output.video?.codec_name).toBe("h264");
  expect(output.audio?.codec_name).toBe("aac");
  expect(output.rms(0.7, 1.3)).toBeLessThan(1e-4);
  expect(output.rms(0.1, 0.3)).toBeGreaterThan(0.02);
  expect(output.rms(1.7, 1.9)).toBeGreaterThan(0.02);
  const probe = await page.evaluate(
    () => (window as typeof window & { timingProbe: TimingProbe }).timingProbe,
  );
  expect(probe.commands).toHaveLength(1);
  expect(probe.commands[0]).toEqual([
    "-i",
    "input.mp4",
    "-map",
    "0:v:0",
    "-map",
    "0:a:0",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-movflags",
    "+faststart",
    "output.mp4",
  ]);
  expect(probe.intermediate?.length).toBeGreaterThan(0);
  const intermediate = testInfo.outputPath("gap-intermediate.mp4");
  writeFileSync(intermediate, Buffer.from(probe.intermediate!));
  const hashes = videoHashes(intermediate);
  expect(hashes).toHaveLength(60);
  expect(videoHashes(file)).toEqual(hashes);
  await testInfo.attach("corrected-hybrid-measurements", {
    body: JSON.stringify({
      metadata: output.metadata,
      gapRms: output.rms(0.7, 1.3),
      copiedVideoPackets: hashes.length,
    }),
    contentType: "application/json",
  });
});

test("AAC presentation end pads silence without losing the video tail", async ({
  page,
}, testInfo) => {
  await openClip(page, "aac-short-presentation.mp4", 0, 5);
  const output = inspect(
    await exportFile(page, testInfo.outputPath("presentation-tail.webm")),
    5,
  );
  expect(output.rms(0.2, 0.8)).toBeGreaterThan(0.02);
  expect(output.rms(1.2, 4.8)).toBeLessThan(1e-4);
});

test("trim preserves both sides of an offset AAC presentation", async ({
  page,
}, testInfo) => {
  await openClip(page, "aac-offset-presentation.mp4", 0.5, 2.5);
  const output = inspect(
    await exportFile(page, testInfo.outputPath("offset.webm")),
    2,
  );
  expect(output.rms(0.05, 0.3)).toBeLessThan(1e-4);
  expect(output.rms(0.7, 1.3)).toBeGreaterThan(0.02);
  expect(output.rms(1.7, 1.9)).toBeLessThan(1e-4);
});

test("corrected AAC resampling retains stereo channel identity", async ({
  page,
}, testInfo) => {
  await openClip(page, "aac-stereo-offset.mp4", 0, 4);
  const output = inspect(
    await exportFile(page, testInfo.outputPath("stereo.webm")),
    4,
    2,
  );
  expect(output.rms(0.05, 0.25)).toBeLessThan(1e-4);
  expect(output.rms(3.7, 3.9)).toBeLessThan(1e-4);
  expect(Math.abs(output.frequency(0.8, 2.8, 0) - 440)).toBeLessThan(2);
  expect(Math.abs(output.frequency(0.8, 2.8, 1) - 880)).toBeLessThan(2);
});

test("cancelling blocked native AAC decode prevents download and permits retry", async ({
  page,
}, testInfo) => {
  await openClip(page, "aac-gap.mp4", 1.5, 3.5);
  await page.evaluate(() => {
    (
      window as typeof window & { timingProbe: TimingProbe }
    ).timingProbe.holdDecoderOutput = true;
  });
  let downloads = 0;
  page.on("download", () => downloads++);
  await page.getByRole("button", { name: "Export video", exact: true }).click();
  try {
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (window as typeof window & { timingProbe: TimingProbe })
                .timingProbe.decoderWaiting,
          ),
        { timeout: 30000 },
      )
      .toBe(true);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Export video", exact: true }),
    ).toBeEnabled();
    expect(downloads).toBe(0);
  } finally {
    await page.evaluate(() => {
      const probe = (window as typeof window & { timingProbe: TimingProbe })
        .timingProbe;
      probe.holdDecoderOutput = false;
      probe.releaseDecoderOutput?.();
    });
  }
  const output = inspect(
    await exportFile(page, testInfo.outputPath("after-cancel.webm")),
    2,
  );
  expect(downloads).toBe(1);
  expect(output.rms(0.7, 1.3)).toBeLessThan(1e-4);
});
