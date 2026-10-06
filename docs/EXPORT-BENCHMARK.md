# Export benchmark

This development tool compares the hybrid MP4 path with Compatibility recording using the same uploaded video, trim, and 720p portrait settings. It checks the resulting files as well as export time. It does not start a server or change application code.

## Run against a production build

Use Node 24 (or Node 22.18+), FFmpeg/FFprobe, and the repository's Playwright Chromium. From the repository root:

```sh
npm ci
npx playwright install chromium
node --input-type=module -e 'import("./e2e/global-setup.ts").then(({ default: setup }) => setup())'
npm run build
npm start -- --port 3001
```

The setup command generates the ignored synthetic fixtures locally. On Linux hosts that need browser system libraries, use `npx playwright install --with-deps chromium` instead of the install command above.

Leave the production server running and use a second terminal:

```sh
node scripts/benchmark-export.mjs --url=http://localhost:3001 --pairs=2
```

This runs eight exports: first-use and warm exports for each method, repeated with the method order reversed. Run it without another browser suite, inference task, or build competing for CPU. Stop the production server with Ctrl+C afterward.

By default, results go to `benchmark-results/<timestamp>/`. That directory is ignored by Git. Keep its JSON, exported videos, and failure diagnostics local; do not publish them. The script can be invoked from another working directory because it resolves its repository, dependencies, and default fixture relative to its own location.

## What it measures

The fixed default source is `e2e/fixtures/three-tone-video.mp4`: a generated 12-second, 320×180, 30fps video with successive 440, 880, and 1320 Hz audio sections. Both methods export seconds 2–8 as a 720×1280 MP4, using the editor's default visual settings and no captions.

- **Hybrid:** native AAC support is forced unavailable while Opus remains available. MediaRecorder is removed. The browser must encode AVC/Opus directly and then convert audio to AAC while copying the video packets. The script checks the FFmpeg command and verifies that no recorder was constructed.
- **Compatibility:** the explicit Compatibility recording option uses the browser's actual recording capabilities. Where native MP4 recording is unavailable, FFmpeg converts the recording to H.264/AAC. Recorder use and any conversion command are recorded.
- **First-use:** the first export in a fresh Chromium process and context. This includes lazy module and converter loading during export. The operating system, production server, and other external caches are not reset.
- **Warm:** the second export in the same page. The app still creates a new converter worker for each conversion; this does not measure reuse of a live encoder or worker.

Wall-clock timing starts immediately before Playwright requests the export-button click and ends at the browser's download event. It excludes project import, copying the download to disk, and FFprobe verification. Lightweight API/network tracing is enabled; it does not collect screenshots or DOM snapshots during progress updates.

`results.json` records the source SHA256 and metadata, commit and working-tree status, browser/Node/host information, persisted trim values, timings, file sizes, encoder commands, recorder counts, stream metadata, and validation results. Exported files are checked for H.264/AAC, 720×1280 dimensions, duration, and frame count. Hybrid requires exactly 180 frames at 30fps for the default six-second trim. Compatibility allows a 5% frame-count tolerance, with a minimum tolerance of three frames, because recording follows real-time browser scheduling. Duration tolerance is 80ms for hybrid and 250ms for Compatibility.

Failed validation gives a nonzero exit code while retaining completed outputs. A thrown error or timeout also saves the visible page, screenshot, telemetry, request failures, and a trace before closing Chromium. The download deadline is two minutes. Inspect the saved stream metadata before interpreting timing differences; a fast but invalid output is not a successful benchmark.

Optional arguments use `--name=value` syntax:

| Argument     | Default                                    | Purpose                                                                                                              |
| ------------ | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `--url`      | `http://localhost:3000`                    | Existing application server; use the production URL above for measurements.                                          |
| `--pairs`    | `1`                                        | One to five repetitions, reversing method order on alternate repetitions. Each repetition produces four exports.     |
| `--first`    | `hybrid`                                   | Start with `hybrid` or `compatibility`.                                                                              |
| `--source`   | Generated three-tone fixture               | Local audio/video file, at most 100 MiB. Relative paths resolve from the current working directory.                  |
| `--start`    | `2`                                        | Trim start in seconds.                                                                                               |
| `--duration` | `6`                                        | Trim length, greater than zero and at most 30 seconds.                                                               |
| `--output`   | Repository `benchmark-results/<timestamp>` | Local output directory; relative paths resolve from the current working directory. Keep custom locations out of Git. |

The forced hybrid run requires native AVC and Opus encoding plus source decoding. A browser without that combination will fail this benchmark rather than silently time a fallback. Custom sources must contain both audio and video and cover the requested trim.

## Verified measurement

On 2026-10-06, production commit `084c36354d7aa7f42585fdf0f4b40d13febfd6f6` passed all eight exports with the default source and two alternating repetitions. Its identical source tree was published as [`6a382ac`](https://github.com/zynoxprince/OpenClip/commit/6a382acd0b58afe16195ac31c660018da47dc772). The environment was Linux x64, Node 24.19.0, Chromium 153.0.8010.12, and an AMD EPYC 7763 host exposing five logical CPUs and approximately 17.6 GiB of memory.

| Method        | Median across four exports |          Range | First-use runs   | Warm runs        | Video frames  |
| ------------- | -------------------------: | -------------: | ---------------- | ---------------- | ------------- |
| Hybrid        |                     2.925s |   2.813–3.134s | 2.946s, 3.134s   | 2.903s, 2.813s   | 180 every run |
| Compatibility |                    11.913s | 11.732–12.004s | 11.978s, 11.732s | 11.847s, 12.004s | 179–181       |

Every output contained H.264/AAC at 720×1280 and reported 30fps. Hybrid duration was 6.020 seconds; Compatibility durations were 6.0208–6.0333 seconds. Hybrid commands copied video and converted audio; Compatibility used recording followed by full video/audio conversion. No page errors occurred. The recorded request aborts were source Blob cleanup.

The fixture SHA256 was `a31d7a33598f90702e16ee649c5180eea2f946b02c9ae1040cdd0e323f1a34cf`. Regenerating the fixture with a different FFmpeg build can change its bytes, so compare the source hash in each report.

This small synthetic source and single host do not establish performance for camera footage, long clips, captions, other codecs, or other devices. Four observations per method are a development check, not a statistical performance guarantee. Keep first-use and warm results separate when investigating loading costs; neither represents an empty operating-system cache.

The initial benchmark caught a correctness bug: Compatibility conversion inferred 1000fps and produced about 6000 frames for a six-second clip. The converter now explicitly sets 30fps when re-encoding video. The separate hybrid copy path leaves video packets untouched. The committed Compatibility browser regression checks codec, cadence, duration, and a known decoded-audio transition; the benchmark complements that regression rather than replacing it.
