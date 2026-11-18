# Speech models

ClipRune's default transcription model is **ElevenLabs Scribe v2** (`elevenlabs/scribe-v2` on OpenRouter). It uses the same OpenRouter key as clip suggestions, returns word-level timestamps, and is billed by audio length. **Google Gemini 3.5 Transcribe** (`google/gemini-3.5-transcribe`) is the second cloud option and is good at many languages; it also returns word-level timestamps and diarizes up to eight speakers. Both use the same request format, windowing, retries and 4 hour / 8 GB limits. The browser decodes the video locally and sends 16 kHz mono WAV windows of about two minutes directly to OpenRouter, so the audio leaves the device. Choose on-device Whisper when audio must stay local. ClipRune also offers two multilingual Whisper models. Tiny is the default. Base can recognize some recordings better, but takes longer and uses more memory. Both run on the CPU inside a browser worker; audio stays on the device. Neither model provides reliable word-level timing in this implementation, and both can hallucinate speech over silence or non-speech audio.

| Model        | Model files, approximately | Snapshot                                                                                                        |
| ------------ | -------------------------: | --------------------------------------------------------------------------------------------------------------- |
| Whisper Tiny |                      44 MB | [`ff417702…`](https://huggingface.co/onnx-community/whisper-tiny/tree/ff4177021cc41f7db950912b73ea4fdf7d01d8e7) |
| Whisper Base |                      80 MB | [`1846881b…`](https://huggingface.co/onnx-community/whisper-base/tree/1846881b6b3a3024392c1eea3ad983695bc23925) |

Speech engine files download separately. Model file size is not a memory estimate: decoding, the inference workspace, browser caches, and the surrounding editor also use memory. Choose Tiny on slower devices. Source limits stay at 100 MiB and 20 minutes for either model.

## Selection and recovery

The editor keeps language and model choices in the current tab. Starting transcription captures both once. Closing and reopening the transcript dialog shows the active choices; controls are disabled while that job runs. Compatibility audio preparation retains the same selection.

Progress and cancellation remain available on both transcript tabs and in the editor after closing the dialog. A failure remains visible until dismissed, retried, resolved by importing captions, or cleared by a source/editor change. A delayed error from an old worker cannot replace the current job's state. If captions change while recognition runs, completed speech is downloaded as SRT instead of overwriting the newer edits.

## Loading and reproducibility

`src/lib/speech-models.ts` is the fixed allowlist of model IDs, repositories, revisions, and required asset sizes. Arbitrary model names and URLs are rejected before decoding or downloading. Each job owns a worker, so model allocations cannot survive into a different job through a shared model instance.

Transformers.js 4.3.0 public model, processor, and tokenizer loaders receive the selected immutable revision. Its public remote-path template is also fixed within the dedicated worker: some SDK metadata probes do not forward the loader's revision option. Network verification checks every Hugging Face request, including those probes, for the selected repository and SHA. Browser cache keys therefore include the pinned snapshot. A future model update can require a fresh download even if an older snapshot is cached.

The existing overlapping-window processor and attributed token merger are shared by both models. Changing the model does not alter source-time decoding, clip limits, or caption insertion safeguards.

Leading windows containing only exact digital zero are skipped before feature extraction and inference, while still advancing progress and the original source timeline. Once any nonzero sample appears, all subsequent windows use the normal model path, including later silence. There is no loudness threshold: even an arbitrarily quiet nonzero sample keeps inference enabled. This avoids invented captions for completely zero-valued recordings; it is not voice activity detection and does not prevent hallucinations over background noise. Model files still load before processing.

## Evidence and limits

Matched scratch comparisons used one public-domain JFK recording, its delayed version, five repetitions totaling 55 seconds, and an all-zero control. Both models recognized the single recording correctly. Base handled the repeated recording better in this particular test. Browser WASM and native Node execution produced different Tiny errors; these backend differences are a reason to verify the actual browser flow.

In a fresh-browser, single-thread WASM comparison, mean warm inference for the 55-second repeated input was about 10.45 seconds for Tiny and 20.38 seconds for Base. These measurements exclude model loading and source decoding. They are not a broad accuracy study, multilingual benchmark, or prediction for another device. Both unguarded models emitted the word “you” for the all-zero control; Base is not a silence detector or a timing repair.

The exact-zero guard was then checked with real native AAC decoding and both models. A 55-second silence file decoded to 880,000 exact-zero samples, returned no text or segments, and made no feature or inference calls. In a 66-second fixture with speech delayed to roughly 55 seconds, two leading windows were skipped and the remaining output exactly matched an independently run copy of the captured final PCM window with its source-time offset restored. The models still assigned coarse segment timing around leading silence, identically in that control. Skipping arbitrary later zero windows was rejected because pending overlap tokens can merge repeated phrases across long silent gaps.

Real native app checks also verify each model's captions reach the editor, with one waveform before completion and no fallback. See [the verification script](TRANSCRIPTION-VERIFICATION.md) for source, cache, reporting, and timing details:

```sh
node scripts/verify-transcription.mjs \
  --source=/absolute/path/to/english-speech.mp4 \
  --model=base \
  --require-native=true
```

The models are downloaded from the ONNX community conversions. Original OpenAI Whisper and OpenAI Hugging Face distribution notices are retained separately from the Transformers.js software license; see [third-party notices](../public/licenses/NOTICE.txt). Model weights and test recordings are not committed to the source repository.
