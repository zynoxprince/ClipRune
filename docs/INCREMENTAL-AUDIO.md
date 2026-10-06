# Incremental audio and source timing

Supported AAC-LC MP4 audio shares one preparation path between on-device speech recognition and Automatic export. Its purpose is to preserve the source timeline while avoiding a complete decoded PCM buffer. It is deliberately narrower than the browser's general media playback support.

## Supported boundary

- AAC-LC in MP4, mono or stereo, at 8, 16, 44.1, 48, or 96 kHz.
- One continuous, normal-speed MP4 audio edit, optionally preceded by an empty edit that represents leading silence. Files without an edit list are also supported when their presentation endpoint is known.
- Speech retains its 100 MiB and 20-minute source limits. Export explicitly supplies its existing larger source limits.
- Other codec/container configurations can use the existing compatibility path during preflight. An unsupported decoder must not bypass a known unsafe or unpreserved MP4 presentation edit. Errors after native decoding begins are terminal for that operation.

Multi-part edits, reordered edits, non-unit playback rates, malformed metadata, and unknown presentation endpoints are rejected. The metadata reader checks track identity and timescales, reads only bounded `moov` metadata, and skips media payloads.

Opus remains outside the native speech path. The reviewed public decoder metadata does not expose every end-padding case, and flushing a decoder at each gap reapplies codec pre-skip. Neither behavior is acceptable as a timing repair.

## Data flow

`native-audio-source.ts` opens a public Mediabunny input, validates MP4 presentation metadata, and pairs encoded packet timing with decoded samples. Some browser decoders collapse packet gaps in their output timestamps. `audio-packet-clock.ts` reconstructs timing from encoded packet timestamps and codec frame geometry while keeping the decoder continuous.

The source emits dense, planar chunks on an integer source-frame timeline. Each chunk contains at most 4,096 frames. Leading silence, packet gaps, and the tail after the audio presentation interval are emitted as bounded zero-filled chunks. Audio outside the selected interval is discarded. Consumers must finish using a chunk before resolving their callback. Each decoded sample is closed, the iterator is released, and the input is disposed on success, cancellation, or failure.

For speech, channels are mixed to mono and `audio-resampler.ts` performs continuous filtered resampling to 16 kHz. It keeps fractional sample timing across chunk boundaries and emits at most 16,000 frames per chunk. The waveform accumulator retains at most 4,096 peaks. The acknowledged `speech-channel.ts` feeds overlapping 30-second windows; model inference applies backpressure to the audio producer. The worker publishes one final waveform before the completed transcript.

For Automatic export, `export-audio-pump.ts` feeds native-rate chunks into an audio encoder. A composable video conversion and the audio producer advance in half-second steps. The caller owns output startup, finalization, and cancellation. When the browser lacks native AAC encoding, the existing H.264/Opus intermediate is converted to AAC without re-encoding its video packets.

Selected audio ranges currently decode from the beginning of the source. This preserves codec priming and correspondence between packets and samples, but a late clip can take longer to prepare. A future seek optimization must demonstrate equivalent PCM, packet-gap handling, and priming before replacing this behavior.

## Memory and cancellation

The PCM pipeline, waveform, pending speech tokens, and model feature windows have explicit bounds. This does not bound the entire browser process. Compressed source blobs, demuxer metadata and caches, codec allocations, model weights, and inference workspaces also consume memory.

An exploratory one-hour compressed AAC probe processed decoding, resampling, and window consumption without speech inference. It kept the same maximum live sample count as a one-minute probe; process memory did not grow in proportion to decoded duration. Those measurements are evidence for the pipeline design, not a guarantee for arbitrary sources or a reason to raise the app's speech limits. Long real-model runs and additional browser implementations still need evaluation.

The worker has one job ID and one terminal transition. Cancellation terminates the worker; stale messages cannot update another source or editor session. Compatibility Web Audio work cannot always be interrupted internally, so its per-tab queue retains ownership until native cleanup finishes even after the caller has received cancellation.

## Verification

Run the focused deterministic tests with:

```sh
npx vitest run \
  tests/mp4-presentation.test.ts \
  tests/audio-packet-clock.test.ts \
  tests/native-audio-source.test.ts \
  tests/audio-resampler.test.ts \
  tests/speech-channel.test.ts \
  tests/transcribe-worker.test.ts \
  tests/export-audio-pump.test.ts
```

`e2e/audio-timing.spec.ts` generates synthetic sources locally and checks real browser exports against known silent intervals, presentation endpoints, stereo channels, output frame counts, conversion packet hashes, and cancellation/retry. The fixtures and output media are ignored by Git. Existing export tests continue to cover ordinary trims, framing, fallback, and conversion failures.

The [real speech verification script](TRANSCRIPTION-VERIFICATION.md) runs the actual model through the app with a local recording. Model segment boundaries can include surrounding silence even when audio timing is correct. Compare decoded audio independently before interpreting a recognition boundary as a decoder defect.
