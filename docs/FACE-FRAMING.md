# Face framing

A wide video of people becomes an upright clip by leaving most of the picture out. ClipRune can decide where to look: the crop stays with the people in the picture, and if not everybody fits, it turns to whoever talks. Or it divides the frame between two of them.

All of it runs in the browser. Pictures and faces never leave the device, nothing needs an account or a key, and nobody is recognized: ClipRune knows that there is a face, not whose it is.

## Use it

Four ways lead there, with **Fill frame** and a shape that leaves something out, or with a **Split screen**:

- **Find clips** and **Polish** aim the crop of the clips they work on, unless **Keep people in the picture** is off or somebody aimed that crop by hand.
- **Layout → Follow faces in all clips** does it for every clip at once, also for those that were aimed before. You can go on editing. A line in the clip list and in Layout says how far it is, with a button to stop it.
- **Layout → Suggest face framing** shows a suggestion for the selected clip next to its present framing, and only changes it with **Apply to this clip**.
- **Layout → Split screen → Frame both views** gives each view of the selected clip to one person, right away.
- **A recording with your camera** is aimed by itself when it becomes a project.

Every way ends in ordinary focus points on the clip itself. They can be moved, added and deleted, are saved in the project and its backups, and one step of Undo takes all of them back.

Clips go on following when their layout, shape or zoom changes, and so do the other shapes of a batch export: with more room, more people are shown; with bigger faces, they stay in the middle. This ends for a clip as soon as somebody changes its focus points by hand, or the page is loaded again, because from then on the points are theirs.

What was seen is remembered until the video or the project is closed. A second clip of the same minute, a longer clip or another shape only takes a look at what is new.

## How it decides

1. **Looking.** Five times a second, one picture is read from the video. A small copy of it, and overlapping parts of that copy, are searched for faces at least once a second and after every camera cut. If nobody is there, many smaller parts are searched in full resolution, to find somebody on a stage. In between, only the surroundings of known faces are searched. With more than one face, a second model measures how far each mouth is open.
2. **Camera cuts.** Pictures that differ a lot more from the one before than their neighbors do are examined one by one, to find the first picture of the new shot. The crop jumps exactly there. A fast movement or a fade is no cut.
3. **People.** Faces that stay about where they were belong to one person. The second model is asked about each of them at least once a second: patterns, prints and leaves can look like a face to one model, but hardly ever to both, so a person needs its consent in every seventh look. Somebody who is only there for a moment, or much smaller than the others, is left out.
4. **Room.** If everybody fits into the crop with some room around them, all of them are shown.
5. **Turns.** Otherwise the crop shows whoever talks, judged by how much each mouth moves compared to the others. If the transcript tells voices apart, each voice is matched to the face whose mouth moves with it. Changing costs something, so a short "yes" from somebody else does not turn the camera; it is cheapest where somebody starts to speak, and happens just before that.
6. **Movement.** The camera stands still as long as a face stays about where it is, and follows calmly when it leaves. Preview and export use the same points and the same movement.

If nobody is found for a while, the crop goes back to where it was aimed by hand. A clip that never shows anybody keeps its framing.

### Split screens

- **Two people** get one view each, close enough to see their faces well and to leave the other one out. Whoever sits on the left comes first. If they are too close together for that, they have the frame together, as above.
- **Somebody who is there alone** has all of the frame, for example when the camera cuts to them. Turning away for a moment is not leaving, and the frame is never divided for less than a second and a half.
- **With more than two people**, it is whoever talks and whoever talked before them. Nobody changes sides while they are to be seen.
- **A small camera picture** next to a game, slides or a screen gets one view, and what it is next to the other: the wide one, or the one behind a small view in a corner. Between two halves, the face comes first. That is a face lower than a sixth of the picture, close to its left or right edge, which stays where it is.
- **A recording of a screen and a camera** that was made in ClipRune knows where the camera's picture is. Its view keeps to whoever talks there, the screen stays as it is, and faces on the screen do not count.
- **Captions** sit where both views meet, so that they cover no face, and at their usual place while somebody has all of the frame.
- **A view that is seen alone for a while** has all of the frame, and one that **looks closer** shows less around a face. Both keep to their people in a way of their own. If you aim one of them by hand, it stays where you put it.
- Another shape of the frame, or another room for both views, plans all of this again.

### Switching views

[**Switch views for me**](EDITING-TOOLS.md#views-that-switch-by-themselves) decides which views of a split screen are seen when. For a screen and a camera:

1. **Watching the screen.** Five times a second, the screen is compared with the look before, in 48 by 27 fields. What differs only because a video is never stored exactly does not count.
2. **What is new.** A clock, a cursor that blinks, a mouse pointer that hardly moves, or a film that plays all the time is no news. Text that grows, a menu, a pointer on its way or another slide is.
3. **What each view is worth.** For every moment, each view gets points: a closer look for all that can be read better, but only if it shows nearly everything that happens; the camera for a face that talks while the screen stands still; both for everything else. Missing something costs more than anything can gain.
4. **The best way through the clip.** Changing a view costs something, and more if the one before has only just begun. Out of all possible orders of views, the one with the most points is taken. So a closer look begins before the first letter is written, and nothing flickers.
5. **Rhythm.** After about twelve seconds alone, the camera makes room for a look at both views. Where a sentence begins close by, the view changes with it.

A closer look goes up to 2.4 times as close, or as far as it takes to fill an upright frame, and never so far that it gets blurry. What happens is always kept out from behind the camera in a corner if there is a way, and mostly out from behind captions: not more than a fifth of it. For two people, points go to whoever talks for more than a few seconds, and are lost while somebody says something without being seen.

**A screen without a camera** is watched and shown in the same way, only without a face: [**Zoom in for me**](EDITING-TOOLS.md#recorded-screens). Where a frame is filled and leaves something out anyway, a view can also just go elsewhere without getting closer, and stays there while nothing happens. Nobody looks for faces for that. A picture that hardly ever stands still is no screen, unless somebody has recorded or called it that.

## Limits

- Any video that the browser can decode works, of any length. A clip holds up to 2,000 focus points; very long or hectic clips get a calmer camera to stay below that, and are left alone if even this is too much.
- Views switch by what moves, not by what it means. A closer look can be on the wrong half of two things that happen at once, and somebody who only talks about a part of the screen, without pointing there, gets no closer look at it.
- Mouths tell who talks, not voices. Somebody who chews, laughs or turns away can be taken for the speaker or be missed. Voice labels in the transcript (from Scribe v2 or Gemini 3.5 Transcribe) help.
- Faces that are smaller than about a twentieth of the picture's height are not found, and neither are people who only show the side or the back of their head. Among people who are clearly larger, small ones are not searched for.
- A clip that shows the whole video, by its layout or because it has the same shape without zoom, leaves nothing out, so there is nothing to follow.

Have a look at the result before you post it.

It takes roughly as long as this on a computer with 4 slow cores, for 1080p: a quarter of the playing time for one person or nobody, and two thirds to four fifths of it for two or three. Watching a screen takes another tenth to fifth of it. Computers with more cores look at several parts of long videos at the same time, with up to three workers.

## Models and privacy

The runtime is pinned to `@mediapipe/tasks-vision@0.10.35`. It runs two models from Google's MediaPipe: `blaze_face_short_range` (float16, version 1) finds faces, and `face_landmarker` (float16, version 1) finds the lips in a face. All three are Apache-2.0; [the third-party notices](../public/licenses/NOTICE.txt) name their sources and model cards.

`npm ci` runs `scripts/prepare-assets.mjs`. It copies the runtime from the installed package, downloads the models from the addresses in `src/lib/face-framing-assets.json`, and checks sizes and SHA-256 hashes. `npm run prepare:face-framing` repairs missing files. They end up in `public/face-framing/`, which Git ignores; a fresh installation needs network access for them.

|                                                       |      Bytes |
| ----------------------------------------------------- | ---------: |
| Everything that is prepared, for two kinds of workers | 27,439,440 |
| What one browser loads for faces, once                | 15,464,065 |
| … of which are the two models                         |  3,988,342 |
| What it loads besides to change the background        |    499,714 |

The same runtime also tells people from [what is behind them](EDITING-TOOLS.md#behind-people), with two other models of MediaPipe: `selfie_segmenter` for upright and square pictures, and `selfie_segmenter_landscape` for wide ones (both float16, version 1, Apache-2.0). How that works is in the [development notes](DEVELOPMENT.md#people-and-their-background). Without face framing, it loads 11,975,437 bytes.

A bundler may start a classic worker although a module was asked for, so the worker checks what it is before it chooses a runtime. The app serves all files itself, checks the hash of each model again before using it, and asks no other host for anything.

A worker holds one full-size picture and a few small ones at a time. It closes the video, the models and itself when it is done or called off.

## For developers

| Module                                                                              | What it does                                                      |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `src/workers/face-framing.ts`                                                       | Runs one search and reports each stretch as soon as it is through |
| `src/lib/frame-reader.ts`                                                           | Reads single pictures of a video (Mediabunny, WebCodecs)          |
| `src/lib/face-search.ts`                                                            | Loads the models                                                  |
| `src/lib/face-scan.ts`, `face-tiles.ts`                                             | Decides where to look for faces, and finds camera cuts            |
| `src/lib/face-framing-job.ts`                                                       | Starts, watches, checks and stops a worker                        |
| `src/lib/people.ts`, `sights.ts`                                                    | Remembers what was seen, and divides the rest between workers     |
| `src/lib/face-tracks.ts`, `speaker-framing.ts`, `camera-path.ts`, `face-framing.ts` | Turn faces into focus points; pure functions                      |
| `src/lib/shots.ts`, `lens.ts`, `split-people.ts`                                    | Shots and who counts in them, what a view shows, who shares it    |
| `src/lib/split-view.ts`, `split-panels.ts`                                          | What a split screen shows when and where, for renderer and editor |
| `src/lib/scenes.ts`, `scene-motion.ts`                                              | When both views are seen or only one, and how they change         |
| `src/lib/follow-faces.ts`                                                           | Applies all of it to clips, and again when their layout changes   |
| `src/workers/screen-changes.ts`, `src/lib/screen-changes.ts`                        | Compares pictures of a screen                                     |
| `src/lib/screen.ts`, `screen-news.ts`                                               | Remembers what changed, and tells what of it is news              |
| `src/lib/direct-screen.ts`, `direct-talk.ts`, `best-path.ts`, `view-timing.ts`      | Choose the views; pure functions                                  |
| `src/lib/screen-stage.ts`                                                           | How much of a screen can be seen in each layout, and behind what  |
| `src/lib/direct-views.ts`, `camera-work.ts`                                         | Turns that into changes of views on a clip, and says what it did  |
| `src/lib/screen-recordings.ts`                                                      | Knows recorded screens by their name, and how they are shown      |
| `src/lib/look-job.ts`, `look-worker.ts`                                             | What both workers have in common                                  |

A suggestion belongs to the clip that it was made for. The dialog closes when the video, the clip's length, or its framing changes in the meantime, and late results are ignored. Edits to captions do not matter.

## Verification

Unit tests cover each step with described scenes: people who talk, walk, leave and come back, camera cuts, crowds, four hours of conversation, workers that fail or hang, and what is looked at again. Browser tests steer a stand-in for the worker, and `e2e/face-framing-runtime.spec.ts` runs the real worker and models on a drawn conversation: two faces made of simple shapes, of which the left one talks first and then the right one.

While this was developed, drawn films of 30 to 45 seconds with known speakers measured the choices: whoever talked was in an upright picture for 94 to 100 percent of the time. In split screens of films with two and three people, both halves showed exactly their own person in all of 558 looks. Drawn heads were found when they turned up to 80 degrees to the side, with sunglasses, a mask, a beard, a hand or a microphone in front of them, out of focus and in the dark. In 16 films without anybody (test patterns, noise, windows, a game, charts, a football field from above), nobody was found; three plates with fried eggs for eyes were. Drawn people are easier than real ones, and none of the tests use pictures of real people, so take this as a check of the mechanics rather than a benchmark.

Switching views was tried with a drawn tutorial of 46 seconds, with an editor, a shop and somebody who walks about in front of the camera, also recorded through the app from a (virtual) screen. Every closer look showed what was being written or clicked, in upright and in wide videos. With a drawn conversation of two people, all eight changes came within 0.15 seconds of the moment when the speaker changed.

Zooming into screens was also tried with seven real recordings of terminals, notebooks and other programs, of 10 to 46 seconds, and with the drawn one, in all four shapes and with captions. Over the whole time, everything was a third larger on average. Less than one percent of what happened was outside of the picture, and captions covered about as much of it as without closer looks (12 percent).

To try the real worker on a video of your own:

```sh
node scripts/verify-face-framing.mjs \
  --source=/absolute/path/to/face-video.mp4 \
  --start=2 --end=30 \
  --url=http://localhost:3000
```

It needs FFprobe and Playwright's Chromium. It imports the video into the app, asks for a suggestion, and checks that nothing changes before Apply, that Undo and Redo work, and that no other host is contacted. A JSON report and screenshots go to `benchmark-results/`, which Git ignores; the video is not copied.
