# ClipRune

**Big ideas. Small clips.** An open-source video studio that records you, or takes what you have recorded, and turns it into short clips with captions, ready to post. It runs in your browser.

**Try it:** [cliprune.vercel.app](https://cliprune.vercel.app). No sign-up, no watermark, no subscription.

![A conversation in the ClipRune editor: clips on the left, the upright picture in the middle, layout tools on the right and the timeline below](docs/assets/studio-editor.png)

Your video never leaves your device. Everything you need to make a clip works without an account or a key: transcribing, finding clips, following faces, editing and exporting. An [OpenRouter](https://openrouter.ai) key of your own adds AI models for transcription, clip finding, posts, translations and pictures. See [what leaves your device](#what-leaves-your-device).

## From an idea to a post

1. **Import** a video, or a podcast without one: drop the file anywhere on the page, up to 8 GB. Nearly any kind will do, also from old cameras and archives; what your browser cannot read is converted on your device. Several files at once can share a project, and more can join them later. Or **record** something new right here.
2. **Find clips.** One button transcribes it if there are no captions yet, looks for strong openings and finished thoughts, and hands you clips with a title, highlighted key words, dead air cut out and the crop on whoever talks.
3. **Adjust** what you don't like. Cut a clip by its text, drag captions and the crop right on the picture, write something on it, or pick another template. Everything can be undone.
4. **Export** one clip or all of them, in several shapes at once, with captions and a post for each.

There is a sample to explore first, which needs neither a video nor a key.

## What it can do

**Record**

- Your camera, your screen, both together, or only your voice, with a countdown and as many breaks as you like.
- **Read from a script** that scrolls next to the camera, at the speed you talk. Captions get its spelling.
- A screen and a camera stay two pictures: all of the screen, with your face above, below, beside it or in a corner, in every shape. Swap them, or show only one.
- **It edits itself:** a closer look where you write or click, only your face while nothing happens on the screen, and time to read whatever is new. All of it can be changed. Screens that you recorded elsewhere get closer looks, too.
- Every few seconds are stored at once. If the browser crashes, the recording is still there.

**Find the good parts**

- Suggests clips on the device from openings, complete thoughts and pace, or asks an AI model, with a length, a number of clips and a topic of your choice.
- **Not only in English.** Finding clips, titles, hashtags, key words and emoji also work on the device in Dutch, French, German, Hindi, Italian, Portuguese and Spanish.
- **Polish** adds what a clip still lacks: cuts for pauses and filler words, highlighted key words, even loudness, less noise, a title, a drafted post, a crop that follows faces, and views that switch by themselves.
- **Highlight reel** joins the best clips, or only their strongest lines, with flash, fade, zoom or slide transitions.
- Make clips by hand from the timeline, from two captions in the transcript, or from the whole video.

**Captions and transcript**

- Transcribes up to 4 hours: on the device with Whisper, or in the cloud with ElevenLabs Scribe v2 or Google Gemini 3.5 Transcribe, which also time every word and tell speakers apart.
- **Who is talking**: give the people in an interview a name and a color. Captions can show both, and names go into WebVTT and text files. Cloud models know the same person through a whole recording; for all other captions, a menu next to them says who talks from there on.
- **Names and terms that are always right.** List your product, your guests and your jargon once, and every new transcript gets them right, also where a speech model has never heard of them. Correct one by hand, and ClipRune offers to do the same everywhere else.
- **Correct misheard words** by comparing them with the text that was read. Names, terms and punctuation become right; what was said in other words is up to you.
- **Hindi the way people type it.** One click writes captions in Hindi letters with Latin ones, “kya aapko pata hai” instead of “क्या आपको पता है”, along with titles and posts. With a script, they get its spelling.
- **Captions in two languages.** Show them in one of 49 languages, or in two at once, with the second one smaller below. The translator of your browser does it for free and on your device; an AI model, any other translator by copy and paste, a subtitle file, or your own words do as well. What was said is always kept, and every clip can have its own language.
- **Whole clips in other languages.** Titles, texts on the picture and posts are translated along with the captions, and one batch export makes a video in every language, with its captions and its post.
- Imports SRT, WebVTT and plain text, and finds and replaces words.
- 12 templates and many more caption styles from 9 fonts, letter case, entrances, outlines, emoji and word-by-word highlighting. **Save your own style**, with your handle and logo, and let new projects start with it.

**Cut and arrange**

- **Several videos at once** become one project with a clip for each, so that captions, looks and exports are done in one go. Or play them one after the other as one clip, with a flash, fade, zoom or slide between them. Phones, cameras and shapes can be mixed.
- **Add more videos at any time**, put them in another order, or leave one out. Clips, captions, cuts, crops and texts stay with what they belong to, and only what is new has to be transcribed.
- **Tighten** shows what is said in a clip. Press a word to cut it from the video, or remove all pauses and filler words at once.
- **Clip speed** from 0.5× to 2×, with voices as high as they were, captions in step and music at its own tempo.
- A timeline with pictures from the video, waveform, zoom, trim handles and snapping to words.
- Shortcuts for everything (press `?`), and a command menu that finds tools, clips and captions (`Ctrl` or `⌘` `K`).

**Podcasts without video**

- A sound file becomes a video, whether it is an MP3, M4A, WAV or something else: its cover art on a calm background, captions, and a **sound wave** that moves with the voice.
- Everything finds its place by itself in every shape. In wide videos the words stand next to the cover.
- **Or let it stay a podcast.** Cut out pauses and mistakes by reading, clean up the voices, and save the whole episode as an MP3 with its title and cover, hours long if you like.
- All other tools work as well, from finding clips to batch exports.

**Picture**

- 9:16, 4:5, 1:1 and 16:9, filled, whole on a blurred background, as a card with room for words, or split between two people, or a face and a screen: in halves, with a wide view, or with one of them small in a corner.
- **Zoom in where it matters.** Double-click something in the preview, or press `4`, and the picture glides closer to it from there on, in every layout and also while it plays. Do the same again to zoom out. In recorded screens, **Zoom in for me** does it wherever something happens.
- **Switch the views of a split screen while it plays**, like a live director: press `1` for both, `2` or `3` for one of them. They glide from one to the other, or change with a hard cut. Or let ClipRune do it, for a screen with a camera and for two people who talk.
- **Face framing** keeps people in the picture and turns to whoever talks, or gives each view of a split screen to one of them, for one clip or for all. Or move the crop yourself with focus points.
- **Change what is behind people**, without a green screen: blur the room, make it darker or black and white, or put a color or a picture there. Or let **big letters stand behind somebody**.
- **Text and emoji** at any moment and place: press `T`, write, then drag, size and turn it right on the picture. Titles, notes, labels and "Follow for more", in six looks or your own, for one clip or for all.
- Color looks, slow push and punch-in movement, a progress bar, your handle and a logo.
- **B-roll** while the voice goes on: your own videos and pictures, over the whole frame or half of it, or pictures drawn by an AI model for what is being said. Videos can be heard, too, as loud as you like.
- **Safe zones** show what apps cover with their buttons.

**Sound**

- **Removes background noise**, such as a fan, hiss, hum or a street, and leaves voices as they are.
- **Separate recordings:** import a video together with what a recorder, a phone or a wireless microphone has heard meanwhile. ClipRune finds out where it belongs, without a clap, and its sound takes the place of the camera's.
- Evens out quiet and loud voices to the loudness that platforms play, and puts one-sided microphones on both sides.
- **Voice-over:** press `V` and talk while the clip plays, with a script to read from if you like, or add a file with your voice. The video gets quieter while you talk, and captions show what you have said.
- **Sound effects** where something happens in the picture: a whoosh between moments, a pop for every text. Or choose one of 21 and put it anywhere, also while the video plays (`W`). ClipRune makes them itself, so there is nothing to license; short files of your own work as well.
- **Bleep words** that not everybody should hear: swear words in 14 languages, the names of your clients, or whatever you press in the text. They become a beep or silence, and captions show stars.
- Music from your own files that gets quieter while somebody speaks, volume and fades.

**Publish**

- MP4 or WebM in 720p or 1080p, up to 30 minutes long.
- **Only the sound** of a clip or of a whole recording, as MP3, M4A or WAV, however long it is.
- Up to 50 clips in one batch, each in up to four shapes and in all of its languages, as a ZIP or straight into a folder.
- **Chapters** show people around a whole episode. ClipRune finds them on your device, in what is said, or an AI model writes them. They go into the description, on the picture and into MP3 and M4A files, and each of them can become a clip.
- A title, caption and hashtags for each clip, drafted on the device or by an AI model, with a check of what fits on YouTube, Instagram, TikTok, LinkedIn and X.
- Covers in full HD, captions as SRT and WebVTT, and the transcript as text.

**And it is made to be used**

- **Install it** like an app, and it works without a connection. One button brings the tools for MP4, MP3, faces, backgrounds and speech ahead of time. The installed app also opens videos from your files, and takes the ones that other apps share with it.
- Projects are saved in the browser as you go. Backups are small files that open on other devices.
- Works on phones, with a keyboard and with screen readers, in a light and a dark theme.

More about each tool is in [editing tools](docs/EDITING-TOOLS.md) and [face framing](docs/FACE-FRAMING.md).

## What leaves your device

| What you do                                                                                                                                    | Where it happens                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Recording, converting, editing, previews, finding clips and chapters on the device, pauses, face framing, backgrounds, drafts, covers, exports | In your browser                                                                 |
| Translating with **This device**                                                                                                               | In your browser, which may download a language pack the first time              |
| Transcribing with Whisper                                                                                                                      | In your browser. The model (44 or 80 MB) comes from Hugging Face the first time |
| Transcribing with Scribe v2 or Gemini 3.5 Transcribe                                                                                           | The **sound** goes to OpenRouter and the model's provider                       |
| Finding clips and chapters, writing posts, picking key words, planning B-roll and translating with AI                                          | The **text** goes to OpenRouter and the model's provider                        |
| Drawing pictures with AI                                                                                                                       | The **description** of the picture goes there                                   |
| Importing a link                                                                                                                               | Your browser downloads the file from that address                               |

The OpenRouter key stays in the memory of the tab and is gone after a reload. Finding clips and translating with AI pass through this app's own `/api/analyze` and `/api/translate`, which forward the request and neither store nor log it; if you host ClipRune, keep request headers and bodies out of your logs. All other requests go from the browser to OpenRouter directly. AI requests are billed to your OpenRouter account. Models default to Claude Sonnet 5.5 for text and GPT Image 2.6 Sunburst in low quality for pictures; **AI settings** has others.

## Run it yourself

Use Node.js 22 or newer.

```sh
git clone https://github.com/zynoxprince/ClipRune.git
cd ClipRune
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm run dev
```

Open **http://localhost:3000**. The ONNX flag skips native GPU binaries that are not used here; in PowerShell, set `$env:ONNXRUNTIME_NODE_INSTALL="skip"` first.

Installing copies the video converter, the speech engine and the face framing runtime into `public/`, and downloads and verifies four small models that find faces and people. These files are not in Git. If you install with scripts disabled, run `npm run postinstall` before you start or build.

**Vercel:** import the repository, choose the Next.js preset with Node.js 22 or later, and keep the commands from `vercel.json`. There is no key or database to set up.

**On your own computer:** `npm run build` and `npm run start` make the version that can be installed and works offline. The development server does neither.

**Other hosts:** serve the headers from `next.config.ts` for all paths. Without `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`, on-device transcription only uses one processor core. HTTPS is needed everywhere except on localhost.

## Limits

|               |                                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------------- |
| Source file   | 8 GB; 2 GB from a link                                                                             |
| Recording     | 8 GB, and what fits on the disk. Screens need a computer; a screen with a camera, Chrome or Edge   |
| Voice-over    | 10 minutes at a time, or a file of up to 30 minutes                                                |
| Transcription | 4 hours and 8 GB. Browsers without a streaming audio decoder: 20 minutes and 100 MiB on the device |
| One video     | 30 minutes in 720p, 20 minutes in 1080p. Compatibility recording: 10 and 5 minutes                 |
| Only a sound  | 2 GB, which is 24 hours as MP3 or M4A, and 3 hours as WAV in stereo                                |
| Batch         | 50 clips; a ZIP up to 2 GB; folders have no size limit, and need Chrome or Edge on a computer      |
| Project       | 20,000,000 bytes of captions, clips, styles and AI history, without the video                      |

- **Browsers.** Desktop Chromium is tested most. Exports use the browser's own encoder where it has one and fall back to recording in real time. No browser writes MP3, and some cannot write AAC sound; a converter (31 MB, once) then does that part. Exports go on while you use other tabs; only a recording waits until its tab is visible again.
- **Files.** MP4, WebM, MOV and MKV open at once if your browser can show and play what is in them. Others are converted first by the same converter, such as AVI, WMV, MPG, ProRes, videos of camcorders and sound in AC-3 or DTS. If only the sound has to change, that takes seconds. A new picture takes from a third of the length of an old film to twice that of one in full HD, and more in 4K. It has up to 2560 × 1440 pixels then.
- **Private windows** keep at most about 2 GB of files in memory, which limits long exports.
- **Storage.** Browsers may clear their storage when space runs out, and there is no cloud sync. Safari also clears it when a page has not been used for a week, unless it is on the home screen. Keep your original video, and download backups. Own pictures and music are not part of a backup.
- **Suggestions are suggestions.** Scores don't predict views, transcripts contain mistakes (and speech recognition invents words over noise), and faces can be missed or mixed up. Look at a clip before you post it.
- **People and their background.** Somebody is told from the room by a small model, picture by picture. That works best up to about 4 meters away. Hair and fingers can get lost, and an animal or a cup close to the camera can count as a person. Don't rely on it to hide something private.
- ClipRune does not publish for you, and does not download from sites like YouTube. See [link import](docs/EDITING-TOOLS.md#long-videos-and-links) for what is possible.

## Develop

```sh
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e   # needs ffmpeg and ffprobe
```

- **Next.js, React, TypeScript** for the interface and two stateless routes.
- **IndexedDB** for projects, videos, recordings, pictures and music, each in a store of its own. Zod checks everything that is read from files, models and storage.
- **Canvas** with one renderer for previews, thumbnails, covers and exports, so they cannot differ.
- **Mediabunny and WebCodecs** to read, decode and encode; **MediaRecorder** as a fallback; **FFmpeg.wasm** for files that a browser cannot read, for MP3, and for AAC where the browser has no encoder.
- **Web Workers** for speech recognition (Transformers.js, Whisper), listening for pauses, faces and people (MediaPipe), joining a screen with a camera, and conversion. A **service worker** keeps the studio on the device.
- **Vitest and Playwright.** Browser tests export real files and measure them with FFmpeg: frames, colors, timing of the sound, loudness. They make their own media, answer AI requests themselves, and check accessibility in both themes.

| Document                                                                                                | About                                              |
| ------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| [Editing tools](docs/EDITING-TOOLS.md)                                                                  | What each tool does, and how                       |
| [Face framing](docs/FACE-FRAMING.md)                                                                    | How the crop decides where to look                 |
| [Speech models](docs/SPEECH-MODELS.md)                                                                  | Cloud and on-device models, their sizes and limits |
| [Sound](docs/INCREMENTAL-AUDIO.md)                                                                      | How sound stays in sync, from any source           |
| [Development](docs/DEVELOPMENT.md)                                                                      | Structure, decisions and measurements              |
| [Export benchmark](docs/EXPORT-BENCHMARK.md), [transcription check](docs/TRANSCRIPTION-VERIFICATION.md) | Scripts to try both on your own files              |

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

ClipRune's own code is MIT licensed. A part of the speech recognition is adapted from Transformers.js (Apache-2.0), Mediabunny is MPL-2.0, and the FFmpeg core is a separate GPL-2.0-or-later component. See the [third-party notices](public/licenses/NOTICE.txt) for these, the fonts and the models.
