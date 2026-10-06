# Contributing

Use Node 22+, install with `ONNXRUNTIME_NODE_INSTALL=skip npm ci`, and run `npm run dev`.

Before a pull request, run lint, type checking, unit tests, production build, and the affected browser workflows. Do not commit API keys, real user media, generated FFmpeg assets, or browser traces containing private material.

Prefer small modules with pure timeline/transcript helpers. Preview and export must use the same renderer. Validate imported files and model output. Make incomplete features explicit rather than simulating successful work. Keep every expensive AI result recoverable, and never store user API keys in project files.

For media changes, check the exported file with `ffprobe` for codec, dimensions, audio, and duration. For UI changes, test both desktop and a narrow mobile viewport. Add meaningful regression tests for data loss, invalid timing, cancellation, and asynchronous races.

Speech-model integration tests are intentionally separate from normal CI because they download model weights and depend on external services. Keep ordinary tests deterministic and use controlled API responses.
