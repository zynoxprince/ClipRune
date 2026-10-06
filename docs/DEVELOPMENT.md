# Development notes

The original repository was empty. This implementation starts with a local-first architecture designed to run on Vercel without a media backend.

## Verified baseline

- Production Next.js build, strict TypeScript, and ESLint.
- 67 unit/API/storage/rendering/export/translation tests.
- Twenty-seven Playwright desktop/mobile/accessibility flows, including real video exports, clip-specific appearance, paused seeking, and backup boundary handling.
- FFprobe inspection: H.264 + AAC MP4, 720 × 1280 and 1080 × 1920. Two-second 720p selection produced approximately 2.03 seconds of media.
- Real browser Whisper test: the public-domain JFK sample was transcribed correctly. The compact ONNX model lacks cross-attention outputs for true word timestamps; readable caption groups use estimated timing within its speech segments.
- OpenRouter analysis and translation routes tested with controlled upstream responses. A live paid generation has not been tested because no user API key was supplied.

## Next work

- Conversion-download cancellation, retry, and hidden-tab interruption are covered. Extend to long sources and additional codecs.
- Transcript pagination, search across pages, jump-to-playhead navigation, and real audio peaks are implemented. Extend transcript-based range editing.
- Make export resilient to backgrounding and stalls; test long clips and varied source codecs.
- Dashboard and clip/transcript panel are extracted. Continue extracting the studio coordinator into smaller state/controllers and panels.
- Caption and framing controls are extracted. Clip-specific styling and mixed-aspect batch exports share the same effective settings as preview.
- Unify backup serialization and the aggregate byte budget: restore currently accepts files up to 20 MB, while large accumulated histories can make an exported backup exceed that limit. Individual editor/import limits now agree with the backup schema, but they do not bound the aggregate serialized size.
- Explore deterministic WebCodecs export, subject tracking, and flexible layouts.
- Do not declare this a complete commercial-editor replacement or claim the requested ten-hour polish period has elapsed.
