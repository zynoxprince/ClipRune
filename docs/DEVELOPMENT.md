# Development notes

ClipRune is a Next.js app without a backend of its own. Two stateless routes forward text to OpenRouter; everything else happens in the browser. This document says where things are, which decisions hold them together, and what has been measured.

## Where things are

| Path                                         | Holds                                                                                                           |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `src/app`                                    | The page, the two routes, and the style tokens for both themes (`globals.css`)                                  |
| `src/components/studio.tsx`                  | The coordinator of the editor: the open project, its history, saving, and what is running                       |
| `src/components/use-*.ts`                    | What the studio delegates: playback, listening, transcribing, polishing, following faces, posts, music, batches |
| `src/components/*-panel.tsx`, `*-dialog.tsx` | One file for each tool and dialog                                                                               |
| `src/lib`                                    | Everything that can be thought about without React, most of it pure functions                                   |
| `src/workers`                                | Listening, speech recognition, faces                                                                            |
| `src/vendor`                                 | A wrapper around FFmpeg.wasm                                                                                    |
| `tests`, `e2e`                               | Unit tests, and tests in a real browser                                                                         |

Good places to start in `src/lib`:

- **What a project is:** `types.ts`, `project-schema.ts` (the only door for files and stored data), `appearance.ts` (settings for all clips or for one).
- **Time:** `cuts.ts` (what is left out of a clip, and what time it is after the cuts), `splice.ts` (the same for frames and samples), `timeline.ts`.
- **Files:** `source-file.ts` finds out what is in a file and writes it anew if moments in it cannot be found exactly; `artwork.ts` is for the cover of a recording.
- **Picture:** `render.ts` with `caption-render.ts`, `overlay-render.ts`, `broll-render.ts`, `wave-render.ts`, `looks.ts`, `motion.ts`, `transitions.ts`, `crop-motion.ts`, `framing.ts`. `picture-area.ts` decides what goes where, `text-sizes.ts` how big text is in which shape.
- **Sound:** see [how sound works](INCREMENTAL-AUDIO.md). **Faces:** see [face framing](FACE-FRAMING.md). **Speech:** see [speech models](SPEECH-MODELS.md).
- **Finding clips:** `local-suggestions.ts` and `sentences.ts` on the device, `analysis.ts` for AI, `finish-clips.ts` for what makes them ready, `highlight-reel.ts`.
- **Export:** `export.ts` chooses a way, `export-webcodecs.ts` encodes, `export-shapes.ts` and `export-bundle.ts` are for batches, `export-folder.ts` writes to the disk.
- **Storage:** `storage.ts` (projects and videos), `broll-store.ts`, `music-store.ts`, `cover-store.ts`, `project-session.ts`, `project-backup.ts`.

## Decisions

**One renderer.** `drawFrame()` draws the preview, thumbnails, covers and every exported frame, and gets nothing but a project, a clip and a time. What people see is what they get, and a new effect only has to be written once.

**Times belong to the source.** Captions, cuts, focus points and pictures are stored in the time of the original video. Trimming, tightening or copying a clip never has to move them. Only the last step, `outputClock()` and `splicedFrameTimes()`, turns source time into the time of the finished video.

**A reel is a clip.** Cuts of two seconds or more divide a clip into moments. So a reel can be edited, tightened, styled and exported like any other clip, and transitions know where to appear.

**Settings are inherited.** A clip only stores what differs from the project. New settings are optional and have no default in the schema, so that an old backup comes back byte for byte.

**Automatic is a value of its own.** Where a card or a sound wave is, and how big a card is, can be `"auto"`. Then it follows from everything else in the frame each time it is drawn, so it is right in every shape and after every change. A number means that somebody decided, and is left alone. Text sizes are the exception: they are percent of the width, and are converted when a shape changes.

**A recording is a video with a picture that never changes.** It has a duration, a width and a height, so nothing needs to know about it that does not care. `audioOnly` only leaves out what makes no sense.

**Exports are deterministic.** Direct export computes the source time of each output frame and draws the last picture at or before it, like a player does. No playback is involved. Unsupported combinations are recognized before encoding starts and fall back to recording; errors after that are shown rather than hidden behind a slow second attempt.

**Files are not kept in memory.** Encoders write pieces of 16 MiB into Blobs, which browsers move to the disk. Archives refer to finished videos instead of copying them. A video is encoded once and written once.

**An export is a snapshot.** It uses the project as it was when it started, for the video, its subtitles, retries and the archive.

**Long work can be stopped, and loses nothing.** Every task has an `AbortSignal`, one end, and ignores answers to a question that is no longer asked. Transcripts are kept up to where they got. AI results are saved as soon as they arrive, and space for them is reserved before the request is paid for.

**One undo step for one intention.** `edit-history.ts` groups a drag or a burst of typing. Forty steps are kept in memory. What was measured (waveform, silences) or paid for (analyses, translations) is not undone.

**A project fits into 20,000,000 bytes.** `project-backup.ts` counts the exact size of the compact JSON with every edit, incrementally. That keeps saving quick and makes sure that a backup can always be written and restored. Video, pictures and music live elsewhere.

**Nothing is claimed that is not true.** Missing music stops an export, missing pictures are named, suggestions are called suggestions, and a tool that cannot work here says why.

## Interface

- Colors are tokens in `:root` of `globals.css`, with a matching list for the dark theme. Unit tests hold both to the contrast of WCAG AA. Never write a color into a component.
- Up to 1000 px the page scrolls as a whole. Up to 760 px it shows one section at a time.
- Messages (toasts) offer to take back what happened without being asked to. Results of exports stay in the footer of their dialog.
- ESLint runs the strict rules of the React compiler: no refs while rendering, no state set directly in effects.

## Browser tests

`npm run test:e2e` starts the app in development mode if it is not running. On GitHub, four machines share these tests and run them against the production build; `E2E_SERVER="npm run start" npm run test:e2e` does the same here after `npm run build`, and is quicker. Tests make their media with FFmpeg, answer AI requests themselves and never load a speech model. Files that the app exports are measured from the outside: frames and colors, the timing of sound to a few milliseconds, loudness, and the structure of MP4 files. Face framing has one test with the real models and drawn faces, all others use a stand-in for its worker.

Run a file with `npx playwright test e2e/timeline.spec.ts --trace off`. Tests that depend on the clock of the machine should wait for a state, not for a time; slow machines have to pass as well.

## Measured

On four virtual cores of a cloud machine, in Chromium without hardware encoding, with generated footage. Take these as an order of magnitude.

| What                                                             | Result                                                           |
| ---------------------------------------------------------------- | ---------------------------------------------------------------- |
| A 16-minute clip in 1080p with grain                             | 979 s, 1.1 GB, 28,650 frames, sound within 0.31 ms of the source |
| A 5-minute clip in 1080p                                         | 255 s, memory of the page level throughout                       |
| Two clips in four shapes each, 720p                              | 50 s                                                             |
| Listening to one hour of video for pauses, waveform and loudness | 64 to 76 s                                                       |
| A clip near the end of a long video                              | 8 s instead of 23 s, since reading starts near it                |
| Even loudness                                                    | −14.1 LUFS for a target of −14                                   |
| Planning a crop for four hours of conversation                   | 4 s                                                              |

## Not verified

- **Paid AI requests.** Routes, requests and answers are tested with controlled responses. No key was available for a live one.
- **Whisper with its real weights since long videos are possible.** Earlier checks with real weights are described in [speech models](SPEECH-MODELS.md); the streaming path was tested with a stand-in model.
- **Safari and Firefox.** Fallbacks for missing features (canvas filters, AAC, streaming decoders, folders) are tested by switching the feature off in Chromium. That is not the same.
- **Real footage of people** for face framing. Drawings test the mechanics, not the quality.

## Ideas for next steps

- A worker for encoding, so that the tab may be hidden while it exports.
- Installing the app, and working offline.
- One person in each half of a split screen, found automatically.
- Chapters, and the speed of a clip.
- Smaller parts for `studio.tsx`.

## Concurrent editing

IndexedDB v4 keeps a revision record for every saved project, including deletion tombstones. A per-tab queue serializes local writes; each mutation compares its expected revision and updates metadata/media plus the new revision in one transaction. Any failure aborts the transaction, including synchronous Blob clone errors. Listing projects never changes the editor session's revision. Opening or explicitly reloading a project adopts the revision read with that snapshot.

A conflict blocks further writes and paid requests from that tab. The editor retains its in-memory edits and completed results for project backup or result archives. Loading the saved version is explicit and clears the conflict only while replacing the editor contents. Project deletion and detached media removal check the version shown when the action was prepared. Autosave drops superseded in-memory snapshots, and navigation waits for source reattachment before flushing the latest metadata and media.
