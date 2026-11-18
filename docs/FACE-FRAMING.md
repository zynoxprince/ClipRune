# Face framing

ClipRune can suggest crop motion around detected faces in one selected clip. The result is a proposal: analysis does not edit the project. The dialog plays the captured source independently of the editor and compares the original framing with the suggested framing. **Apply to this clip** replaces that clip's focus points through the normal editor history, so Undo, Redo, manual editing, project backups, and exports use the same points.

## Use it

1. Import a local video and select or create a clip.
2. Open **Layout**, choose **Fill frame**, and choose an aspect ratio that crops the source.
3. Select **Suggest face framing**. Loading and analysis can be cancelled by closing the dialog.
4. Review **Original** and **Suggested** with the dialog's play and scrub controls. Read any warnings about missing or multiple faces.
5. Select **Apply to this clip**, or discard the proposal. Apply affects only the selected clip even if the inspector was previously set to All clips.

Changing the source, selected clip, trim, aspect ratio, or existing crop while a proposal is open invalidates it. Unrelated caption edits do not invalidate the geometry. Analysis that finds no usable faces leaves the existing framing intact.

## Supported inputs and behavior

- Ordinary H.264 MP4 with browser-supported native decoding; desktop Chromium has the most verification.
- Source file up to **500 MiB**; selected interval up to **90 seconds**.
- Source and decoded frame area up to **4096 × 2160 pixels**, with neither side above 8192 pixels.
- A bounded MP4 preflight checks metadata and presentation timing before native decoding or model loading. Leading/shortened video edits, ambiguous tracks, fragmented files, and unsupported structures receive an actionable error. Manual framing remains available.
- Two samples per second plus the clip endpoint, at most **181 samples**. Detection receives an image whose longest side is at most 640 pixels.

The first target is the face nearest the current crop center; later targets follow geometric proximity to the previously chosen face. This is not face recognition. With several people, a face may be chosen that is not the intended subject.

## Following the active speaker

When the clip's words carry diarized speaker labels (transcribed with Scribe v2 or Gemini 3.5 Transcribe) and at least two voices speak, analysis switches to speaker mode:

1. The face detector also scans overlapping zoomed tiles of each frame, because the bundled model only sees large faces and each person in a wide shot is small. Tiles are merged by non-maximum suppression.
2. Faces are linked across samples into per-person tracks by position.
3. For each face the worker measures pixel change in the mouth region against the previous sample. Each voice is matched to the face whose mouth moves more than the others while that voice is heard.
4. The crop holds on the last speaker and cuts to the matched face just before each new turn. One-word interjections shorter than 0.8 s are absorbed instead of cutting away.

A voice that cannot be matched to any face is skipped and the framing holds during its turns; close matches produce a warning. The matching uses motion in the mouth area, so a listener who nods, a camera move, or a very small face can fool it. It was verified on a synthetic two-person scene (a real photograph repeated twice, with mouth motion animated to match each voice), not on filmed footage. Always preview before applying. Missing detections hold the most recent focus; no detections produce no proposal.

Small position changes are suppressed and the point list is simplified against the actual smoothstep interpolation used by preview and export. Simplification bounds the difference from the sampled path; it cannot guarantee coverage of motion between samples. Review fast movement, cuts, small faces, profile views, occlusions, and crowded scenes. Points remain editable after Apply.

## Model files and privacy

The runtime is pinned to `@mediapipe/tasks-vision@0.10.35` and the model to MediaPipe's `blaze_face_short_range` float16 version 1. Both are Apache-2.0; attribution is in [the third-party notices](../public/licenses/NOTICE.txt).

`npm ci` runs `scripts/prepare-assets.mjs`. It copies the pinned runtime from the installed package and downloads the public model using the URL in `src/lib/face-framing-assets.json`. The preparation script verifies file sizes and SHA-256 hashes. `npm run prepare:face-framing` repairs missing generated assets. Model and runtime binaries under `public/face-framing/` are ignored by Git; a fresh installation needs network access to prepare them.

Preparation stores both classic-worker and module-worker engine variants: **23,318,123 bytes** in total. The worker loads only its matching variant: **11,842,400 bytes** for classic workers or **11,842,462 bytes** for module workers, including the unbundled Tasks Vision JavaScript and model. Both gzip estimates are about 3.6 MB; actual transferred bytes depend on hosting, caching, and the application's worker bundle. The model itself is 229,746 bytes. These figures exclude the source video and browser memory. The worker detects its actual execution mode because a framework bundler may use a classic bootstrap even when the source requests a module worker.

At runtime, face assets are requested from the application's own origin and the model hash is checked again before inference. Frames and detections stay in the browser worker. Only explicitly applied focus points are saved in the local project; no API key is required.

Decoding reuses one RGBA buffer and one resized analysis image, closes video samples, and releases the decoder and detector at completion. Cancellation settles the UI immediately and terminates the worker after a short cleanup opportunity. These resource bounds are not a bound on whole-browser memory: the source Blob, main editor player, proposal player, decoder, and model all contribute.

## Verification

Unit tests cover crop-coordinate mapping, geometric selection, missing faces, pixel rotation and resizing, continuous simplification error, worker cancellation and message validation, and stale proposal ownership. Browser tests cover explicit Apply, Undo/Redo, persistence, independent preview playback, source/crop invalidation, cancellation, and mobile accessibility using controlled worker responses.

For the real model and worker, use a local MP4 containing a visible face:

```sh
node scripts/verify-face-framing.mjs \
  --source=/absolute/path/to/face-video.mp4 \
  --start=2 --end=10 \
  --url=http://localhost:3000
```

The script requires FFprobe and Playwright Chromium. It imports the source through the app, runs the actual worker, checks that no project mutation occurs before Apply, then verifies Apply and Undo/Redo against IndexedDB. It blocks and records external requests and requires the local model download. A JSON report and screenshots are saved under ignored `benchmark-results/`; the source file is never copied into the repository.

This check establishes the tested flow for the supplied source. It is not a general face-detection quality benchmark, a guarantee of speaker selection, or a performance claim across devices.
