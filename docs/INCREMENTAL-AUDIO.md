# How sound works

Everything that needs the sound of a video or a recording (transcribing, the waveform, finding pauses, measuring loudness, exporting) streams it from the file in small pieces. Hours of audio need no more memory than a minute, and nothing here depends on playback.

The rule behind all of it: **sound belongs where the timestamps of the file say.** Decoders number the sound they return as if a recording had no gaps. Whoever trusts them loses a little time at every hole, and the voice runs away from the lips.

## Reading

There are two readers with the same interface (`AudioReader` in `src/lib/audio-reader.ts`). `decode()` hands out dense, planar chunks of at most 4,096 frames on an integer timeline of source frames, in order, and waits for each one to be used.

| Reader                   | Used for                                                                  | Knows about                                                            |
| ------------------------ | ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `native-audio-source.ts` | AAC-LC in MP4 up to 500 MiB, mono or stereo, at 8, 16, 44.1, 48 or 96 kHz | Edit lists: how an MP4 shifts its sound, or presents only a part of it |
| `audio-reader.ts`        | Everything else the browser can decode, of any size                       | Timestamps of packets, in any container                                |

**Gaps, joined recordings and cuts.** `audio-packet-clock.ts` compares the timestamp of each packet with where the sound before it ended. Within 10 ms the sound simply goes on, because containers round their timestamps. Beyond that, the packet starts where it says it does: a gap is filled with silence, and where recordings were joined and overlap, the part that was already heard is skipped. The decoder runs on without a restart, because a restart would add its own delay again.

**Ranges.** Reading starts a tenth of a second before the first sound that is needed, so that the decoder has settled by then. Stretches that nobody will hear are jumped over when they are at least two seconds long.

**MP4 edit lists.** One continuous edit at normal speed is supported, with an empty edit in front of it or without. Files whose sound is presented in several parts, in another order or at another speed are refused rather than exported out of sync. The metadata reader looks only at the index of the file, with a limit on its size.

**Files without an index.** An MP3 or raw AAC file does not say where a moment is. Browsers estimate it, and in a long recording they can be wrong by minutes: in a file of 20 minutes with a variable bit rate, Chromium played what comes after 8 minutes when asked for minute 19. So `source-file.ts` moves the packets of such files into an MP4 when they are imported. Nothing is decoded for that, the sound stays exactly the same, and an hour takes a second or two. The same helps recordings from browsers that do not know how long they are.

## For speech

`speech-stream.ts` mixes a reader's channels to mono and `audio-resampler.ts` brings them to 16 kHz: one continuous windowed-sinc filter over all chunks, with exact positions, so nothing drifts over hours. The result feeds

- windows of 8 to 30 seconds for the models on the device and of about two minutes for the cloud, cut at quiet moments (`quiet-windows.ts`), or overlapping ones of 30 seconds for Whisper,
- the waveform (at most 4,096 peaks),
- how loud the voice is twenty times a second (`sound-levels.ts`), one character each, for the sound wave in the picture,
- the pause detector (`quiet.ts`), which judges silence against the recording itself, so the noise of a room counts as silence and constant music does not,
- the loudness meter (`loudness.ts`, following ITU-R BS.1770).

The filter takes 22 billion multiplications for an hour at 48 kHz. `dot-product.ts` does them four at a time, in a WebAssembly program of about 200 bytes that it puts together itself. Browsers that cannot run it, such as Safari before 16.4, get the same sound from JavaScript in eight to ten times the time.

A model that is slower than the decoder makes the decoder wait. Videos may be 4 hours and 8 GB large.

Browsers without a streaming decoder (`AudioDecoder`) fall back to Web Audio, which decodes everything at once. There, the limit is 20 minutes and 100 MiB.

## For exports

`finishedSound()` in `mix-audio.ts` turns what a reader returns into the sound of the finished clip, which is always one run of 48 kHz frames that starts at zero:

1. `splice.ts` joins the kept parts. Both sides overlap for 10 ms at every joint, taken from the sound that was cut, so a hum or the noise of a room goes on without a click.
2. `resample.ts` folds surround sound to stereo and changes the sample rate.
3. `clean-audio.ts`, if the clip asks for it, takes steady noise out.
4. `stretch.ts`, for a clip with a speed of its own, takes more or less time for the same sound without changing how high it is.
5. `mix-audio.ts`, if the clip asks for it, applies the gains that `sound-mix.ts` has planned (even loudness, volume, fades), leaves out [what nobody should hear](#bleeps), adds music that makes room for speech and [sound effects](#sound-effects), and holds peaks below −1.5 dB with a limiter that sees them coming.

**Without the noise of the room.** `noise-remover.js` divides the sound into pitches, about 23 Hz wide, and learns how loud each of them is when nobody speaks. It starts with the quietest moments in the first four seconds of the clip (`clip-noise.ts`), so that nothing has to fade away first, and goes on listening. For every pitch and moment it then asks how likely it is that somebody is heard there, looking at its neighbors in time and pitch as well. What is a voice passes as it is, everything else gets 12 dB (**Reduce**) or 24 dB (**Remove**) quieter. Silence teaches it nothing, so a muted stretch does not make it forget.

Compared with FFmpeg's `afftdn`, with the settings that were best for each of the twelve files: generated speech over hiss, pink noise, a fan, hum, a street and a crowd, 10 and 20 dB quieter than the speech. The distance is between the spectrum of what is left of the speech and the speech alone; eSTOI estimates how much of it people understand, up to 1.

|             | Noise in pauses | Distance from clean speech | eSTOI |
| ----------- | --------------- | -------------------------- | ----- |
| As recorded |                 | 8.3 dB                     | 0.787 |
| `afftdn`    | −13.0 dB        | 12.5 dB                    | 0.788 |
| **Reduce**  | −10.8 dB        | 6.7 dB                     | 0.810 |
| **Remove**  | −20.5 dB        | 9.5 dB                     | 0.808 |

- A crowd of voices only gets about 5 dB quieter. It is not steady, and nobody can say which of the voices matters.
- Noise that starts later, such as a fan that somebody turns on, is recognized after one to seven seconds, the sooner the quieter it is.
- For the same reason, music in the recording gets 3 to 4 dB quieter, and a note that is held for longer than about six seconds counts as noise.
- Speech without noise comes out as it went in, with an error of −43 dB.
- All of this was measured with generated sound. Real rooms will be less even.

**Another speed, the same voice.** `stretch.ts` puts the sound together from pieces of 10 ms (WSOLA). It goes on as recorded for as long as the sound stays within 25 ms of its picture, and then jumps to a place nearby that continues it best, such as the next period of a vowel, found by comparing 15 ms of all channels together. Two more things decide where it jumps: it pays to get far, because then the next seam comes later, and it costs a lot to jump over a sudden sound, which would be lost, or back behind one, which would be heard twice. If there is no other way, the sound may get 45 ms away from its picture to save one.

Compared with FFmpeg's `atempo`, on generated speech and on 132 short bursts of noise in a quiet room:

| Speed | Distance of the spectrum from the original (`atempo`) | Bursts lost or doubled (`atempo`) |
| ----- | ----------------------------------------------------- | --------------------------------- |
| 0.5×  | 0.52 dB (0.81)                                        | 0 (117)                           |
| 0.75× | 0.36 dB (0.58)                                        | 0 (17)                            |
| 1.1×  | 0.25 dB (0.35)                                        | 0 (1)                             |
| 1.25× | 0.36 dB (0.64)                                        | 0 (6)                             |
| 1.5×  | 0.55 dB (0.93)                                        | 0 (9)                             |
| 2×    | 0.84 dB (1.36)                                        | 0 (27)                            |

### Sound effects

`clip-sounds.ts` says what is heard when: the sounds that somebody has put into a clip, and those that come by themselves. The latter are never stored. They follow from the clip, so they are right after every trim, and `asOwnSounds()` turns them into stored ones when somebody wants to move them.

**Each sound is made for a moment.** A whoosh is loudest 0.42 s after it begins, and that is what has to fall on the cut. So every sound has a `lead`, and the time that is stored is the time of its peak. Files of somebody's own begin at their moment, because nobody can say what they are.

**They are calculated.** `synthesizer.ts` makes all 21 from noise, tones and filters, in about a second for all of them together and only when one is needed. The same code gives the same samples on every device, so an export sounds like the preview. A noise with a fixed beginning takes the place of chance. Four of them (typing, the clock, crickets, the heartbeat) are made so that their end leads into their beginning, and can go on without a gap.

**They are as loud as the recording is.** `evenGain()` brings all of them to the same loudness, except for a few that should be quieter by nature. Then they follow the level of the voice, like music: at the default of 50%, they are about 8 dB below it.

The preview plays the same plan through Web Audio (`sound-player.ts`), so both sound alike. Music and sounds are started 0.15 s ahead there, since a timer that is late would be heard.

### The sound of B-roll

**A video that is heard is a sound like any other.** `filmSounds()` in `clip-sounds.ts` puts it on the list, with the part of its file and for how long that is seen. `film-sound.ts` reads just this part, repeats it where the video starts over, and brings it to −14 LUFS, so that 100% always means as loud as the voice. One file is read after the other, since each can be long, and at most five minutes of each are kept.

**It belongs to a picture that moves.** Other sounds keep their own tempo when somebody watches a clip faster, and go on when playback has to wait for a moment. Not this one: it goes by as fast as its picture, falls silent when the clip stands still, and begins anew when it is more than 0.12 s away. While a clip is recorded, a jump over a cut is the time to put it back in place, because nobody hears that.

**What cannot be read is never left out silently.** A video without any sound, or one that is not on this device, is no reason to stop an export: the tool says so, and its pictures are left out as well. If there is a sound that this browser cannot read, the export stops and says what to do.

### Bleeps

`bleep-times.ts` says what is left out, and `hiddenTimes()` when that is in the finished clip, after cuts and speed. Nothing that a list has found is stored, only what somebody has decided (`bleeps`), so another list, a corrected caption or a new transcript count at once.

**Nothing of the word is left.** Between its edges the voice is not quieter but zero, with 10 ms of fading outside of them. It is taken out before the limiter and before anything is added, so not even a trace of it is in the file. The beep is one of the calculated sounds, 6 dB below the voice.

**The edges have some room.** It is 0.05 s on each side where a model has timed every word, which makes up for how exact these times are. If only the time of a whole caption is known, its words share it by their letters, pauses are left out of the sum (`spreadSpeech()` in `word-times.ts`), and the room is 0.2 s. That number was measured with 160 sentences of the TIMIT corpus, whose words were timed by hand. The table says how many of the 867 words with four letters or more are covered, with at most 30 ms of them outside:

| Room on each side | Captions of up to six words | Whole sentences |
| ----------------- | --------------------------- | --------------- |
| 0.05 s            | 68%                         | 51%             |
| 0.10 s            | 84%                         | 70%             |
| 0.15 s            | 94%                         | 86%             |
| **0.20 s**        | **98%**                     | **94%**         |
| 0.25 s            | 99%                         | 97%             |

These people read aloud, and the captions had exact times. Real talk will be somewhat worse, which is why the interface calls such times estimates and asks to listen.

Pauses are only known once ClipRune has listened to the recording. Where such an estimate decides what is left out, it does that by itself, in the editor and before an export (`wantsPauses()`).

**In the preview, a gate closes on time even on a busy computer.** `sound-stage.ts` tells the audio thread up to a second ahead when a word begins, and plans it anew if playback turns out slower or faster than that. The gate opens again only once playback has passed the end of the word. It comes before the noise remover, which passes on what it has heard 43 ms earlier.

### Voice-overs

**A voice belongs to what was seen.** `voice-session.ts` records while the clip plays, but the two do not keep step: a video needs a moment to start (150 ms in Chromium), and another one at every cut. So the session writes down which moment of the clip was seen when. `placePhrases()` in `voice-takes.ts` then lets every phrase begin at the moment that it was said for, and the pauses between phrases make up for the difference. What is said in one go is never stretched or cut.

**It goes into the source, not next to it.** `talkOver()` in `overdub.ts` is an `AudioReader` around the sound of the source. `join-sources.ts` writes what it returns into a new file, and copies the pictures. What the clip does not show stays as it was. Exports blend both sides of a cut for 10 ms, which would make a voice louder that is the same on either of them, so it is a little quieter there from the start.

**It is as loud as the video.** Like music, it aims for −14 LUFS, and moves up to 2 dB up or 6 dB down towards the clip. To find out how loud that is, ClipRune only listens to the clip (`listenToClip()`), which takes a moment in a video of any length.

**The noise behind it** is reduced by 12 dB. From people of the TIMIT corpus, who read aloud, that takes 0.3 to 0.6 dB between 100 and 5,000 Hz, and 1.3 dB above. A voice whose pauses are 50 dB quieter stays as it was recorded: there is nothing behind it, and a machine that talks would be taken for noise itself.

The dialog plays all of that before it is in the video (`voice-stage.ts`), from the same plan.

### Separate recordings

A camera and a recorder hear the same, but not alike: one is far away, in another corner of an echoing room, next to other noise. And each has a clock of its own. Two that differ by 40 millionths are a tenth of a second apart after 42 minutes.

**First, where it could be.** `sound-marks.ts` writes down how fast it gets louder in five ranges of pitch, 200 times a second, compared with the two seconds around it. A syllable begins at the same moment for every microphone, wherever it is. Stretches of 30 seconds of the video are looked for in the whole recording at once (`sound-search.ts`, with Fourier transforms), and `sound-fit.ts` chooses the places that go together. Each becomes a line: where it is, and how fast the other clock runs. What does not fit for a while in the middle, such as a truck next to the camera, is bridged. What is left over is looked for again.

**Then, exactly where.** Noise and echoes make a beginning come late, by up to 20 ms. The waves themselves know better. `wave-fit.ts` compares up to 80 windows of half a second, spread over the whole stretch, in all of their frequencies at once, and puts one line through all of them. Among all the echoes, it finds the direct way from a mouth to the camera, to a tenth of a millisecond. It is also asked where the marks alone are not sure, which finds takes of a few seconds in a loud room.

**Better nothing than a wrong place.** No single moment may decide, however well it fits. Another place that is nearly as good means that neither counts, as with a loop. And less than a tenth of the shorter one of both is a coincidence, or nothing that anybody means.

What was measured, with words of the TIMIT corpus in new sentences, and with played music, in rooms with 0.25 to 1.3 seconds of echo:

| Scenes                                                  | Placed right       | In a wrong place | Not found  |
| ------------------------------------------------------- | ------------------ | ---------------- | ---------- |
| 64 of all kinds, with 5 hours of video                  | 14,850 of 14,856 s | 0                | 0          |
| 60 takes of 3 to 25 s, often with more noise than voice | 693 of 696 s       | 0                | 0          |
| All 64 in a row, in one recording of 11 hours           | 14,836 of 14,856 s | 0                | one of 6 s |
| 400 pairs that have nothing to do with each other       |                    | 0                |            |

**Into the source.** `heard-instead.ts` is an `AudioReader`, like a voice-over. It reads every recording by the clock of the video (`resample.ts`), fades for 10 ms where one begins or ends, and lets the video's own sound back in where there is none. The new sound is as loud as the louder one of both, between −23 and −14 LUFS. A limiter only looks at stretches near it (`limit-near.ts`), so everything else stays what it was, to the last bit.

**The dialog plays the same.** `stream-player.ts` plays what `heard-instead.ts` returns while it is being made, a second and a half ahead, next to the silent video. If somebody changes something, the new version takes over in the middle of a word without a gap.

`export-audio-pump.ts` passes the finished sound to the encoder in step with the picture. **Browsers without an AAC encoder** get their MP4 like this: the sound alone is encoded as Opus, FFmpeg.wasm turns it into AAC, and the packets go into the video while the picture is encoded. That way the video is written once, and a converter that cannot load fails at the start and not at the end. The intermediate file is a WebM, because the converter only leaves out an encoder's run-up when the container says how long it is.

## What the preview does differently

**Noise is removed 43 ms late.** The filter has to hear that much before it can answer. An export takes the delay out again. In the preview and in compatibility recordings the video does not wait, so voices come 43 ms after their picture; people notice that from about [125 ms](https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.1359-1-199811-I!!PDF-E.pdf). Both run the same file in the audio thread (`noise-node.ts`). A browser that cannot read the beginning of a clip in advance, because it has no `AudioDecoder`, learns the noise in the first two seconds of playback and leaves the sound alone until then.

**Gaps are closed.** Chromium's own player closes gaps in the sound of a file. After such a gap the preview plays the sound a little early, while an export has it in the right place. This only concerns recordings with holes, and those are rare outside of screen recorders and joined files.

## Checks

```sh
npx vitest run \
  tests/audio-packet-clock.test.ts tests/audio-reader.test.ts \
  tests/native-audio-source.test.ts tests/mp4-presentation.test.ts \
  tests/audio-resampler.test.ts tests/resample.test.ts tests/splice.test.ts \
  tests/stretch.test.ts tests/mix-audio.test.ts tests/sound-mix.test.ts \
  tests/noise-remover.test.ts tests/clean-audio.test.ts \
  tests/clip-noise.test.ts tests/noise-level.test.ts \
  tests/sound-stage.test.ts tests/loudness.test.ts \
  tests/quiet.test.ts tests/listen.test.ts tests/export-audio-pump.test.ts \
  tests/aac-sound.test.ts tests/bleep-times.test.ts tests/word-times.test.ts \
  tests/voice-takes.test.ts tests/overdub.test.ts tests/take-sound.test.ts \
  tests/overdub-source.test.ts tests/voice-stage.test.ts \
  tests/sound-marks.test.ts tests/sound-search.test.ts \
  tests/sound-fit.test.ts tests/wave-fit.test.ts \
  tests/heard-instead.test.ts tests/separate-source.test.ts
```

In the browser, `e2e/audio-timing.spec.ts` exports recordings with gaps, joints, silence in front and edit lists, and measures the files with FFmpeg. `e2e/noise.spec.ts` measures what is left of a fan in both kinds of exports and in the preview, `e2e/bleep.spec.ts` what is left of a word, `e2e/voice-over.spec.ts` where a voice is heard, with a microphone whose phrases have known times, and `e2e/separate-sound.spec.ts` where a recorder is heard, by a beep that only it knows. Other specs measure loudness, fades, ducking and joints. All media is generated.

Two things to know when you measure:

- Use speech or noise to compare the timing of two files. A test tone repeats every few milliseconds, and a match that is off by one wave looks perfect.
- Speech models place their segments generously around silence. Compare the decoded sound before you suspect a decoder.

What bounded memory does **not** cover: the source file itself (browsers read it lazily from the disk), the index of a video, the model and the buffers of the browser's own decoders.
