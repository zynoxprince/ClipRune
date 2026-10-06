# OpenClip

**Big ideas. Small clips.** An open-source, local-first video studio for turning longer recordings into captioned short-form clips.

OpenClip uses your own OpenRouter key for editorial suggestions and caption translation. Video processing, transcription, previews, and exports run in the browser. No account, subscription, watermark, database server, or shared paid API key is required.

> This is an actively developed studio, not a claim of feature parity with every commercial editor. See the limitations below.

![OpenClip studio](docs/assets/studio-home.png)

## What works

- Import local MP4, WebM, and other video formats your browser can decode, up to 500 MB.
- Save projects and source video in IndexedDB; restore edits after refresh. Revision checks prevent another tab from silently overwriting a project. A conflict keeps local edits and AI results available for backup before explicitly loading the saved version. Inspect device storage, request persistent storage, and remove video copies while retaining edits.
- Discover clips with OpenRouter, with duration limits, an editorial focus, titles, rationales, and suggested post hooks.
- Keep an AI notebook with results, model, timestamps, token usage, and provider-reported cost. Restore suggestions without regenerating them, download result archives, and delete saved history to free project space.
- Transcribe privately in a browser worker with Whisper Tiny (default) or the larger Whisper Base. Download the selected model only when requested.
- Import SRT/VTT or paste text. Edit, search, add, and split captions with precise timing controls. Long transcripts use pages of 50 captions with a jump-to-playhead action.
- Translate captions into 13 languages with review, unchanged timing, batch recovery, and saved originals. Translation uses OpenRouter; voice audio is unchanged.
- Generate a real audio waveform locally, saved with the project (manual decoding: up to 100 MB / 20 minutes). Transcription reuses its decoded audio for the waveform.
- Create and trim clips manually, or choose **Start** and **End** captions to create a clip from the transcript. Selection spans search results and pages; undo and redo edits.
- Choose caption presets, color, size, and position, including estimated word highlighting. Save reusable channel styles.
- Apply style and layout changes to all clips or just one. Custom clip settings survive backups, undo, and mixed-aspect batch exports.
- Reframe to 9:16, 1:1, 16:9, or 4:5; adjust horizontal or vertical crop focus. Add manual focus points to move smoothly between positions over time, globally or per clip. Fit the whole source with a solid or blurred background.
- Export captioned **H.264/AAC MP4**, or **WebM** without conversion. Automatic export uses direct browser encoding when supported, with compatibility recording as a fallback. Choose 720p or 1080p and download clip-relative SRT/VTT files.
- Queue up to 10 clips for batch export (10 minutes at 720p or 5 minutes at 1080p) and download a ZIP with videos, captions, and a manifest. Completed clips remain downloadable after cancellation.
- Download compact, portable JSON project backups and reattach the original source on another device. Editing, backup creation, and restore share a 20 MB metadata budget; AI requests reserve space for their results before being sent.
- Try a built-in animated sample without an API key or video file.

## Run locally

Use Node.js 22 or newer.

```sh
git clone https://github.com/zynoxprince/OpenClip.git
cd OpenClip
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm run dev
```

Open **http://localhost:3000**. The ONNX flag skips unused native GPU binaries: this application runs inference in the browser. On PowerShell, set `$env:ONNXRUNTIME_NODE_INSTALL="skip"` before `npm ci`.

The install script copies the FFmpeg core into `public/ffmpeg/`. Those generated assets are excluded from Git. If you install with scripts disabled, run `npm run postinstall` before starting or building.

## Deploy on Vercel

1. Import this repository into Vercel.
2. Use the Next.js framework preset and Node.js 22 or later.
3. Keep the install/build commands in `vercel.json`.
4. Deploy. No server-side API key or database configuration is needed.
5. In the app, open **AI settings**, enter your OpenRouter key, and select a JSON-capable text model.

The API key is held in tab memory and cleared on refresh. Only the non-secret model preference is remembered. `/api/analyze` and `/api/translate` forward it to OpenRouter over HTTPS; it is not stored or logged by application code. A user's transcript and editorial focus are sent for analysis; caption text is sent for requested translations; the source video stays local. Hosting operators should avoid logging request authorization headers or bodies.

A local project URL works only in the browser profile where its data is saved. To move to another device, download the project backup and keep the original video. There is no cloud sync or public sharing backend.

## Workflow

1. **Import** your source video.
2. **Add a transcript** using a subtitle file, pasted text, or on-device speech recognition.
3. **Find clips with AI**, create one manually, or use **Start** and **End** beside transcript captions, then **Create clip**. The range includes every caption between the boundaries, including captions hidden by search.
4. **Polish** the in/out points, captions, and framing. Choose **All clips** or **This clip** before changing appearance; reset a custom clip with **Use project defaults**.
5. **Export** video and captions. Leave **Export method** on **Automatic** to use direct encoding when the browser supports the source and output codecs. Choose **Compatibility recording** if a source has trouble with automatic export. MP4 uses H.264/AAC. When direct encoding supports H.264 and Opus but lacks AAC, local FFmpeg converts only the audio and preserves the encoded video. Compatibility recording also uses local conversion when needed.

For a moving crop, open **Layout → Fill frame**, pause at a chosen moment, adjust focus, and select **Add focus point**. At another moment, moving the focus slider adds another point. Select a listed time to revisit it. Points use source-video time, so trimming a clip preserves the same motion; **Clear focus points** holds the current position. These are manually placed points, not automatic subject detection.

Space toggles playback outside form controls. Left/right arrows seek one second. Keep this tab visible during video export.

An open export dialog keeps one snapshot of your video, captions, and framing, including retries and batch subtitle files. If background transcription finishes during export, close and reopen the dialog to export those newer captions. Reattaching source media retains your editing history, clears the old waveform, and keeps the new source metadata through Undo and Redo.

Project backups contain captions, clips, appearance, and saved AI history, but no source video or API key. They use compact JSON with an exact limit of **20,000,000 UTF-8 bytes**. Near that limit, export a backup or individual AI result archives before deleting unneeded history. Result archives are JSON for reading outside OpenClip; use a project backup to restore an editable project.

## Tests

```sh
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
# Install system ffmpeg before running browser tests
npm run test:e2e
```

Core tests cover subtitle parsing/re-timing, transcript range selection, AI schema validation, request limits, upstream error handling, exact backup byte accounting, database migration, and native export cancellation. Browser tests cover desktop/mobile layout, import, transcript editing and clip creation, undo/redo, persistence, AI integration with controlled responses, recoverable caption translation, caption presets, batch ZIP export, save failures, background transcription races, backup-budget enforcement, and real video export. Automated accessibility checks cover the dashboard, editor, transcript, and dialogs. CI runs those checks on every push and PR.

Native export checks disable MediaRecorder to verify the direct path: WebM preserves a nonzero two-second trim, 60 frames at 30 fps, the selected audio tone, and framing; a video-only MP4 contains 30 H.264 frames for a one-second selection. The audio-conversion path produces H.264/AAC, preserves all video packet hashes, and keeps a known audio transition within 30 ms of its expected time. AAC timing fixtures also cover packet gaps, leading silence, shortened MP4 audio presentation, and stereo sample-rate conversion. Separate checks cover converter cancellation/retry and automatic recording fallback when WebCodecs is unavailable. These tests do not establish a performance advantage on every device.

Synthetic test videos are generated locally at test startup from FFmpeg's test pattern and sine sources, including a three-tone audio fixture and a video-only derivative. No media fixture is uploaded to the repository. OpenRouter tests use controlled responses; live paid generation has not been validated.

See the [export benchmark](docs/EXPORT-BENCHMARK.md) for a reproducible production comparison, output validation, and measurements from the development environment.

Use the [real transcription verification script](docs/TRANSCRIPTION-VERIFICATION.md) to check a local speech recording through the browser worker and editor, with optional checks that native incremental decoding was used.

See [speech model choices](docs/SPEECH-MODELS.md) for download sizes, pinned snapshots, recovery behavior, and the limits of the Tiny/Base comparison.

## Architecture

- **Next.js App Router + React + TypeScript** — interface and stateless OpenRouter routes.
- **IndexedDB / idb** — local project metadata and video in separate stores.
- **Transformers.js / Whisper** — on-demand local speech recognition with pinned Tiny/Base model snapshots, processing one overlapping 30-second window at a time. Supported AAC-LC MP4 sources use incremental decoding and continuous filtered resampling in the same worker.
- **Canvas** — one caption and framing renderer for preview and both export methods.
- **Mediabunny + WebCodecs** — direct decoding, trimmed audio, compositing, and encoding when supported; loaded on demand.
- **Web Audio + MediaRecorder** — compatibility recording and fallback for unsupported native codec combinations.
- **FFmpeg.wasm** — optional browser MP4 conversion, downloaded from this app on demand.
- **Zod** — validation at API and project-file boundaries.
- **Vitest + Playwright** — logic, API, migration, and browser checks.

No video file passes through Vercel's function body limits. Application backend requests contain text for analysis or translation.

## Current limitations

- Direct export depends on the browser's source decoders and output encoders; WebCodecs availability alone is insufficient. The tested Linux Chromium build lacks native AAC encoding, so direct MP4 with audio uses native H.264/Opus followed by local audio conversion to AAC. Unsupported codec combinations fall back to compatibility recording. Desktop Chromium is the most thoroughly tested browser.
- Compatibility recording runs in real time and stops if the tab is hidden to prevent missing frames. Direct encoding uses explicit frame timestamps; its speed depends on the source, effects, device, and codecs. Keep the tab visible during export. Direct output is limited to 100 MiB and recording capture to 300 MiB; total memory use can exceed the output size.
- Automatic export preserves packet gaps and supported MP4 audio presentation edits for native AAC-LC mono/stereo sources at reviewed sample rates (8, 16, 44.1, 48, and 96 kHz). The corrected path currently decodes from the beginning to reach a selected range, so late clips can take longer. Compatibility recording and other codec paths can still collapse packet gaps; use a source with continuous audio timestamps for those paths. Multi-part or non-unit-rate MP4 audio edits are rejected by the native AAC path.
- Speech recognition runs on the CPU. First use downloads approximately 44 MB of Tiny model files or 80 MB for Base, plus the speech engine. Base may improve recognition, but takes longer and uses more memory; Tiny is the default. Sources remain limited to 100 MiB and 20 minutes; longer sources need an imported transcript. Supported AAC-LC MP4 sources decode incrementally with bounded PCM chunks, a bounded waveform, and one speech feature window at a time. Compressed source data, model weights, demuxer metadata, and browser allocations still consume memory. Other supported sources use Web Audio preparation, which holds the full decoded audio in memory. Cancellation responds immediately; a fallback preparation waits until any previous native Web Audio decoding finishes. Removing or reattaching the source, or leaving the editor, cancels its transcription. Progress and cancellation stay available on either transcript tab and after closing the dialog. Failures remain visible until dismissed, retried, or resolved. If captions change during transcription, the generated SRT downloads separately and preserves your edits. Accuracy and segment timing vary; review all generated captions. Both models can hallucinate speech over non-speech audio.
- Pasted plain text, shortened speech segments, and word highlighting use estimated timing. Imported timed captions and speech-model timestamps are preferable.
- Cropping is manually positioned; there is no face tracking, automatic B-roll, dubbing, voice cloning, or eye-contact correction yet.
- AI editorial scores are estimates, not predictions of views. Live model quality and availability depend on your OpenRouter provider.
- Project metadata is limited to 20,000,000 bytes of compact JSON. Oversized edits and AI requests without enough reserved result space are blocked before submission. Existing projects from older versions may need history or captions removed before creating a backup; data is never silently truncated.
- Local storage can be evicted or cleared. Save backups and keep your original media. No authentication, cloud sync, URL downloading, team collaboration, or social publishing is implemented.
- Analysis is not a durable server job: closing the tab can interrupt the response. Completed results are saved locally; pending history records make interruptions visible.

## Open source

OpenClip's original application code is MIT licensed. The speech overlap merger adapted from Transformers.js is **Apache-2.0**. Mediabunny is **MPL-2.0**, and FFmpeg core is a separately distributed **GPL-2.0-or-later** component. Dependency licenses still apply; see [third-party notices](public/licenses/NOTICE.txt). The repository's visibility is controlled by its owner; adding a license does not make a private GitHub repository public.

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).
