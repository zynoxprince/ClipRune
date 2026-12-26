# Verify real on-device transcription

`scripts/verify-transcription.mjs` exercises a running ClipRune app with a real local video and the real speech worker. It imports the video, starts recognition, checks worker job ownership and window progress, waits for captions in the editor, and saves a screenshot and JSON report. It does not start a server or call OpenRouter.

Use Node.js 22+, system FFmpeg/ffprobe, and the installed Playwright Chromium browser. Start the current checkout with `npm run dev`, or run `npm run build` followed by `npm run start`. Then, in another terminal:

```sh
node scripts/verify-transcription.mjs \
  --source=/absolute/path/to/a-speech-video.mp4 \
  --url=http://localhost:3000 \
  --expect-text=words-you-expect
```

Choose a recording up to 100 MiB and 20 minutes. `--expect-text` is optional and performs a case-insensitive substring check; recognition errors can legitimately fail it. By default, a recording with no recognized speech fails this verification. Use `--expect-empty=true` for an intentional silence control: it instead requires empty text and segments, no editor captions, a visible no-speech message, and an available retry action. It cannot be combined with `--expect-text`. The source remains in the browser's local project storage within a temporary browser profile; the script does not send media to an external server.

The default is `--model=cohere`. `indic`, `gigaam`, `base` and `tiny` select the other models through the actual dialog, with the language they are made for: Hindi for `indic`, Russian for `gigaam`, and English for the others. `--language=spanish` chooses another one. The script checks that source and fallback requests retain the selection, and that every Hugging Face model request uses the selected repository and one immutable revision.

For an AAC-LC MP4 source supported by the native decoder, add `--require-native=true`. This requires the source request to complete without a Web Audio fallback request or a full PCM transfer from the main thread. It also checks that one bounded waveform arrives before completion and that its duration matches the source's 16 kHz frame count. It does **not** measure total process memory or prove timing accuracy for every container.

```sh
node scripts/verify-transcription.mjs \
  --source=/absolute/path/to/a-55-second-speech-video.mp4 \
  --model=tiny \
  --require-native=true \
  --min-windows=3 \
  --expect-text=Americans
```

Real-speech checks passed against development and production builds using a public-domain JFK recording repeated to 55 seconds, encoded as H.264/AAC at 44.1 kHz stereo. With Whisper Tiny, both native runs produced three processing windows, one waveform, and 26 editor captions without browser errors. Repetition checks that overlapping windows do not discard repeated speech. The source and downloaded model files remain outside the repository; normal CI uses controlled speech-model responses and separate real codec tests.

By default, the app downloads its speech model from Hugging Face as it does during normal use. To repeat a test with Whisper without downloading the model again, provide `--model-cache=/absolute/path/to/model`. This directory must contain the exact files expected by the current app:

```text
config.json
generation_config.json
preprocessor_config.json
tokenizer.json
tokenizer_config.json
onnx/encoder_model_quantized.onnx
onnx/decoder_model_merged_quantized.onnx
```

Cache mode intercepts only the selected model's pinned asset requests and serves these local files. It still runs the real model and browser worker. Supply files matching that model and the revision in `src/lib/speech-models.ts`; Tiny and Base need separate directories. A mismatched model configuration or missing required file fails verification instead of silently downloading a replacement. The report records cache file sizes and SHA-256 hashes for comparison with the published snapshot, but does not independently certify supplied weights. Cached-model elapsed time is not a first-download benchmark.

Reports default to the ignored `benchmark-results/speech-<timestamp>/` directory. Use `--output=/path/to/results` to choose another location. They include source hash and codec metadata, selected model and observed revision, local checkout commit and working-tree state, worker messages, visible captions, browser errors, and elapsed wall time from page navigation through verification. Reports can contain the supplied recording's recognized words and local paths; keep them with your own project artifacts. The first page of editor captions is recorded, while the worker result includes all generated speech segments.

The timeout defaults to 300 seconds; use `--timeout-seconds=600` on a slower device. A nonzero exit code, `failure.png`, and the report's `error` field identify a failed run. Results apply to the selected source, browser, serving build, and model files. Ensure the running server matches the checkout being recorded; the script cannot infer a remote deployment's Git revision.
