<p align="center">
  <a href="https://cliprune.vercel.app"><img src="public/icon.svg" alt="ClipRune logo" width="72" height="72"></a>
</p>

<h1 align="center">ClipRune: the open-source AI video clipper</h1>

<p align="center">
  <strong>Turn long videos and podcasts into captioned short clips.</strong><br>
  Free, private, and right in your browser. No sign-up, no upload, no watermark.
</p>

<p align="center">
  <a href="https://cliprune.vercel.app"><strong>Try it now</strong></a> &nbsp;·&nbsp;
  <a href="#how-it-works">How it works</a> &nbsp;·&nbsp;
  <a href="#see-it-work">See it work</a> &nbsp;·&nbsp;
  <a href="#faq">FAQ</a> &nbsp;·&nbsp;
  <a href="#run-it-yourself">Run it yourself</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-d4f77d?style=flat-square&labelColor=162014" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/watermark-never-d4f77d?style=flat-square&labelColor=162014" alt="No watermark">
  <img src="https://img.shields.io/badge/account-not_needed-d4f77d?style=flat-square&labelColor=162014" alt="No account needed">
  <img src="https://img.shields.io/badge/works-offline-d4f77d?style=flat-square&labelColor=162014" alt="Works offline">
</p>

<p align="center">
  <img src="docs/assets/cliprune-ai-video-clipper.gif" width="100%" alt="A 10-minute podcast is dropped into ClipRune. It transcribes the podcast on the device, finds five clips, and plays them as vertical videos with captions.">
</p>
<p align="center"><sub>A real recording of the real app, with one misheard word corrected. Only the wait is sped up.</sub></p>

**One podcast in, five clips out.** This 10-minute episode became five clips with titles, scores, captions and a crop that follows the speaker, about three minutes after pressing one button. That was on four processor cores, without a graphics card, an account or an API key.

## What is ClipRune?

ClipRune is a free, open-source video studio that turns long videos into short clips for TikTok, Instagram Reels, YouTube Shorts and LinkedIn. It transcribes your video, finds the moments worth sharing, crops them around whoever is talking, adds captions, and exports MP4 files. All of that happens in your browser, so your video never leaves your device.

Use it for podcasts, interviews, webinars, lessons, streams and screen recordings.

## How it works

1. **Drop in a video or a podcast**, up to 8 GB. Nearly any format opens, from phone videos to old camcorder files. Or record your camera, your screen or both.
2. **Press "Transcribe and find clips".** ClipRune listens on your device and suggests clips with a strong opening and a finished thought. A short video only needs **Add captions**.
3. **Make them yours.** Pick a template, cross out words, drag captions and the crop right on the picture. Everything can be undone.
4. **Export** one clip or fifty, in 9:16, 4:5, 1:1 and 16:9 at once, with captions and, if you like, a drafted post for each.

**[Open the studio](https://cliprune.vercel.app)**, or explore the built-in sample first. It needs neither a video nor a key.

## See it work

### Clips that are ready to post

<p align="center">
  <img src="docs/assets/podcast-to-shorts-clips.gif" width="100%" alt="Four vertical clips made from one podcast: word-by-word captions, a split screen with both speakers, a headline with boxed captions, and bold captions over a whiteboard drawing">
</p>

Four clips from the same recording, exactly as ClipRune exported them in 1080 × 1920. The second one shows both speakers at once: ClipRune found their faces and framed each of them.

### The crop follows whoever is talking

<p align="center">
  <img src="docs/assets/speaker-tracking-vertical-crop.gif" width="100%" alt="A widescreen podcast on the left with a moving frame around the person who is talking, and the finished vertical clip on the right">
</p>

When the camera cuts to two people, ClipRune picks the one who talks and glides along with every move. Face tracking runs on your device. Nobody is identified, and you can always place the crop yourself.

### Animated captions in one click

<p align="center">
  <img src="docs/assets/auto-captions-templates.gif" width="100%" alt="Caption templates being switched while a podcast clip plays: Bold hook, Neon, Comic, Notebook, Friendly and Podcast">
</p>

Twelve templates restyle captions, color and movement while your clip plays. Change fonts, colors, emoji and highlighted words, then save the result as your own style. Captions can appear in 49 languages, or in two at once.

### Edit video by crossing out text

<p align="center">
  <img src="docs/assets/edit-video-by-text.gif" width="100%" alt="Some small talk is crossed out in the transcript and disappears from the video. Shortening long pauses then takes the clip from 34.4 to 24.2 seconds.">
</p>

Drag across what nobody needs, and it is gone from the video. One checkbox then shortens every long pause. Here, that took the clip from 34.4 to 24.2 seconds. Press a single word to cut only that one, or let ClipRune take out every “um” and “uh”.

## Everything it can do

| Area           | What you get                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **Find clips** | On the device in 8 languages, or with an AI model of your choice                                                          |
| **Captions**   | Accurate on-device transcription in 13 languages, 12 templates, 9 fonts, emoji, word-by-word highlighting, SRT and WebVTT |
| **Framing**    | Speaker tracking, split screen, picture in picture, zooms, blurred or replaced backgrounds                                |
| **Editing**    | Cut by text, remove pauses, change speed, B-roll, titles, 21 sound effects, music that makes room for voices              |
| **Sound**      | Noise removal, even loudness, voice-over, sync with a separate microphone, bleeping in 14 languages                       |
| **Podcasts**   | Cover art and a moving sound wave for audio without video, chapters, MP3 export with cover and chapters                   |
| **Export**     | MP4 and WebM in 720p or 1080p, up to 50 clips in 4 shapes per batch                                                       |
| **Publishing** | Drafted titles, captions and hashtags, covers, and checks for YouTube, Instagram, TikTok, LinkedIn and X                  |

<details>
<summary><strong>See the full list of features</strong></summary>

<br>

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

- **Transcribes up to 4 hours on your device**, in 13 languages, each with the open speech model that did best in tests: Cohere Transcribe for most of them, AI4Bharat's IndicConformer for Hindi and GigaAM for Russian ([how good they are](docs/SPEECH-MODELS.md#how-good-they-are)). In every language but Russian, they know when each single word is said. On phones, ClipRune begins with a smaller Whisper model.
- Or in the cloud with ElevenLabs Scribe v2 or Google Gemini 3.5 Transcribe, which also tell speakers apart.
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
- Shortcuts for everything (press `?`), and a command menu that finds every tool, setting, clip and caption by its name (`Ctrl` or `⌘` `K`).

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

- **Calm by default.** You see the next step and what most people need. The rest is folded away right where it belongs, with a word about what is chosen there.
- **Install it** like an app, and it works without a connection. One button brings the tools for MP4, MP3, faces, backgrounds and speech ahead of time. The installed app also opens videos from your files, and takes the ones that other apps share with it.
- Projects are saved in the browser as you go. Backups are small files that open on other devices.
- Works on phones, with a keyboard and with screen readers, in a light and a dark theme.

</details>

More about each tool is in the guides to [editing](docs/EDITING-TOOLS.md) and [face framing](docs/FACE-FRAMING.md).

## Your video never leaves your device

Everything you need to make a clip works without an account or a key. Cloud AI is optional: it uses an [OpenRouter](https://openrouter.ai) key of your own, and sends only what this table says.

| What you do                                                                                                                                    | Where it happens                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Recording, converting, editing, previews, finding clips and chapters on the device, pauses, face framing, backgrounds, drafts, covers, exports | In your browser                                                                                                                  |
| Translating with **This device**                                                                                                               | In your browser, which may download a language pack the first time                                                               |
| Transcribing on the device                                                                                                                     | In your browser. The speech model (437 MB for most languages, 44 MB for the smallest one) comes from Hugging Face the first time |
| Transcribing with Scribe v2 or Gemini 3.5 Transcribe                                                                                           | The **sound** goes to OpenRouter and the model's provider                                                                        |
| Finding clips and chapters, writing posts, picking key words, planning B-roll and translating with AI                                          | The **text** goes to OpenRouter and the model's provider                                                                         |
| Drawing pictures with AI                                                                                                                       | The **description** of the picture goes there                                                                                    |
| Importing a link                                                                                                                               | Your browser downloads the file from that address                                                                                |

The OpenRouter key stays in the memory of the tab and is gone after a reload. Finding clips and translating with AI pass through this app's own `/api/analyze` and `/api/translate`, which forward the request and neither store nor log it; if you host ClipRune, keep request headers and bodies out of your logs. All other requests go from the browser to OpenRouter directly. AI requests are billed to your OpenRouter account. Models default to Claude Sonnet 5.5 for text and GPT Image 2.6 Sunburst in low quality for pictures; **AI settings** has others.

## Is ClipRune right for you?

**Yes, if you want to**

- turn podcasts, interviews or streams into Shorts, Reels and TikToks without paying per minute,
- keep unreleased or confidential recordings on your own computer,
- have clips without a watermark, and code that you can read, change and host yourself.

**Look elsewhere if you need**

- posts that are scheduled and published for you,
- shared projects and cloud storage for a team,
- downloads from YouTube links. ClipRune works with your own files.

## FAQ

### Is ClipRune really free?

Yes. ClipRune is MIT licensed, and has no subscription, no credits and no watermark. The only thing that can cost money is optional: if you add your own OpenRouter key for cloud AI, OpenRouter bills you for those requests.

### Is there an open-source alternative to OpusClip?

ClipRune is one. It finds clips in long videos, adds captions, and reframes them for vertical feeds. It is MIT licensed, needs no account, and does the work in your browser. It does not schedule or publish posts. ClipRune is an independent project and not affiliated with OpusClip.

### Does ClipRune upload my video?

No. Importing, transcribing on your device, finding clips, following faces, editing and exporting all run in your browser. If you choose a cloud model, the sound or the text it needs goes to OpenRouter and the model's provider. The video file itself never does.

### How accurate is the transcription?

Accurate enough to cut single words. In a test with seven people for each language who read sentences aloud, ClipRune got 0.7% of the words wrong in English, 0.6% in Spanish and Italian, 1.6% in German and 7% in Hindi, all of it on the device. People who talk freely or over music are harder to understand. [All 13 languages, and how this was measured](docs/SPEECH-MODELS.md#how-good-they-are).

### Do I need a graphics card or an API key?

Neither. Everything in the recording at the top ran on four processor cores without a key. A faster computer shortens the wait.

### How do I turn a podcast into short clips?

Open [cliprune.vercel.app](https://cliprune.vercel.app), drop in the episode, and press **Transcribe and find clips**. Pick the clips you like, choose a template, and press **Export clip**. Audio-only podcasts work too: they get their cover art and a moving sound wave.

### Can I add captions to a video for free, without a watermark?

Yes. Import the video and press **Add captions**. A video of up to three minutes becomes one clip right away, and for a longer one there is **Or use all of it as one clip**. Then pick a caption style and export. You can also save the captions as an SRT or WebVTT file.

### Can ClipRune make clips from a YouTube video?

Yes, from a video file, but not from a YouTube link. Download your own video from YouTube Studio and drop it in. Direct links to a video file work as well, if their host allows it.

### Which languages does ClipRune support?

ClipRune finds clips best in Dutch, English, French, German, Hindi, Italian, Portuguese and Spanish. It also transcribes Arabic, Chinese, Japanese, Korean and Russian on your device, and captions can be translated into 49 languages. Hindi can also be written in Latin letters, as Hinglish.

### Which browsers work?

Chrome and Edge on a computer are tested most and support every feature. Safari and Firefox have fallbacks for what they lack, but have not been tested as thoroughly. The editor also works on phones.

### How long can my videos be?

Source files can have up to 8 GB, and up to 4 hours can be transcribed. A finished clip can be up to 30 minutes long in 720p, or 20 minutes in 1080p.

### Can I host ClipRune myself?

Yes. ClipRune is a Next.js app without a database or server keys. Clone it and run it, or import the repository into Vercel.

## Run it yourself

You need Node.js 22 or newer.

```sh
git clone https://github.com/zynoxprince/ClipRune.git
cd ClipRune
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm run dev
```

Open **http://localhost:3000**. The ONNX flag skips native GPU binaries that are not used here; in PowerShell, set `$env:ONNXRUNTIME_NODE_INSTALL="skip"` first.

[![Deploy ClipRune with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fzynoxprince%2FClipRune)

Installing copies the video converter, the speech engine and the face framing runtime into `public/`, and downloads and verifies four small models that find faces and people. These files are not in Git. If you install with scripts disabled, run `npm run postinstall` before you start or build.

**Vercel:** import the repository, choose the Next.js preset with Node.js 22 or later, and keep the commands from `vercel.json`. There is no key or database to set up.

**On your own computer:** `npm run build` and `npm run start` make the version that can be installed and works offline. The development server does neither.

**Other hosts:** serve the headers from `next.config.ts` for all paths. Without `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`, on-device transcription only uses one processor core. HTTPS is needed everywhere except on localhost.

## Limits worth knowing

<details>
<summary><strong>Sizes, lengths, browsers and what can go wrong</strong></summary>

<br>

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

</details>

## For developers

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
- **Web Workers** for speech recognition (ONNX Runtime with Cohere Transcribe, IndicConformer and GigaAM, Transformers.js with Whisper), listening for pauses, faces and people (MediaPipe), joining a screen with a camera, and conversion. A **service worker** keeps the studio on the device.
- **Vitest and Playwright.** Browser tests export real files and measure them with FFmpeg: frames, colors, timing of the sound, loudness. They make their own media, answer AI requests themselves, and check accessibility in both themes.

| Document                                                                                                | About                                            |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| [Editing tools](docs/EDITING-TOOLS.md)                                                                  | What each tool does, and how                     |
| [Face framing](docs/FACE-FRAMING.md)                                                                    | How the crop decides where to look               |
| [Speech models](docs/SPEECH-MODELS.md)                                                                  | On-device and cloud models, and how well they do |
| [Sound](docs/INCREMENTAL-AUDIO.md)                                                                      | How sound stays in sync, from any source         |
| [Development](docs/DEVELOPMENT.md)                                                                      | Structure, decisions and measurements            |
| [Export benchmark](docs/EXPORT-BENCHMARK.md), [transcription check](docs/TRANSCRIPTION-VERIFICATION.md) | Scripts to try both on your own files            |

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). And if ClipRune saves you an evening of editing, a star helps other creators find it.

## License and credits

ClipRune's own code is MIT licensed. A part of the speech recognition is adapted from Transformers.js (Apache-2.0), Mediabunny is MPL-2.0, and the FFmpeg core is a separate GPL-2.0-or-later component. See the [third-party notices](public/licenses/NOTICE.txt) for these, the fonts and the models.

Demo footage: short excerpts from _Figuring Out with Raj Shamani_, episode FO559 with Dr. Sahar Yousef. All rights to it belong to its owners. They are not affiliated with ClipRune and do not endorse it.
