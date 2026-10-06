# Development notes

The original repository was empty. This implementation starts with a local-first architecture designed to run on Vercel without a media backend.

## Verified baseline

- Strict TypeScript, ESLint, formatting, and 162 unit/API/storage tests pass. All 50 browser workflows passed across the full 48-test regression and two new export regressions. The production build passed before the final cadence and video-coverage fixes; their production verification remains next.
- Unit/API/storage/rendering/export/translation checks include transcript range resolution, compact JSON byte accounting, and native export cancellation, stalled encoders, missing audio tracks, and output-size bounds.
- Playwright desktop/mobile/accessibility flows include real video exports, clip-specific appearance, paused seeking, transcript clip creation across search and pagination, and backup-budget handling.
- Compatibility export FFprobe inspection: H.264 + AAC MP4, 720 × 1280 and 1080 × 1920. A two-second 720p selection produced approximately 2.03 seconds of media.
- Direct WebM export, with MediaRecorder disabled: a 4.25–6.25-second selection produced 60 VP9 frames at 30 fps, 720 × 1280, approximately two seconds of media, the expected 880 Hz Opus audio, and the selected solid fit background. Direct video-only MP4 produced 30 H.264 frames for a one-second selection with both MediaRecorder and AudioEncoder disabled. Automatic fallback was also verified with VideoEncoder disabled. All three browser checks passed; they are correctness checks, not performance benchmarks.
- Hybrid MP4 preserves every encoded H.264 video packet while converting Opus audio to AAC. The one-second browser fixture produced 30 frames and a known audio transition at 0.50654 seconds against an expected 0.5 seconds. Cancellation and retry passed.
- A six-second production benchmark exposed compatibility conversion inferring 1,000 fps and duplicating thousands of frames. Full video conversion now explicitly outputs 30 fps; audio-only conversion leaves video untouched. The tracked compatibility regression verifies H.264/AAC, 30 fps, frame count, duration, and a known trimmed audio transition. The benchmark will be rerun after rebuilding.
- Real browser Whisper test: the public-domain JFK sample was transcribed correctly. The compact ONNX model lacks cross-attention outputs for true word timestamps; readable caption groups use estimated timing within its speech segments.
- OpenRouter analysis and translation routes tested with controlled upstream responses. A live paid generation has not been tested because no user API key was supplied.

## Current implementation

- Transcript **Start** and **End** controls select cue IDs against the full chronological transcript. The selection survives filtering and pagination, normalizes reversed boundaries, and is invalidated when an endpoint is deleted. Clip creation uses the normal editor update path and supports undo.
- `project-backup.ts` owns compact backup serialization and the exact 20,000,000-byte UTF-8 budget. Immutable subtree byte counts avoid serializing full histories on each edit; backup downloads verify the actual serialized output. The same budget applies to accepted edits and restore. Oversized legacy projects can be reduced without losing data silently.
- Analysis reserves result space before its request; translation reserves space before each paid batch. Reservations also constrain concurrent edits. Analysis and translation histories support JSON result archives and confirmed deletion. These archives can be read outside OpenClip; they are not project backup files.
- Automatic video export lazily loads Mediabunny 1.61.3 and checks source decoding plus the requested encoding combination. It uses the shared Canvas renderer with source-relative caption timing, explicit 30 fps output, and transcoded trimmed audio. The required primary audio track must survive preflight. Unsupported cases use the existing recording path; runtime errors remain visible so the user can choose compatibility recording.
- Native preflight checks the first and last video packet timestamps without decoding the whole source. Selections outside that coverage use recording so captions still update over a held final video frame when audio is longer than video. A real export regression verifies the late caption pixels.
- Direct WebM uses VP9 or VP8 with Opus; direct MP4 prefers AVC/AAC. If native AAC is unavailable but AVC/Opus works, it encodes an intermediate MP4 and converts only audio with FFmpeg (`-c:v copy -c:a aac`). Unsupported native combinations use compatibility recording. No AAC polyfill is installed. The animated demo also uses compatibility recording.
- The MP4 converter has a 60-second load deadline and a two-minute conversion deadline, observes cancellation throughout loading/input/output work, and terminates its worker during cleanup. Converted output is checked for binary content, emptiness, and the applicable output-size cap before creating the download.
- Local audio preparation rejects sources over 100 MiB or 20 minutes before reading when metadata is available, then validates the decoded duration again. A shared per-tab queue holds native work until decoding, rendering, and cleanup finish even after caller cancellation, preventing overlapping allocations on restart. Transcription workers are tied to the active editor, source, and run; completed captions only replace the original cue array. Superseded captions are offered as an SRT download. Subtitle file reads also ignore stale selections and closed dialogs.
- Direct export has a 100 MiB output limit, a 20-second stall watchdog, and a source-frame size bound. Buffer allocation and finalization can use substantially more memory than the output file. Cancellation suppresses late downloads and releases available resources; immediate interruption of native finalization would require a worker that can be terminated.
- Browser fixtures are synthetic and generated locally by FFmpeg, including a 12-second video with successive 440/880/1320 Hz segments and a silent derivative. The generated videos remain ignored by Git. No user media or paid OpenRouter call is needed for these checks.

## Next work

- Conversion-download cancellation, retry, hidden-tab recording interruption, native preflight fallback, and direct trimmed exports are covered. Extend to long sources, variable frame rates, rotated/HDR inputs, additional codecs, and browsers beyond Chromium.
- Benchmark direct and compatibility export with fixed sources and resolutions before making speed claims. Consider a dedicated worker and streaming output to reduce finalization cancellation and memory limits.
- Transcript range clipping, pagination, search across pages, jump-to-playhead navigation, and real audio peaks are implemented. Continue testing editing behavior with long transcripts and overlapping cues.
- Dashboard and clip/transcript panel are extracted. Continue extracting the studio coordinator into smaller state/controllers and panels.
- Caption and framing controls are extracted. Clip-specific styling and mixed-aspect batch exports share the same effective settings as preview.
- The shared backup byte budget and generation reservations are implemented. Expand recovery checks for storage quota failures and large legacy histories.
- Explore subject tracking and additional layouts after validating the existing export paths across more devices.
- Do not declare this a complete commercial-editor replacement or claim the requested ten-hour polish period has elapsed.

## Concurrent editing

IndexedDB v4 keeps a revision record for every saved project, including deletion tombstones. A per-tab queue serializes local writes; each mutation compares its expected revision and updates metadata/media plus the new revision in one transaction. Any failure aborts the transaction, including synchronous Blob clone errors. Listing projects never changes the editor session's revision. Opening or explicitly reloading a project adopts the revision read with that snapshot.

A conflict blocks further writes and paid requests from that tab. The editor retains its in-memory edits and completed results for project backup or result archives. Loading the saved version is explicit and clears the conflict only while replacing the editor contents. Project deletion and detached media removal check the version shown when the action was prepared. Autosave drops superseded in-memory snapshots, and navigation waits for source reattachment before flushing the latest metadata and media.
