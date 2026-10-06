# OpenClip

**Big ideas. Small clips.** An open-source, local-first video studio for turning longer recordings into captioned short-form clips.

OpenClip uses your own OpenRouter key for editorial suggestions and caption translation. Video processing, transcription, previews, and exports run in the browser. No account, subscription, watermark, database server, or shared paid API key is required.

> This is an actively developed studio, not a claim of feature parity with every commercial editor. See the limitations below.

![OpenClip studio](docs/assets/studio-home.png)

## What works

- Import local MP4, WebM, and other video formats your browser can decode, up to 500 MB.
- Save projects and source video in IndexedDB; restore edits after refresh. Inspect device storage, request persistent storage, and remove video copies while retaining edits.
- Discover clips with OpenRouter, with duration limits, an editorial focus, titles, rationales, and suggested post hooks.
- Keep an AI notebook with results, model, timestamps, token usage, and provider-reported cost. Restore suggestions without regenerating them.
- Transcribe privately with Whisper Tiny in a browser worker; download the model only when requested.
- Import SRT/VTT or paste text. Edit, search, add, and split captions with precise timing controls. Long transcripts use pages of 50 captions with a jump-to-playhead action.
- Translate captions into 13 languages with review, unchanged timing, batch recovery, and saved originals. Translation uses OpenRouter; voice audio is unchanged.
- Generate a real audio waveform locally, saved with the project (manual decoding: up to 100 MB / 20 minutes). Transcription reuses its decoded audio for the waveform.
- Create and trim clips manually; undo and redo edits.
- Choose caption presets, color, size, and position, including estimated word highlighting. Save reusable channel styles.
- Apply style and layout changes to all clips or just one. Custom clip settings survive backups, undo, and mixed-aspect batch exports.
- Reframe to 9:16, 1:1, 16:9, or 4:5; adjust horizontal or vertical crop focus. Fit the whole source with a solid or blurred background.
- Export captioned **H.264/AAC MP4**, or **WebM** without conversion. Choose 720p or 1080p and download clip-relative SRT/VTT files.
- Queue up to 10 clips for batch export (10 minutes at 720p or 5 minutes at 1080p) and download a ZIP with videos, captions, and a manifest. Completed clips remain downloadable after cancellation.
- Download portable JSON project backups and reattach the original source on another device.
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
3. **Find clips with AI** or create one manually.
4. **Polish** the in/out points, captions, and framing. Choose **All clips** or **This clip** before changing appearance; reset a custom clip with **Use project defaults**.
5. **Export** video and captions. MP4 uses explicit H.264/AAC native capture when available, otherwise it renders and converts the clip locally.

Space toggles playback outside form controls. Left/right arrows seek one second. Keep this tab visible during video export.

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

Core tests cover subtitle parsing/re-timing, AI schema validation, request limits, upstream error handling, project backups, and database migration. Browser tests cover desktop/mobile layout, import, transcript editing, undo/redo, persistence, AI integration with a controlled response, recoverable caption translation, caption presets, batch ZIP export, save failures, background transcription races, and real H.264/AAC video export. Automated accessibility checks cover the dashboard, editor, transcript, and dialogs. CI runs those checks on every push and PR.

The test video is generated locally at test startup from FFmpeg's test pattern and sine sources. No media fixture is uploaded to the repository.

## Architecture

- **Next.js App Router + React + TypeScript** — interface and stateless OpenRouter routes.
- **IndexedDB / idb** — local project metadata and video in separate stores.
- **Transformers.js / Whisper Tiny** — on-demand local speech recognition in a worker.
- **Canvas + Web Audio + MediaRecorder** — one renderer for preview and video export.
- **FFmpeg.wasm** — optional browser MP4 conversion, downloaded from this app on demand.
- **Zod** — validation at API and project-file boundaries.
- **Vitest + Playwright** — logic, API, migration, and browser checks.

No video file passes through Vercel's function body limits. Application backend requests contain text for analysis or translation.

## Current limitations

- Export is real-time capture followed by optional MP4 conversion, not an offline frame-perfect renderer. Keep the tab visible; export stops if the tab is hidden to prevent missing frames. Large exports need substantial memory. Desktop Chromium is the most thoroughly tested browser.
- Speech recognition downloads approximately 100 MB on first use and runs on the CPU. Accuracy varies; review all generated captions. Long recordings may exhaust browser memory. Whisper can hallucinate speech over non-speech audio.
- Pasted plain text, shortened speech segments, and word highlighting use estimated timing. Imported timed captions and speech-model timestamps are preferable.
- Cropping is manually positioned; there is no face tracking, automatic B-roll, dubbing, voice cloning, or eye-contact correction yet.
- AI editorial scores are estimates, not predictions of views. Live model quality and availability depend on your OpenRouter provider.
- Project backup imports are limited to 20 MB. Very large projects or accumulated AI history can exceed that aggregate limit even within individual editing limits; aggregate backup-size enforcement remains to be implemented.
- Local storage can be evicted or cleared. Save backups and keep your original media. No authentication, cloud sync, URL downloading, team collaboration, or social publishing is implemented.
- Analysis is not a durable server job: closing the tab can interrupt the response. Completed results are saved locally; pending history records make interruptions visible.

## Open source

OpenClip's application code is MIT licensed. FFmpeg core is a separately distributed **GPL-2.0-or-later** component. Dependency licenses still apply; see [third-party notices](public/licenses/NOTICE.txt). The repository's visibility is controlled by its owner; adding a license does not make a private GitHub repository public.

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).
