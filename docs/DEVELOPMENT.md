# Development notes

ClipRune is a Next.js app without a backend of its own. Two stateless routes forward text to OpenRouter; everything else happens in the browser. This document says where things are, which decisions hold them together, and what has been measured.

## Where things are

| Path                                         | Holds                                                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app`                                    | The page, the two routes, and the style tokens for both themes (`globals.css`)                                                              |
| `src/components/studio.tsx`                  | The coordinator of the editor: the open project, its history, saving, and what is running                                                   |
| `src/components/use-*.ts`                    | What the studio delegates: playback, listening, transcribing, polishing, following faces, posts, sound, batches                             |
| `src/components/*-panel.tsx`, `*-dialog.tsx` | One file for each tool and dialog                                                                                                           |
| `src/components/menu.tsx`, `section.tsx`     | What keeps the editor calm, see [below](#interface)                                                                                         |
| `src/lib`                                    | Everything that can be thought about without React, most of it pure functions                                                               |
| `src/workers`                                | Listening, speech recognition, faces, people and their background, what happens on a screen, a screen with a camera, and the service worker |
| `src/vendor`                                 | A wrapper around FFmpeg.wasm                                                                                                                |
| `tests`, `e2e`                               | Unit tests, and tests in a real browser                                                                                                     |

Good places to start in `src/lib`:

- **What a project is:** `types.ts`, `project-schema.ts` (the only door for files and stored data), `appearance.ts` (settings for all clips or for one).
- **Time:** `cuts.ts` (what is left out of a clip, how fast it plays, and what time that makes it in the finished clip), `splice.ts` (the same for frames and samples), `timeline.ts`.
- **Recording:** `recording-session.ts` leads from choosing a camera to a finished recording, `capture.ts` opens devices, `recording-store.ts` keeps every piece, `side-by-side.ts` puts a screen next to a camera, and `recorded-project.ts` decides how the project begins.
- **Voice-over:** `voice-session.ts` leads from a microphone to takes, `take-sound.ts` finds out what is in them, and `voice-takes.ts` puts them on a clip. `overdub.ts` mixes them into the sound of the source, and `talked-over.ts` knows what that means for the project.
- **Separate recordings:** `separate-session.ts` leads from files to places in the video, with `read-sound.ts` for any format and `match-sounds.ts` for the worker that compares them. `sound-fit.ts` finds the places, from the marks of `sound-marks.ts` and the waves of `wave-fit.ts`. `heard-instead.ts` puts them into the sound of the source, for the dialog (`separate-preview.ts`) and for the new file (`separate-source.ts`). `added-sound.ts` knows everything that is only in files which ClipRune has made.
- **Files:** `source-file.ts` leads from any file to one that a project can use. `playable.ts` finds out what this browser can show and play of it. If moments in it cannot be found exactly, `indexed-file.ts` gives it an index. For MP3 files, `mp3-index.ts` puts a table of all their frames in front of the bytes that are there; `mp3-frames.ts` finds these, and leaves out what differs from most of the file, such as an advertisement. `mp4-edits.ts` tells whether somebody has cut something out of a movie that is still in its file. If something cannot be played, `convert-source.ts` makes another file: `source-facts.ts` reads what FFmpeg says about the old one, `convert-commands.ts` has the commands, `converter.ts` runs them with files of any size, and `raw-encoder.ts` hands pictures from FFmpeg to the encoders of the browser. `decode-audio.ts` does the same for music and other short sounds, `film-file.ts` for videos over a clip, and `dropped-file.ts` knows which endings belong to what. `artwork.ts` is for the cover of a recording.
- **Several videos:** `parts.ts` knows where each of them begins, `join-sources.ts` makes one file of them, and `join-plan.ts` decides what has to be encoded for that. When they change places, `moves.ts` says where every moment is now, and `rearrange.ts` takes a project there. `excerpts.ts` is for listening to only some of them, and `said.ts` for what is known about each.
- **Picture:** `render.ts` with `caption-render.ts`, `overlay-render.ts`, `text-render.ts`, `broll-render.ts`, `wave-render.ts`, `looks.ts`, `motion.ts`, `transitions.ts`, `crop-motion.ts`, `framing.ts`. `picture-area.ts` decides what goes where, `text-sizes.ts` how big text is in which shape, and `caption-layout.ts` where its rows end; `word-pieces.ts` finds the words and phrases of scripts without spaces. `text-overlays.ts` and `cutaways.ts` move texts and pictures in time. `views.ts` says what is seen of a video at any moment, in every layout: `scenes.ts` knows when that changes, `own-view.ts` what a closer look shows, `scene-motion.ts` how views glide, and `reframe.ts` what dragging and zooming do to them. For split screens, `split-panels.ts` divides the frame and `split-view.ts` fills it.
- **People and their background:** see [below](#people-and-their-background). `behind-people.ts` knows what is wanted at which moment, `cutout.ts` asks the worker, `cutout-render.ts` puts everything together.
- **B-roll:** `cutaways.ts` knows when something covers the video, and which moment of another video that is; `broll-store.ts` keeps the files, and what is needed of them in memory. `film-player.ts` lets videos play along, `exact-films.ts` reads them picture by picture, and `film-sound.ts` reads what is heard of them.
- **Sound:** see [how sound works](INCREMENTAL-AUDIO.md); `clip-sounds.ts` decides which effects a clip has, `sound-edits.ts` moves them, and `synthesizer.ts` makes them. `bleeps.ts` knows which words nobody should hear or read, with the lists in `swear-words.ts`; `bleep-times.ts` knows when they are said. **Faces:** see [face framing](FACE-FRAMING.md). **Speech:** see [speech models](SPEECH-MODELS.md); `speakers.ts` knows who says what, and what they are called; `follow-script.ts` finds out where a script was read, `names.ts` where a name was misheard, and `correct-captions.ts` writes what they have found into captions; `noticed-correction.ts` learns from what somebody corrects by hand. **Languages:** `spoken-language.ts` tells which one is spoken, `hesitations.ts` which sounds are no words in it, `idiom.ts` what its words are good for (with a list for each language in `idioms/`), and `calendar.ts` how its days and months are called; `hinglish.ts` writes Hindi with Latin letters by rules and by the list in `hindi-spellings.ts`, `latin-captions.ts` does that to a project, and `hindi.ts` knows which spellings are the same word.
- **Translations:** `caption-languages.ts` knows what a caption says in which language, and `languages.ts` which ones there are. `translate-captions.ts` puts captions together to whole sentences and `share-out.ts` divides what comes back; `device-translator.ts` asks the browser, `translation-run.ts` a model, and `pasted-translation.ts` reads what somebody pastes. `cut-translations.ts` decides what is left of a translation when words are cut. `clip-languages.ts` does the same for what is written on clips: `clipIn` is a clip in one of its languages, and `withWords` writes in it. `translate-clips.ts` makes lines of titles, texts and posts that any translator can take like captions, and puts back what comes.
- **Finding clips:** `local-suggestions.ts` and `sentences.ts` on the device, `topic-tags.ts` for hashtags (with `vocabulary.ts`, which counts what is said how often), `emphasis.ts` for key words and emoji, `social-post.ts` for drafts, `analysis.ts` for AI, `finish-clips.ts` for what makes them ready, `highlight-reel.ts`.
- **Chapters:** `chapters.ts` has everything that can be done with them, from pasted lists to the times in a clip. `topic-shifts.ts` divides a talk by its words, `chapter-titles.ts` says what a part of it is about, and `find-chapters.ts` puts both together with questions, announcements and hellos; `write-chapters.ts` asks a model. `chapter-texts.ts` writes them on the picture. `file-chapters.ts` reads and writes them in files, with `mp3-chapters.ts`, `mp4-chapters.ts` and `mp4-boxes.ts`.
- **Export:** `export.ts` chooses a way, `export-webcodecs.ts` encodes, `record-clip.ts` records in real time, `export-sound.ts` and `sound-file.ts` make files with only the sound, `export-shapes.ts` and `export-bundle.ts` are for batches, `export-folder.ts` writes to the disk.
- **Working offline:** `offline-store.ts` (what is kept), `offline-copy.ts` (how it gets there), `offline-answers.ts` (what the service worker does with it), `shared-file.ts`, `install-app.ts`.
- **Storage:** `storage.ts` (projects and videos), `broll-store.ts`, `music-store.ts`, `cover-store.ts`, `project-session.ts`, `project-backup.ts`.

## Decisions

**One renderer.** `drawFrame()` draws the preview, thumbnails, covers and every exported frame, and gets nothing but a project, a clip and a time. What people see is what they get, and a new effect only has to be written once.

**Times belong to the source.** Captions, cuts, focus points and pictures are stored in the time of the original video. Trimming, tightening or copying a clip never has to move them. Only the last step, `outputClock()` and `splicedFrameTimes()`, turns source time into the time of the finished video. What is measured in seconds for a viewer (fades, entrances, transitions, breaks in the music) is multiplied or divided by the speed of the clip, so that it looks and sounds the same at any speed.

**Chapters belong to the video, and clips only borrow them.** A project has one list, in the time of the source. What a clip shows of it (`chaptersIn()`) follows from its edges, cuts and speed each time it is needed, so no times can be out of date but those that somebody has copied. Whoever finds them has to put up with what is said: a talk turns to something else where other words are repeated than before, more than chance would have it. How a sentence begins only moves such a place, or makes it more likely. Titles are taken from what was said; apart from "Intro" and "Outro", ClipRune adds nothing.

**A failure to write chapters never costs a file.** They are put into finished MP3 and M4A files, a few kilobytes in front of sound that nobody touches or copies into memory. M4A files get them twice, because programs look in two places: a track of text, and a list. If anything about a file is not as expected, it stays as it is.

**Who talks belongs to the recording.** Captions and words carry the number of a person, and the project what that person is called (`speakers`). New captions for the same recording get their people from the old ones by time (`replaceCaptions()`), so nobody has to be named twice. A person who was told apart by mistake is joined with one step, and their voice never leaves the browser for it.

**A translation belongs to its caption, not to the project.** `Cue.translated` has the text of a caption in other languages, next to what was said. So it goes along when captions are cut, divided, joined or moved to another place of a video, without anybody having to match two lists. What is seen (`captionLanguage`, `captionSecond`) is a setting like any other, for all clips or for one. Words have times only in the language they were said in: `caption-words.ts` spreads a translation evenly, and nothing that needs to know when a word is said may ask a translation. Saved answers of AI models (`translations`) are only a store; what they say is copied into the captions. In the same way, `Clip.translated` has the title, texts and post of a clip in other languages, texts by their ids. Only words are there: a text has one place, look and time in all of them.

**A script corrects spelling, not speech.** Captions show what was said. So a script only decides how to write words that sound like its own; it adds nothing, and everything else is a question. After transcribing, what was heard and what the script makes of it are two steps, so one Undo brings back the first.

**A name is changed without asking only where nothing else can be meant.** Whoever finds a wrong name in a finished video would rather have been asked. So everything that is only alike is a question, and so is an ordinary word, even if it was a name before.

**A text belongs to its clip.** Pictures cover a moment of the video and are shared by all clips that show it. Words are different: they are written for one clip. They have times of the source all the same. When a clip gets another edge, only those move along that began or ended with it (`followEdges()`). Pictures that stand still, such as previews at rest, covers and thumbnails, show texts complete, without their entrance.

**Only the start of a view is stored.** A scene holds until the next one, so there are never gaps or overlaps to repair, and zooming in while a clip plays adds a single time. Split screens have scenes of their own (`splitScenes`), because one of theirs can show only the second view. All other layouts share `cropScenes`, so a closer look stays when somebody tries another layout. A scene without a view looks as usual. Settings that it leaves out follow from the rest of the layout, so it is right in every shape. Pictures at rest show a view the way it ends up, and only playing and exporting let it glide.

**What was planned is planned again, what was chosen stays.** Focus points and views that ClipRune made for a clip look like any others. Only `planned-tracks.ts` remembers, for as long as the page is open, which ones nobody has touched. These are made anew for another layout or another shape in a batch, and when a transcript arrives, whose captions could cover what happens. One change by hand, and all of them belong to that person.

**A recorded screen has to be known as one.** Closer looks by themselves are right for a screen, and wrong for a person or a film. So nothing guesses it from the picture: `screenOnly` is set for what was recorded here, for files that are called like a recorded screen, and when somebody asks for closer looks and there is something to look closer at. Only then do **Find clips** and **Polish** zoom without being asked.

**A reel is a clip.** Cuts of two seconds or more divide a clip into moments. So a reel can be edited, tightened, styled and exported like any other clip, and transitions know where to appear.

**Settings are inherited.** A clip only stores what differs from the project. New settings are optional and have no default in the schema, so that an old backup comes back byte for byte.

**Automatic is a value of its own.** Where a card or a sound wave is, and how big a card is, can be `"auto"`. Then it follows from everything else in the frame each time it is drawn, so it is right in every shape and after every change. A number means that somebody decided, and is left alone. Text sizes are the exception: they are percent of the width, and are converted when a shape changes.

**A recording is a video with a picture that never changes.** It has a duration, a width and a height, so nothing needs to know about it that does not care. `audioOnly` only leaves out what makes no sense.

**A screen and a camera are one video with two pictures.** Two files would have to stay in step through every seek, cut and export. In one file they cannot drift apart, and everything that takes a video works. The project only remembers where the camera begins (`cameraAt`), and `pictures.ts` has the rule for it: focus positions from 0 to 50 belong to the screen, from 50 to 100 to the camera, and no crop shows a piece of both. The screen keeps its own shape, so nothing of it is cut off or framed in black.

**Several videos become one, too.** A list of sources would have to be carried through every seek, caption, search and export, for the same reasons. So `join-sources.ts` writes one file when they are imported, and the project only remembers where each part begins (`parts`). Pictures are copied without being encoded if every file has the same decoder settings, if it starts with a complete picture, and if none of its pictures come after its end; players cope with all of that at the ends of a file, but not in the middle. Sound is always written anew, with 4 ms of fading at both ends of a part, because two encoders never meet without a click. A part begins at a whole millisecond, its first picture 0.2 ms earlier, and it ends one millisecond before the next: whatever a file makes of these times, nobody who stops at the end of one sees the next.

**Moments move, not things.** When videos come, go or change places, their file is written anew, and everything in the project has a time in the old one. `moves.ts` describes the change once: which stretch of the old file is where in the new one. Everything else follows from that, in both directions. A caption goes where its middle is. A clip that is still in one piece is only shifted; any other begins and ends with what it shows, and what has come in between becomes a cut. Tracks such as focus points get a point where they are taken apart, so a crop never slides from one video into the next. Undo keeps the old file, up to 2 GB, and the way back, on which results travel that were paid for in the meantime.

**Adding a video costs what the video costs.** The frame of a project stays what it is, so its pictures can be copied. If a new video is different and this browser has written the others, it can do the same again, and only the new one is encoded. Nobody can know that beforehand, so a fifth of a second is tried first. If the result has other decoder settings, as next to the files of a camera, all of them are encoded anew.

**What is known is known for each video.** One can have words with exact times next to one without captions and one in which nobody talks. So no tool asks whether a project has words, but whether that part of it does (`said.ts`). Otherwise a video that nobody has listened to yet would look like one long pause, and be cut out. When only some videos are transcribed, `excerpts.ts` puts them right after each other and takes the answers back to where they belong. The voices of known people are looked up in the other videos first (`known-voices.ts`), on the device and without another paid request.

**A voice-over becomes a part of the video.** A second track of sound would have to come along through every seek, cut, caption, reel and export, for the same reasons as a second video. Mixed into the source, it works with everything at once, and the picture is only copied. The price is that its balance is final: before that, the dialog plays it, and afterwards there is Undo. Nobody else has that file. So the project knows about it (`voiceOver`), says so when another one is attached, and **Device storage** can save it.

**A separate recording becomes a part of it as well,** for the same reasons. It is only told apart in one respect: where it belongs is found, not chosen. Whoever trusts that does not listen to all of it again, so a wrong place is worse than none. Everything in `sound-fit.ts` leans to that side, and what remains open is for people, who can place it themselves.

**A video over the video stays a file of its own.** Nothing else depends on it: it has no captions, no cuts and no clips, and all that anybody asks of it is a picture for a moment, and perhaps its sound. That moment is counted in seconds of the finished clip (`filmTime()`), so neither a cut nor the speed of the clip makes it jump. Direct exports read exactly the pictures that they need. In the preview and in recorded exports, a silent player goes along with the clip. It plays a little faster or slower until it is in time, and only jumps if it is far off. Its sound comes from the mix, like an effect, so it is the same in every export, and a player that is late does not pull it along. No more than two of them are open, because phones allow only a few. While something plays, nothing waits for them: if a picture is late, the one before stays.

**What nobody has written down yet is known, too.** A voice-over has no captions, in the middle of a video that has them. Without a word about it, tools would take it for a pause and cut it out. `unwritten` says where it is, so it is treated like a video without captions (`said.ts`), and new ones are made for nothing but it.

**A recording is safe before it is finished.** It cannot be made again, so each piece of two seconds goes to the disk at once, with a lock that ends with the tab. Whatever has pieces but no lock was left behind by a crash. A recording is only removed when a project has been saved with it, or when somebody says so.

**Sound effects are made here, not collected.** Libraries of recordings come with licenses that differ from sound to sound, and with megabytes to download before the first one is heard. Calculated ones have neither, work offline from the start, and are the same in the preview and in every export. The price is that applause is an impression of applause and not a hall full of people. Whoever needs a real one can add a file.

**What a list finds is not stored.** Only decisions of people are: this word as well, not that one, this one a little longer. The rest follows from the captions each time, so it is right after a correction, a cut or another list. A decision is about a moment of the recording and counts in all clips. If that moment is only an estimate, the decision remembers its words and looks for them again.

**Real words stay where they are only seen by whoever edits.** Whatever leaves ClipRune for an audience has the stars: the picture, subtitle files, titles and posts. The transcript and its download keep what was said.

**Noise is removed by arithmetic, not by a neural network.** A trained model may take more out of a noisy room, but it is a download with a license of its own, and nobody can say what it takes for noise: laughter, a cough, music. The filter in `noise-remover.js` is one file of 17 KB that runs in exports and in the audio thread of the preview. Browsers load it there as it is, so it has to be plain JavaScript without imports. Its types come from comments.

**Exports are deterministic.** Direct export computes the source time of each output frame and draws the last picture at or before it, like a player does. No playback is involved. Unsupported combinations are recognized before encoding starts and fall back to recording; errors after that are shown rather than hidden behind a slow second attempt.

**Words are judged in their own language.** "Um" is a pause in English and a word in German, "mai" is "in" in Hindi and "May" in French. So nothing asks for a word alone, but for a word where certain languages are spoken. Which ones these are follows from the words around it. If a few of them tell nothing, English is only a guess, and nothing is cut out because of a guess. A language without a list gets less, but nothing wrong: no pattern of another one is tried on it.

**A file is what a browser can do with it.** Names and lists of formats don't tell whether somebody will see and hear a file: browsers play a film without its sound and say nothing, and the same film has a picture on one computer and none on the next. So `lookAt()` asks a player what it sees, and tries to decode the sound. Only a file with nothing missing is kept as it is; for all others there are three ways, from the quickest on: to copy the picture, with its sound or a new one; to let FFmpeg read the file and the browser write it, which takes half the time or less; and to let FFmpeg do everything. What comes out is looked at in the same way before anybody gets it.

**What was cut out stays out.** Some programs cut a movie by only writing down which parts of it are played. Players keep to this list, but whoever reads the packets of the file finds everything else, too, and mediabunny only knows the first part. Here, a movie may begin later than its tracks, and end before they do. If anything else is left out, FFmpeg makes a file of what is played. From such a movie, no packets are moved, and no pictures are copied, as a copy goes on until a whole group of pictures is over.

**Waiting never costs an edit.** A file is read and converted first, while everything else is saved as always. Only then is it put into the project, which takes a moment in which nobody can leave. `use-preparing.ts` shows how far such work is where somebody has asked for it, and `use-closing.tsx` asks once before a dialog is closed that would end it.

**Files are not kept in memory.** Encoders write pieces of 16 MiB into Blobs, which browsers move to the disk. Archives refer to finished videos instead of copying them. A video is encoded once and written once.

**A sound is made like the one of a video.** `finishedSound()` puts it together for both, so a podcast is what is heard in the clip. No browser writes MP3, and the converter for MP4 can do it already, so there is nothing new to load. It gets the sound as a temporary WAV file and reads it piece by piece (WORKERFS). Hours of it never have to fit into memory, and only its result does, which is 8 times smaller.

**Work for every picture must not grow with the clip.** An hour of talking has hundreds of pauses, and the editor asks for the time of the finished clip many times in every picture. So the cuts of a clip are put in order once and found by halving (`cutsOf()`), and long lists show a hundred things at a time.

**Work goes on in hidden tabs.** Browsers paint nothing there, delay timers by up to a minute and may freeze the page. So direct export uses no timers and no animation frames, a recording rests until somebody is back, and a [watchdog](../src/lib/watchdog.ts) forgives a pause before it calls anything stuck.

**The preview is never empty between two moments.** A video that is asked for another moment has no picture until it gets there. The canvas keeps the last one for so long, or every cut would flicker. While somebody drags the playhead, a video that always starts over never gets anywhere, so `video-moves.ts` lets it arrive, shows that, and only then sends it to where the playhead is by now.

**Nor is it that of another moment.** A browser can say that a video has arrived a few milliseconds before the new picture is there, and draws the old one until then. So everything that moves a video goes through `sendTo` in the same file, and everything that draws from one waits for `itsPicture`: the preview, stills and recorded exports. It compares the time that a picture says it has with where the video was sent. Browsers that never tell are not waited for a second time.

**An export is a snapshot.** It uses the project as it was when it started, for the video, its subtitles, retries and the archive.

**Long work can be stopped, and loses nothing.** Every task has an `AbortSignal`, one end, and ignores answers to a question that is no longer asked. Transcripts are kept up to where they got. AI results are saved as soon as they arrive, and space for them is reserved before the request is paid for.

**One undo step for one intention.** `edit-history.ts` groups a drag or a burst of typing. Forty steps are kept in memory. What was measured (waveform, silences) or paid for (analyses, translations) is not undone.

**A project fits into 20,000,000 bytes.** `project-backup.ts` counts the exact size of the compact JSON with every edit, incrementally. That keeps saving quick and makes sure that a backup can always be written and restored. Video, pictures and music live elsewhere.

**Nothing is claimed that is not true.** Missing music stops an export, missing pictures are named, suggestions are called suggestions, and a tool that cannot work here says why.

## Working offline

Every production build ends with a list of its files, with their sizes and hashes (`scripts/list-offline-files.mjs`, `public/offline-files.json`). After the page has loaded, it compares this list with what is in the cache `cliprune-offline`, brings what is missing, and only then makes the list the valid one. So there is never half a version. Files are kept by their content, and an update brings only what has changed. The files of the version before stay as well, for tabs that still have it open.

The service worker only answers:

- **The page comes from the server** if it answers within four seconds, and from the device if not. Nobody works with an old studio without a reason.
- **Files come from the device**, because their addresses change with their content. That is why the converter, the speech engine and the face models are in folders named after their versions. Keep it that way when you update one.
- **Nothing else is touched.** Requests to other hosts, AI routes and headers pass by. Shared files are the exception: the worker takes the `POST` to `/share` and puts the files away for the studio, so that they never get to the server.
- If another app answers at the address of the studio, which happens on `localhost`, the worker removes itself and the store. The development server does the same with one that a build has left behind.

Big files of single tools (converter, faces, speech engine) are kept from their first use, or fetched ahead in the dialog. The weights of all speech models are in the cache that Transformers.js uses.

## People and their background

What is behind people can be changed, and texts can stand there. For that, every picture that is shown needs a mask: how much of each point is a person.

1. **A small copy** of the picture, 960 points at its longest side, goes to `src/workers/cutout.ts`. Bigger ones made outlines hardly any better.
2. **The model** (`people-search.ts`) sees it with 256 × 144 or 256 × 256 points, and says how likely each of them is a person. Where it is not sure, `calmDown()` mixes in what it said about the picture before, so that outlines do not flicker while somebody sits still.
3. **The outline** (`cutout-mask.ts`) is a guided filter: around every place it learns which colors belong to the person there, and asks the same of all points of the bigger copy. Colors only count where they explain what the model says. In front of a wall that looks like skin they do not, and the rough outline stays.
4. **What else is needed** comes from the same worker: a soft copy of the room without the colors of people, for **Blurred**, and the colors that people have at their outline, for everything else. The room shines through at the edge of hair, which would be seen on another color.
5. **`cutout-render.ts` draws** the room, whatever takes its place, and the people on top. It only covers the part of the frame in which the video is, and only the camera next to a recorded screen.

Rules that hold it together:

- **A mask and its picture belong together.** The preview keeps a copy of the picture that it has asked about, and shows both or none (`cutout-player.ts`). So people never leave their outline, and the picture is a little late instead. After half a second without an answer, it goes on with what was recorded.
- **An export never falls back.** `cut-pictures.ts` and `record-clip.ts` wait for every mask, and a problem ends the export. Anything else would show a room that somebody wanted to hide.
- **Nobody there, nothing changed.** `presence()` measures how much of the frame is people, and fades the room back in when the last one leaves, unless **Also where nobody is seen** is on.
- **It costs nothing until it is used.** All of it is loaded with the first need, and the worker goes when nobody has needed it for 20 seconds.

Browser tests use a stand-in for the worker, which takes everything blue for a person. One test in `e2e/behind-people.spec.ts` has the real worker and models, and a drawn person.

## Languages

Finding clips and chapters, titles, hashtags, key words and emoji on the device need to know how people talk. To teach that to ClipRune in one more language:

1. Add its most common small words to `COMMON` in `spoken-language.ts`, so that it is recognized. Leave out what is just as common in another one.
2. Write `src/lib/idioms/<code>.ts` and name it in `PHRASES` in `idiom.ts`, where each list is explained. Copy the file of a related language and go through it line by line.
3. Say in `hesitations.ts` which sounds somebody makes who is thinking, and which of the sounds of other languages are words in this one.
4. Add a short talk to `tests/fixtures/talks.ts`, and what should come of it to `tests/talks.test.ts`. `tests/idioms.test.ts` finds the new file by itself: it checks that every entry can be found and that nothing is listed twice.

What has turned out to matter:

- **A star catches more than you think.** "vier\*" was meant for people who celebrate in Dutch, and put a 🎉 on "vierhonderd", which is four hundred. Write forms out unless every word that begins like that means the same.
- **No emoji is better than a wrong one**, and no hashtag better than one that says nothing. Leave ambiguous words out.
- **A single word makes a whole sentence small talk.** So it has to be unmistakable. "Subscribe to my channel" is a goodbye, "a subscription" can be the topic.
- **What announces a topic does not count arguments.** For chapters, `turns` are ways to turn to something else ("moving on"), `steps` count what is explained ("step two"), and `about` says where the topic is ("let's talk about \_"). "The second point" is in none of them: whoever says it is in the middle of something.
- Lists are written by hand. Lists of frequent words are good for finding out what is missing, but check their license before you copy from them.

Words have to have spaces in between. Languages that write without them, such as Japanese, need another way to tell words apart first. Browsers have dictionaries for that. `word-pieces.ts` uses them for the rows on the picture and for sharing a translation among captions, but not yet for judging what is said.

## Interface

The editor can do more than fits on a screen, so it shows what is needed for the next step and keeps the rest one step away. These rules decide where something new goes:

- **A thing is in one place.** Two buttons for the same thing look like two things. Only the command menu repeats everything, for those who know what they want.
- **What is needed now and then has its name in a menu** (`menu.tsx`), not an icon in sight. `app-menu.tsx` is the same everywhere; clips, captions and exports have one of their own.
- **Parts of a tool can be folded away** (`section.tsx`). A closed part says what is chosen in it (`state`) or what does not work (`problem`), so nobody has to open all of them to find something. `open-sections.ts` knows which ones are open for somebody new, and keeps what was changed about that in this browser. A new part needs an id there, and a line in `SECTIONS` of `studio-commands.ts` if people may look for it by name. Whoever clicks on something in the picture gets the part that belongs to it (`showTool()` in `studio.tsx`).
- **Dialogs ask what has to be known,** and keep the rest in `more-options.tsx`, with what is chosen there in its line. What leaves the device and what costs money is never folded away.
- **Nothing moves away from under a pointer.** Of two clicks in a row, the second one would press something else. What a click brings up has a fixed place, like the controls of a caption at the bottom of the transcript, or takes no clicks for a moment, like the buttons of a clip (`settle` in `clip-list.module.css`).
- **Nobody is taken away from what they write.** What arrives by itself, such as captions, only changes the list while nobody types in it (`turnTo()` in `studio.tsx`).
- **What nobody asked for is no edit.** ClipRune listens to short videos by itself for their waveform. That adds no step to Undo, doesn't save the project, and never takes it away from another tab.
- **The keyboard goes on where it was.** `use-modal.ts` returns the focus after a dialog, if somebody has come there with keys. After a click, the space bar plays.

And these hold it together:

- Colors are tokens in `:root` of `globals.css`, with a matching list for the dark theme. Unit tests hold both to the contrast of WCAG AA. Never write a color into a component.
- Up to 1000 px the page scrolls as a whole. Up to 760 px it shows one section at a time.
- Messages (toasts) offer to take back what happened without being asked to. Results of exports stay in the footer of their dialog.
- ESLint runs the strict rules of the React compiler: no refs while rendering, no state set directly in effects.
- A worker must not import from the file that starts it. The development server does not mind, but a production build never ends.

## Browser tests

`npm run test:e2e` starts the app in development mode if it is not running. On GitHub, four machines share these tests and run them against the production build; `E2E_SERVER="npm run start" npm run test:e2e` does the same here after `npm run build`, and is quicker. Tests make their media with FFmpeg, answer AI requests themselves and never load a speech model. Files that the app exports are measured from the outside: frames and colors, the timing of sound to a few milliseconds, loudness, and the structure of MP4 files. Face framing has one test with the real models and drawn faces, all others use a stand-in for its worker.

Playwright blocks service workers in all tests but `e2e/offline.spec.ts`, so that every request can be watched and changed. That file needs the production build and is left out on a development server. It gives the studio a server of its own, which can be updated, replaced, or gone.

In tests, all parts of the tools are open from the start (`playwright.config.ts`), so that they say what they are about and not how to get there. `e2e/calm.spec.ts` begins like somebody new and tests just that. `e2e/helpers/menu.ts` opens menus and folded parts of dialogs.

Run a file with `npx playwright test e2e/timeline.spec.ts --trace off`. Tests that depend on the clock of the machine should wait for a state, not for a time; slow machines have to pass as well.

## Measured

On four virtual cores of a cloud machine, in Chromium without hardware encoding, with generated footage. Take these as an order of magnitude.

| What                                                             | Result                                                           |
| ---------------------------------------------------------------- | ---------------------------------------------------------------- |
| A 16-minute clip in 1080p with grain                             | 979 s, 1.1 GB, 28,650 frames, sound within 0.31 ms of the source |
| A 5-minute clip in 1080p                                         | 255 s, memory of the page level throughout                       |
| Two clips in four shapes each, 720p                              | 50 s                                                             |
| Listening to one hour of video for pauses, waveform and loudness | 31 to 34 s                                                       |
| A clip near the end of a long video                              | 8 s instead of 23 s, since reading starts near it                |
| Even loudness                                                    | −14.1 LUFS for a target of −14                                   |
| Changing the speed of sound                                      | 30 to 150 times as fast as it plays; at 1.5×, beeps within 11 ms |
| Removing noise                                                   | 80 to 130 times as fast as it plays; 20 dB less at a street      |
| Planning a crop for four hours of conversation                   | 4 s                                                              |
| Watching a recorded screen for 46 seconds                        | 5 s, after 14 s for the face next to it                          |
| Choosing the views for an hour of video                          | 0.3 s                                                            |
| Knowing voices again, for each hour of speech                    | 3 s                                                              |
| Recording a flash with a beep                                    | the beep comes 23 to 38 ms later; with a screen, 0 to 28 ms      |
| Joining three videos of one kind, 12 s together                  | 0.5 s, all pictures as they were                                 |
| Joining seven videos of different kinds to 25 s in 1080p         | 39 to 42 s                                                       |
| Adding one more video of the same kind, or changing their order  | 0.4 s                                                            |
| Converting 20 s of an AVI or MPG film below full HD              | 4 to 7 s                                                         |
| The same in full HD, from HDV, ProRes or HEVC                    | 31 to 43 s; 8 s of HEVC in 4K: 84 s                              |
| The same, if only the sound has to change (AVCHD, MKV with AC-3) | 3 to 4 s, all pictures as they were                              |
| Converting 5 minutes of sound                                    | 12 s                                                             |
| Adding a voice-over to a clip of an hour-long video              | 94 to 141 s, since all of the sound is written anew              |
| An hour of video and a separate recording of 72 minutes          | found after 69 s, written after 158 s; within 2 ms all along     |
| 82 takes in 5 hours of video, all in a recording of 11 hours     | 42 s once both are heard; one is missing, none in a wrong place  |
| Opening an MP3 file of three hours                               | 1.5 s, nothing of it is written anew                             |
| Its sound as an MP3 file again                                   | 284 s in mono, 551 s in stereo                                   |
| The same, less noise, 2,077 cuts and with music                  | 1,007 s next to other work; every second in its place            |
| The time in the finished clip, with 10,000 cuts                  | 0.02 ms                                                          |
| Pictures that come after a video says it has arrived             | about half of them, up to 21 ms later                            |
| A video over a clip, in a direct export                          | every picture exactly where it belongs                           |
| Telling people from their background                             | 21 to 30 ms for each picture                                     |
| Exporting 10 s in 720p with a blurred room                       | 20 s instead of 6 s, or 29 s with a color and letters behind     |
| Outlines of drawn people in 23 scenes, compared with the drawing | 97.5% of all that is a person or was taken for one               |
| The same, in the preview                                         | up to 0.05 s late as it begins, 0.01 s after half a second       |
| The same, in a recorded export                                   | 0.03 s late, at most 0.14 s                                      |
| The sound of a video over a clip, in a direct export             | within 1 ms of its picture                                       |
| Finding the chapters of a debate of 104 minutes                  | 0.5 s                                                            |
| Changes of topic with a chapter within 15 seconds                | 50% in telephone calls, 55 to 69% in speeches, 72% in texts      |
| Chapters that begin where a topic changes                        | 58% in telephone calls, 60 to 77% in speeches, 77% in texts      |
| Hindi in Latin letters                                           | 94% of the words in a spelling that people use                   |
| The same, with a script that somebody has typed                  | 96% of the words spelled like there, instead of 74%              |

Chapters were found in 336 recordings, 36 minutes long on average, put together from pieces about different things: real telephone calls (Switchboard), texts (Brown) and speeches in seven languages (Europarl). With the same number of chapters at even distances, 11% are near a change. How natural their beginnings and how good their titles are cannot be measured that way; that was looked at in interviews and debates. Nothing of these texts is part of ClipRune.

Spellings were compared with those of people in the [Dakshina dataset](https://github.com/google-research-datasets/dakshina) (171,644 words of running text). They agree with each other in at most 83% of the words. Nothing of it is part of ClipRune: the rules and the list are its own.

## Not verified

- **Paid AI requests.** Routes, requests and answers are tested with controlled responses. No key was available for a live one.
- **The same people through an hour of cloud transcription.** Voices were matched in excerpts of real meetings, with the labels that came with them, and in generated speech.
- **Chapters on YouTube, on Spotify and in podcast apps.** The rows follow the published rules, and FFmpeg, MediaInfo and GPAC read those in files. No app of a listener was tried.
- **The translator of the browser with real languages.** Chromium in the cloud has it, but no language packs. Its interface is replaced by a stand-in in tests, and how good its translations are was not looked at.
- **The ends of rows in Japanese, Chinese, Thai, Lao, Khmer and Burmese,** by somebody who reads these languages. They come from the dictionary of the browser and from a few rules for particles.
- **Following a script, and finding names, with what a real model hears.** The limits come from lists of typical mistakes and from how often words are used, not from recordings.
- **Hindi as a real model hears it.** Spellings were measured with written sentences, and everything else with made-up transcripts.
- **Whisper with its real weights since long videos are possible.** Earlier checks with real weights are described in [speech models](SPEECH-MODELS.md); the streaming path was tested with a stand-in model.
- **Installing on a phone, and sharing to the app.** Chromium finds nothing wrong with the manifest, and a form that sends a file like the share menu does is tested. The menus of a real system are not.
- **Sounds of many hours** came from generated speech and tones. A stereo recording of more than 6 hours becomes a temporary WAV file above 4 GB on its way to an MP3, which was not tried.
- **Safari and Firefox.** Fallbacks for missing features (canvas filters, AAC, streaming decoders, folders) are tested by switching the feature off in Chromium. That is not the same.
- **Joining videos of real phones,** with HEVC, HDR or edit lists, and files above 4 GB. All of the joined videos were generated. Whether a hardware encoder writes parts that fit together is checked each time, with a software encoder in these tests.
- **B-roll videos** of real phones, and their pictures and sound in Safari and Firefox.
- **Files from real cameras and phones.** What is converted in tests was written by FFmpeg, from an open film and from drawings. Files above 4 GB, HDR, encrypted files, spatial sound of phones, and encoders in hardware were not tried.
- **Files that another program has cut.** They can still hold what was cut out, with an edit list that leaves it out. Such files came from FFmpeg here, and none from QuickTime or Voice Memos.
- **Separate recordings from real devices.** Cameras, rooms and clocks were made up, with voices of people who read aloud. The names that recorders give to files are written down from memory.
- **Real cameras and microphones.** Recording was tested with the simulated devices of Chromium, with a real (virtual) screen, and with drawn people. Phones, Safari and Firefox were not tried. How late a real microphone is, which would move a voice-over by as much, was not measured.
- **Real voices in real rooms** for the removal of noise. It was tuned and measured with generated speech and noise.
- **Real footage of people** for face framing, and for views that switch by themselves. Drawings test the mechanics, not the quality.
- **Real people in front of real rooms,** when their background changes. Outlines were only looked at with drawn people. Of two short and small real clips, numbers were compared: how much of the inside of people gets lost (less than 0.2 ‰ on average). How real hair, glasses and quick hands come out was not judged, and neither was the speed on phones.

## Ideas for next steps

- Titles of chapters in other languages. Chapters of MKV and WebM files that need no conversion.
- A choice between several sound tracks of a file. Captions that are in it.
- Several converters at once for formats that take long to read, such as HEVC and ProRes.
- Smaller parts for `studio.tsx`.

## Concurrent editing

IndexedDB v4 keeps a revision record for every saved project, including deletion tombstones. A per-tab queue serializes local writes; each mutation compares its expected revision and updates metadata/media plus the new revision in one transaction. Any failure aborts the transaction, including synchronous Blob clone errors. Listing projects never changes the editor session's revision. Opening or explicitly reloading a project adopts the revision read with that snapshot.

A conflict blocks further writes and paid requests from that tab. The editor retains its in-memory edits and completed results for project backup or result archives. Loading the saved version is explicit and clears the conflict only while replacing the editor contents. Project deletion and detached media removal check the version shown when the action was prepared. Autosave drops superseded in-memory snapshots, and navigation waits for source reattachment before flushing the latest metadata and media.
