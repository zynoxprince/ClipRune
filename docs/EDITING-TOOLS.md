# Editing tools

What each tool does, and how. Unless it says otherwise, a tool works on the selected clip, on the device, and can be undone.

## Where to find what

The editor shows what most people need, and keeps the rest one step away.

- **At the top:** the name of the project, undo, and **Export clip** with an arrow that has [more ways to export](#export). **Menu** has what is needed now and then: adding videos, a backup, a new project, AI settings, device storage, working offline, the dark theme and all shortcuts.
- **On the left:** clips, transcript and chapters. The button with three dots has everything else that can be done with them.
- **On the right:** the tools. Each of them is divided into parts that can be opened and closed. A closed one says what is chosen in it, in green if that is not as usual, or what does not work, in red. ClipRune remembers which ones you have opened.
- **By name:** `Ctrl` or `⌘` with `K` finds any tool, clip or caption. Type "fade" or "watermark", and the right part opens.
- **On a phone**, the bar at the bottom changes between **Clips** (with the transcript), **Preview** and **Style**, which has the tools. Undo and redo are next to them.

Most looks and sounds can apply to **All clips** or to **This clip**; the switch is at the top of a tool as soon as there is more than one clip. A clip with settings of its own keeps them when the settings for all clips change.

## Record

**Record something** on the start page, or **Or record something new** where you import a video. What you have recorded becomes a project with one clip of all of it.

- **Camera** is for yourself, with a webcam or a phone. The preview is a mirror, the recording is not. In a wide picture, two lines show what an upright clip leaves of it.
- **Screen** takes a tab, a window or everything, with your voice if you like and with its own sound if the browser hands it over. It needs a computer.
- **Screen and camera** records both side by side in one video, so that ClipRune can arrange them later (see [below](#a-screen-and-a-camera)). It needs Chrome or Edge.
- **Only sound** makes a [podcast without video](#podcasts-without-video).

**Read from a script:** paste what you want to say, and it scrolls near the camera while you record. Set the speed in words a minute, change it with **Slower** and **Faster** while you talk, or scroll by hand. The project gets its name from the first sentence, and its captions the [spelling of the script](#misheard-words). The script stays in this browser until you change it.

The countdown gives you 3 or 10 seconds to get ready. **Pause** leaves a break out. **Start over** forgets a false start of less than ten seconds, and keeps anything longer. While you show another window, the title of ClipRune's tab says how long it has been recording. It ends with **Finish**, when you stop sharing the screen, or when a device is unplugged; you never lose what was recorded until then.

Voices are recorded as they are, without the filters for calls that browsers add. If the room is loud, use [**Background noise**](#sound) afterwards.

**Nothing gets lost.** Every two seconds are written to the disk. Close the dialog, reload the page or let the browser crash: the recording is listed under **Not in a project yet** until you use it or delete it. **Save the file** gives you the video itself.

## Nearly any file

ClipRune takes videos and sounds from phones, cameras, recorders, other programs and old archives: MP4, MOV, MKV and WebM, but also AVI, WMV, MPG, FLV, 3GP, DV, MXF, VOB and what camcorders write (`.mts`), and MP3, M4A, WAV, FLAC and Ogg, but also AIFF, CAF, WMA, AC-3, DTS, AMR and more. That holds wherever a file is asked for: for a new project, music, sound effects, your voice, videos over a clip and [separate recordings](#separate-recordings).

It goes by what is in a file, not by its name. If your browser can show and play all of it, the file stays as it is. If not, ClipRune makes a copy in which it can, on your device. You see how far it is and how long it will take, can use other tabs meanwhile, and can call it off.

- **Only what has to change does.** Many cameras record a picture that every browser shows, with a sound (AC-3) that none can play. Then the picture is copied as it is, and that takes seconds.
- **A new picture** is H.264 with the shape of the old one, up to 2560 × 1440 pixels and 60 pictures a second. The lines of old interlaced recordings are put together. How long it takes depends on the format: 20 seconds of an old AVI or MPG film took 4 to 7 seconds on four processor cores, and 20 seconds of ProRes or HEVC in full HD about 40.
- **A new sound** is AAC with 256 kbit/s in one or two channels; surround sound becomes stereo. Titles, covers and [chapters](#chapters) come along.
- **What was cut out stays out.** Some programs cut a film by only noting which parts of it should be played, and leave the rest in the file. ClipRune shows, transcribes and exports the same parts as a player.
- **Nothing goes missing without a word.** If there is a picture or a sound that nobody can read, ClipRune says so and does not go on without it.

A project keeps the copy, which **Device storage** can save, and never touches your file. Keep that one if you may need it in its full quality.

Older projects can have a video that is seen but not heard. The timeline tells you so when it looks for the waveform, and **Convert it on this device** gives the video a sound that your browser can play. Clips and captions stay as they are.

## Several videos at once

Choose or drop several files together, or share them with the installed app. ClipRune puts them in order (2 comes before 10, and the parts of a GoPro recording stay together), and asks what they should become:

- **A clip for each** makes one project with a clip of every video, called like its file. They share one look, one transcription makes all captions, and one batch export makes all files. Each clip can still have settings of its own.
- **One clip of all** plays them one after the other. Move them with the arrows or drag them, and leave out what you don't need. A flash, fade, zoom or slide can lead from one to the next, with a whoosh if you like; **Between moments** in **Effects** changes it later.
- **A project for each** keeps them apart, which is best for long ones such as the episodes of a podcast.

Sounds that you choose together with videos are [what a recorder has heard meanwhile](#separate-recordings). They have a list of their own, and their turn comes once the videos are together.

For the first two, they become one file on your device. Videos that were made in the same way, by one camera for example, are joined within seconds and stay exactly as they are. Others are encoded anew, in the shape that is seen the longest; those of another shape are shown as a whole, on a blurred copy of themselves. Up to 100 files fit into a project, with 8 GB and 24 hours together. A video has at most 30 minutes in the end, so longer files are there to find clips in. For recordings without a picture there is no such limit, since their sound can be exported at any length.

The timeline shows where each file begins, and what it is called. Captions, suggested clips and playback stop where a file ends. Edges of clips snap to that place, but can go beyond it. **Make a clip of each video**, in the empty list of clips or in the menu above it, does that later.

To attach the files of a restored backup again, choose all of them. They find their places by their names and lengths.

### Add more later

**Add videos**, in **Menu** and in the menu above the clips, lists the videos of the project. Or drop new ones on the editor. Add more, move them with the arrows or drag them, and leave out what you don't need. A new video can become a clip of its own, a part of the selected clip, or just something to make clips of later.

Everything goes along. Captions, cuts, focus points, views, texts and pictures stay with the moments that they were made for, a clip shows what it has shown before, and results of AI models that you have paid for find their new places. What you leave out takes its captions and clips with it, and the dialog says how many. **Undo** brings back everything, the videos from before included.

What is in the project already keeps its shape and its quality. Only what was made in another way is encoded, so one more video from the same camera takes about a second. In a podcast project, the button is called **Add recordings** and does the same for sound.

A recording of a screen and a camera has two pictures side by side, so nothing else can follow it. Other videos start a new project then.

### Captions for what is new

As soon as some videos have captions and others don't, the transcript says which ones are missing. **Add them** listens to those only. That is quicker, costs less in the cloud, and leaves the captions of the others as they are, also what you have corrected in the meantime. With a cloud model, whoever talks in several videos keeps the same name and color; ClipRune compares the voices on your device for that. **Find clips** offers to listen to them first, too. Once it is known that nobody talks in a video, ClipRune doesn't ask again.

Files with captions can be for one video. `Beach 2.srt` or `Beach 2.en.vtt` finds `Beach 2.mp4` by itself, also when you choose or drop several at once. For any other name, say **For which video** it is.

## Find clips

**Find clips** needs captions. Without any, it offers to transcribe the video first, or those of the videos that have none.

**A video of up to three minutes is a clip already.** **Add captions** listens to it and makes one clip of all of it, which is ready to style and export. **Or find clips in it** still looks for parts of it.

- **On this device** judges whole sentences: a strong opening, a finished thought, a good pace, something to take away. It is quick, free and works offline. It knows how people talk in Dutch, English, French, German, Hindi, Italian, Portuguese and Spanish: which words greet, stall or say goodbye, and which ones make somebody listen. In other languages it goes by questions, numbers and pauses.
- **With AI** sends the transcript to the model you chose in **AI settings**. It understands wishes such as "surprising takes" better.

Both take a length, a number of clips and what you are looking for. **Ready to post** adds a template or a style of yours, a title on the picture, highlighted key words, tight cuts, even loudness, less noise, a drafted post, a crop that follows faces, and views that switch by themselves in a split screen. New clips are added to the ones you have.

**Polish**, below the selected clip, does the same for one that exists, and only adds what is missing. **Polish all** is in the menu above the clips. A message says what was done, with a button to take it back.

**Make a highlight reel** joins whole clips, or only their strongest lines, up to a length you choose. The reel is an ordinary clip whose cuts leave out everything else, so every tool below works on it. Flash, fade, zoom or slide join its moments; they appear only where at least two seconds were left out, or where another video begins.

**Clips by hand:** press `N` at the playhead, or point at two captions of the transcript, choose **Start clip** and **End clip**, and then **Create clip**. **Or use all of it as one clip** takes the whole video. If that is too long for one, there is still its sound.

**Another title:** press the pencil below a clip, or double-click the clip.

## Chapters

What a long video is about, and from when on. Chapters are a list next to the transcript, headings inside of it, and a row above the timeline. Click one to go there.

- **Find chapters** looks for places where a talk turns to something else: other words are repeated than before, a question or a "let's talk about" introduces it, or another video begins. The title is what was announced, asked, or said most. It takes a second at most, on your device, and knows [the same languages](#find-clips) as finding clips. In others it goes by the words that are repeated.
- **Find with AI** lets your model do it, which gives better titles. It gets your captions through OpenRouter.
- **By hand:** press `C`, and a chapter begins with the words at the playhead. Change its title in the list, and drag its beginning on the timeline, or go somewhere and press **Begin here**.
- **Or paste a list** that exists already, such as the one below a video. Files that come with chapters keep them: podcasts, and streams or recordings in which somebody has set marks. (Those of MKV and WebM files are only read if the file has to be converted.) If one of several videos has some, every other one becomes a chapter as well.

They go where people look for them:

- **Copy chapters** is for the description of the whole video. YouTube wants at least three of them, each at least 10 seconds long, and Spotify 30 seconds. ClipRune says so if that is not the case.
- **A clip has its own times**, because it begins later, leaves something out or plays faster. From three chapters on, **Post** adds them to its caption, and later brings them up to date there.
- **On the picture:** **Text** can write the title of every chapter where it begins, as texts that you can change like all others. The progress bar (in **Effects**) has a gap wherever another chapter begins.
- **MP3 and M4A files** have them inside, where podcast apps look for them. Batch exports add a text file with the times of every long clip.
- **Make a clip of each** gives you the parts, to publish them one by one.

If [bleep words](#bleep-words) are hidden in captions, they are hidden in chapters, too.

## Podcasts without video

Import a sound file like a video, of [nearly any kind](#nearly-any-file). ClipRune takes the title and the cover art from the file, and starts with a layout made for it. What is different from a video:

- **Cover art** (in **Layout**) is the picture. **Use another picture** changes it. Without one, ClipRune draws a cover with the name of the project in your accent color. It is part of the project and its backups.
- The **sound wave** (in **Effects**) follows the finished sound of the clip. **Bars** jump with every syllable, **Memo** passes by like a voice message, **Ribbon** swells softly, and **Blocks** stack up as on an old stereo. Size and color can be changed. The color is the accent color until you choose another one. Videos can have a sound wave as well.
- Tools that look for faces are not there, since a picture that stands still has nothing to follow. Slow push and punch-ins do bring some movement into it.

Files that don't say where each moment is, such as most MP3 files, get a table with these places when they are imported. The sound stays as it is, and even hours of it are ready within a second or two. Otherwise a long recording would play something else than its captions say.

**An episode can stay a podcast.** **Or use all of it as one clip** takes everything, however long it is. **Shorten long pauses**, cut out what went wrong by pressing words, remove the noise, even out the voices, and put music under it. Then **Export clip** and **Only the sound** make an MP3 of it that has the title, your name or @handle, the cover art, and [chapters](#chapters) to jump to. The same project has the clips that tell people about it.

## Tighten

- **Edit by text** shows what is said. Press a word to cut it from the video, press it again to bring it back. Drag, hold Shift or use the arrow keys for longer passages. Without the timing of single words (transcripts from Whisper, in Russian on your device, and imported captions), it cuts by sentence.
- **Shorten long pauses** needs no captions. ClipRune listens to the video once and finds silence by comparing it with the voice and the noise of the room. Pauses keep a short natural breath.
- **Remove filler words** cuts "um", "uh", "er" and the like, and also "euh", "ähm", "ehm", "えーと" or "음". Words that can mean something, such as "like", are never touched. Neither is what only sounds like one: "um" is a word in German and Portuguese, and "er" in Dutch and Danish, so they stay where those are spoken. This needs a transcription that times every word. The best models on your device do that in every language but Russian, and so do cloud models ([which one does what](SPEECH-MODELS.md)).
- **Clip speed** plays a clip at 0.5× to 2×. A little faster, such as 1.1×, makes a slow talk livelier without anybody noticing. Voices stay as high as they are, captions, pictures and subtitle files follow, and music, titles and transitions keep their own tempo. The speed next to the play button is another one: it is only for you, while you watch.

Every cut is listed, can be listened to and restored. In a long talk with thousands of them, the list begins where the playhead is. Cuts are kept in the time of the source, so captions, crop and pictures stay where they belong. At each joint the sound crossfades for 10 ms, so it neither clicks nor drops.

## Captions

- **Transcribe audio** runs on the device or in the cloud, see [speech models](SPEECH-MODELS.md). On the device, you can read what it hears while it goes on, so a wrong language does not cost you the whole wait. **Import transcript** takes SRT, WebVTT or plain text. Captions can be edited and searched right in the transcript. Click one, and below the list are its exact times and what divides or deletes it. The menu next to the search adds, replaces and translates them, and saves all of them as SRT, WebVTT or text.
- **Styles**, 9 fonts, letter case, entrances, outline, colors and the number of words on screen. **Vertical position** can also be dragged on the picture, where it snaps to the middle and the safe area.
- **Highlight key words** colors the most important word of a caption, and **Add emoji** places a fitting one now and then. **Quick pick** decides on the device, in the same languages as [the search for clips](#find-clips); **Pick with AI** asks your model, and only words that really occur are accepted.
- Word by word styles follow the real timing of each word where a cloud model has measured it, and an even split otherwise.
- What needs several rows gets rows of about the same width, so that no word is left alone on the last one. In languages without spaces, such as Japanese, Chinese and Thai, a row ends between phrases and not inside of a word.
- Captions can be seen in [another language, or in two](#other-languages), for all clips or for one.
- Captions in Hindi can have [Latin letters](#hindi-in-latin-letters).
- **Save this style for other videos** keeps all of it for the next ones, see [your styles](#templates-and-effects).

Subtitles are plain text. Balanced formatting such as `<b>…</b>` is removed when they are imported, unknown tags stay as text, and what is exported can be imported again without a change.

### Misheard words

Speech models write names and technical terms the way they sound: "cooper netties" for Kubernetes. **Correct misheard words**, in the menu above the transcript, compares captions with something that knows better. That can be a list of names, or the text that was read.

**Names and terms** is one list for all of your videos: your product, your guests, your jargon, one on each line.

- **Misheard names** are yours for sure, only written in another way, such as "clip rune" for ClipRune. They are ticked.
- **Maybe names** are other words that sound like one: "cloud" for Claude. They stay as they are, unless you tick them. ClipRune remembers the answer. A word that you say is no name is listed under **Something else** from then on, where you can change your mind.
- Every new transcript is compared with the list, wherever it comes from. What is sure is written right at once, and **Keep what was heard** takes that back. If something may be a name, the message says so, and **Have a look** shows it. Ordinary words are asked about each time, even if one of them was a name before: the next cloud may be a cloud.
- The list is also there when you transcribe, under **Names and terms**.
- **Correct one by hand** in the transcript, and ClipRune offers the rest: the same mistake in other captions, in titles, posts and texts on the picture. Then it can remember the name for other videos. **Find and replace** offers the same.

**What was read** compares captions with a text:

- Paste a script, an article, lyrics. Changes of order, remarks in between, sentences that are said twice and parts that are left out do not matter.
- **Misheard words** sound the same in both, so they get the spelling of the text. The punctuation and the capital letters of everything else come from there, too.
- **Said in other words** lists what somebody changed while reading. It stays the way it was said, unless you tick it. That includes everything that would turn the meaning around, such as "can" and "can't", or 15 and 50.
- Press play next to a line to hear that moment.

Captions keep their times and nothing is added that nobody said. Titles, posts and texts on the picture with the same mistakes are corrected as well, all in one step that can be taken back. A corrected word lights up exactly when it is said, also after you have corrected it by hand.

A script also works while transcribing. **Follow a script** in **Transcribe audio** takes the text; recordings that were read from a script have it already. **Keep what was heard** then brings back the words of the speech model. And if you only have a text without any times, **Time it by the voice** in **Import transcript** listens when each word is said.

Both comparisons happen on your device. The list of names stays in this browser, and a script is a part of its project. Languages that put no spaces between words, such as Chinese, Japanese and Thai, cannot be compared yet.

### Other languages

**Translate captions**, in the menu above the transcript, or **Add a language** in **Captions** or **Post**. What was said is never replaced: a translation is a second layer on every caption, and goes with it wherever it moves. The same goes for the titles, texts and posts of your clips, which are translated along with it. Choose one of 49 languages, whether people see only this one or both, and who translates:

- **This device** is the translator of your browser. It is free, and nobody else reads your captions. The first time, the browser may download a language pack; after that, it also works without a connection. Chrome and Edge on a computer have one, other browsers do not yet. Writing Hindi with Latin letters works in all of them.
- **AI** asks your model with your own key. It works for every language, and its answers are saved: what has been paid for can be used again, also after a failure in the middle.
- **Copy and paste** works with any translator, chat or person you like. Every sentence is a line. Copy them, paste what comes back, and ClipRune shares it out among your captions. If there is a line too few or too many, it says so. A subtitle file in the other language is read by its times.

Whole sentences are translated and then shared among their captions, so that nobody has to guess what half a sentence means. Usually only what your clips say is translated, and the rest can follow at any time. Stop whenever you want: what is there stays. Everything is one step, and **Take it back** undoes it.

Afterwards, **Languages** in **Captions** says what is seen:

- **Captions in** is the large line, and **Below them** a second one, with a size and a color of its own. Set it for **All clips**, or let one clip have another language with **This clip**.
- Bleeped words, names of speakers and highlighted key words work in every language. A caption without a translation shows what was said.
- **Language of the transcript** shows and edits the translation next to the original. You can write all of it by hand there. **Find and replace** then changes only what you see, and the search finds both.
- What you cut from a clip by its text also goes from the translation, as well as that can be told. Have a look at these captions afterwards.
- **Titles and texts in**, in **Text**, chooses what is seen as well. You write in this language then, and what was written first stands above the field. Look, place and time of a text are the same in all of them, and so are emoji.
- **Post in**, in **Post**, only chooses which post you read and write. A draft uses the captions in this language, and AI can write in it even if there are none.
- Whatever has no translation yet is seen in the language it was written in, and ClipRune says how much that is.

**Files:** subtitles and text can be saved in any of the languages next to an export. Archives and folders have one more SRT file and one more post for each of them, such as `My clip.es.srt`, which you can add to a video on YouTube. A [batch export](#export) can also make a video in every language, such as `My clip.es.mp4`.

### Hindi in Latin letters

Speech models write Hindi with its own letters. Many people who watch short videos would rather read it the way they chat: "Kya aapko pata hai?" instead of "क्या आपको पता है?". ClipRune can write it like that, on your device and without a key.

- **Write it in Latin letters (Hinglish)** is a choice below the spoken language when you transcribe, a link above captions with Hindi letters, and a command. After a transcription in Hindi, the message offers it as well. **Always do that** remembers it for new captions, also for files that you import.
- Titles, titles on the picture, posts with their hashtags, highlighted words and the names of speakers change along with the captions. It is one step, and **Take it back** undoes it. Texts that you have put on the picture stay as they are.
- Words are spelled the way most people do it ("nahi", "zyada", "accha"), English ones in English ("video", "subscribe"), and abbreviations in capitals (NASA, UPSC). The words themselves stay: "angrezi" does not become "English".
- **Your own spelling comes from your script.** Not everybody writes "mein"; some write "me", others "main". If you follow a script in Latin letters, captions get them by themselves, and every word is spelled like in the script, even if that says "pta h" for "पता है".
- **Bleep words** finds swear words in both letters, and words from your list stay hidden after the change.

To have both letters in a video, [translate](#other-languages) your captions into **Hinglish** instead, and choose **Both languages**. Hindi captions get it by the same rules, on your device and in any browser. Captions in other languages are translated first.

### Who is talking

**Who is talking**, in the menu above the transcript, lists everybody who talks. Give them a name and a color, and press play next to somebody to hear their voice. The menu next to each caption then says who is talking. It counts from there until somebody else does, or only for that caption.

- **Cloud transcription** tells people apart by itself, and somebody keeps the same number through a whole recording. If one person has two numbers all the same, give both the same name: ClipRune offers to make them one.
- For captions from anywhere else, you say who talks. In an interview, that is one choice for each change of speaker.
- **A color for each speaker** and **Show their names**, in **Captions**, show it in the video, for all clips or for one. Both work with every caption style: one that marks the word that is being said marks it in the color of whoever talks, and in all others their words have it. The first person has the accent color until you choose another one.
- **Names in files.** WebVTT files keep them as voices (`<v Anna>`), and text begins each paragraph with them. Both are understood when they are imported, as are transcripts in which every caption begins with a name and a colon.
- Who talks when belongs to the recording. It stays when captions are replaced by others, the timeline shows it below the captions, and face framing turns to whoever talks with its help.

Names are a part of the project and its backups. They are not sent to AI models.

## Text

Everything that is written on the picture, apart from what is said.

- The **title** is what people read first. It can stay for the first seconds or for the whole clip. `Enter` begins a new row, here and in every other text.
- **Add text**, or `T`, puts your own words at the playhead, and a press on an emoji adds that. Drag it on the picture to move it, use its corners to size and turn it, and press it twice to write. It snaps to the middle and to the safe area.
- Six **looks** decide on letters, color and entrance together. **Font, place and motion** has every setting by itself; **Type** writes a text letter by letter. A new text looks like the one before, so that they go together.
- Every text has a row on the timeline, where it can be moved and stretched. **Show it in the whole clip** is for names and labels. **Add it to every clip** puts it at the same moment of all others: as long after the start, or before the end.
- Texts belong to their clip and to a moment of the video. Those that open or close a clip, or last for all of it, follow when you trim it.
- A highlight reel takes along what was written on its moments, but not what closes a clip: nobody should read "Follow for more" in the middle.

- **Put big letters behind people** adds a text that somebody covers who is in front of it, like the title of a magazine. **Behind people, who cover it then** does the same for any other text. See [behind people](#behind-people) for what that needs.

A clip can have up to 100 texts.

## Templates and effects

**Templates** change captions, color and movement in one step, and show themselves on your own video. The crop stays as it is.

**Your styles** are templates of your own. **Save this style** keeps how your clips look right now under a name: captions, effects, your handle, your logo and the sound wave. They stand next to the templates, in **Find clips** and in the command menu. The dots on their picture rename a style, bring it up to date with the current look, or delete it.

**New projects start with** the style you choose there, whether you import a video or record one. A style of your own brings its shape along, so that a channel with square videos starts square. Captions that are added later get their key words and emoji if the style shows them. What was in a project before never changes by itself.

**Effects** has color looks with brightness, contrast, saturation and dark edges, a slow push or punch-ins as movement, a progress bar that also shows [chapters](#chapters), your handle, and a logo (PNG, JPG, WebP or SVG) with a corner, size and opacity. The logo is part of the project and its backups.

### Behind people

**Effects → Behind people** changes the room and leaves whoever is in front of it as they are, without a green screen:

- **Blurred** and **Darker**, as much as you like, and **Black & white** keep the room and turn eyes to the people.
- **Color** has the accent color, white, black, the green of a green screen for other programs, or any other. **Picture** takes a file (PNG, JPG, WebP or SVG), which fills the frame behind them and becomes a part of the project and its backups.
- **Moments in which nobody is seen stay as they are**, so that a view of the street does not turn into a green rectangle. If the room should never be seen, choose **Also where nobody is seen**.
- Like most settings, all of this is for all clips or for one. It is no part of your styles, since it belongs to a room.
- **Next to a recorded screen**, only the camera changes. Nothing on a screen ever does.

It takes a moment until everything for it is loaded for the first time (12 MB). The preview shows the room as it was recorded until then. An export waits, and stops with a message if nobody can be found because something does not work: it never shows the room by accident. Exports take longer with it: three to five times as long on a slow computer.

A small model tells for each picture which parts of it are people, on your device; nobody is recognized. It was made for people up to about 4 meters away, and it makes mistakes:

- Fine hair, fingers and thin things that somebody holds can be lost.
- A cat, a cup or something else close to the camera can count as a person.
- A wall that has the color of the skin or the hair in front of it makes outlines harder to find.

So look at a clip before you share it, and don't rely on it to hide something private.

## Layout

- 9:16, 4:5, 1:1 and 16:9. **Fill frame** crops, **Fit whole video** puts it on a color or on a blurred copy of itself, **Card** shows it smaller, with round corners and room for words, and **Split screen** shows two parts of the picture at once.
- When a video becomes wide or upright, texts change their size so that they look as big as before.
- **A card finds its place by itself.** It takes the room that the title, the captions and the sound wave leave free, and in a wide video the words stand next to it. Drag the card or the wave on the picture to put them somewhere else; **Place it automatically** takes that back.
- Aim the crop by dragging the picture. `Ctrl` or `⌘` with the wheel, or two fingers, zoom around its middle.
- **Face framing** keeps people in the picture without that, see [its own document](FACE-FRAMING.md).
- **Aim it by hand** has sliders for the same, and **focus points**, which move the crop over time. Face framing sets them for you, and you can set your own: pause, press **Add focus point**, go on to another moment and aim again. The crop travels between them. Points that follow each other within a hundredth of a second are a jump, as at a camera cut. Dragging the picture where the crop stands still moves all of that stretch. A clip can have up to 2,000 points. They use the time of the source, so trimming a clip does not move them.
- **Safe zones** on the preview show roughly what vertical video apps cover.

### Closer looks

Zoom in when something matters, and out again when it is over:

- **Double-click something in the preview**, or tap it twice, and the picture glides closer to it from the playhead on. Do the same again to zoom out.
- `4`, or the button with the magnifier above the preview, zooms in without pointing at anything. It works while the clip plays, too, so playing it once is often enough.
- A video that fills its frame gets a little closer, and one that is seen as a whole twice as close. **Layout** has every zoom from **All of it** to four times as close. Dragging the picture there, or `Ctrl` or `⌘` with the wheel, only changes what is seen then. What is before and after it stays.
- **Every layout has them.** With **Fit whole video**, the picture grows until it fills the frame. A **card** stays where it is, and what is in it gets closer. In a split screen, one of both views gets closer, or the only one.
- Where the crop follows somebody, closer looks at them do as well.
- The picture **glides** within half a second, or changes with a **hard cut**.
- The timeline shows what is seen when. Drag an edge to change the moment, drag a block to move both of its edges, or click it for its settings. `Delete` removes the change that you clicked. **Layout** lists the same, for everybody who prefers buttons.
- These changes belong to one clip and use the time of the source, like focus points. Trimming, splitting or copying a clip keeps them, and a highlight reel takes them along. Another shape or layout is as many times closer as this one, and so is every shape of a batch.

### Recorded screens

**Zoom in for me**, in **Layout** under **Closer looks**, looks closer where somebody writes, points or opens something, from just before that begins, and steps back while nothing happens:

- **Fit whole video** shows all of the screen in between, and a closer look can grow until it fills the frame. With **Fill frame** the picture goes to where something happens and stays there, without ever leaving room around it.
- It never gets so close that it looks blurred, and keeps what happens out from behind captions wherever that is possible.
- **ClipRune knows a recorded screen** if it was recorded right here, or if its file is called like one, such as "Screen Recording 2026-12-20" or "Screencast from 2026-12-20", also in other languages. Those are seen as a whole from the start.
- For any other video, **Layout** asks whether it is one. Choose **zoom in where something happens** to say so: all of it is seen from then on, unless you have chosen something else.
- The picture of a camera, or a film, never stands still, so nothing in it stands out. ClipRune says so and leaves it alone.
- A new recording of your screen does it from the start. If you don't want that, turn off **Zoom in where something happens** when you look at the recording. **Find clips** has the same choice for recorded screens, and **Polish** does it for clips that don't zoom yet.

These are ordinary closer looks: drag them, change them or remove them. [Views that switch by themselves](#views-that-switch-by-themselves) says more about that, and about doing it for all clips.

### Split screens

- **Room for each view:** two halves, or a wide view above or below that shows all of a screen or a game, with a face in the rest of the frame. **In a corner** lets one view fill the frame, with the other one small on top of it: choose its corner, its size, and whether it is a square or a circle.
- Drag the line between both views in the preview to give one of them more room. It snaps to the middle, and to where a whole screen fits. What is in the middle of a view stays there.
- The wide view shows the same in every shape of a batch. In a 16:9 video a whole screen leaves nothing beside it, so the other view goes to a corner by itself. Captions and titles stay clear of it where there is room.
- **Frame both views** gives each of them to one person, and all of the frame to whoever is there alone. A small camera picture shares it with the game or slides next to it, which get the wide view if there is one. Captions move to where both views meet.
- Drag a view that is not quite right, or **Aim them by hand**: then each has its own place and zoom, also with the wheel. **Swap the two views** exchanges them, together with their room.

### Both views, or only one of them

A split screen does not have to stay one. Introduce yourself alone, show both views while you explain something, and only the screen when details matter:

- Press `2` or `3` to show only one of both views from the playhead on, and `1` for both again. The buttons above the preview do the same, also while the clip plays.
- A screen alone is seen as a whole, on a blurred copy of itself where it leaves room. A camera alone fills the frame. **Layout** has **All of it**, **Fill the frame** and any zoom in between for each of them.
- A [closer look](#closer-looks) at both views is one at the screen, twice as close, while the camera stays where it is. Without a screen it is the first view, unless you double-click the other one. **A closer look at** changes that.
- They glide or cut, and are moved on the timeline, like closer looks.

### Views that switch by themselves

**Switch views for me**, in **Layout** under **Views over time**, does all of this for you:

- **A screen and a camera:** it looks closer where somebody writes, points or opens something, from just before that begins. While nothing happens on the screen and somebody talks, the camera has the frame. Whatever is new can be read first, for up to four seconds if most of the screen has changed. If the camera in the corner would cover what happens, the screen is shown without it.
- **Two people:** whoever talks for a while is seen alone, and both of them while they talk to each other.

You can go on editing while it looks at the video; a line in the clip list and in Layout says how far it is, with a button to stop it. What it makes are ordinary changes of views: drag them, change them or remove them, and one step of Undo takes all of them back.

- **Do this in all clips** leaves those alone where you changed the views yourself. For the selected clip, the button makes new changes in place of yours.
- With another layout or shape, a clip gets new changes that suit it, and so does every shape of a batch. The same goes when it gets a transcript, so that captions don't cover what happens. That ends as soon as you change one of them, or load the page again.
- A new recording of a screen and a camera does it from the start. If you don't want that, turn off **Switch between screen and camera for me** when you look at the recording. **Find clips** has the same choice for videos with a split screen, and **Polish** does it for clips that don't switch yet.

[How it decides](FACE-FRAMING.md#switching-views) is described with face framing.

### A screen and a camera

A recording of both opens as a split screen: all of the screen, and below it whoever talks, with the crop on the face. In a 16:9 video the screen fills the frame, with the camera in a corner. ClipRune switches between the two [by itself](#views-that-switch-by-themselves) if you like. Everything about split screens works here as well, and besides:

- **Swap the two views**, or choose what each of them shows, **Screen** or **Camera**. Both can show parts of the same picture.
- With **Fill frame**, choose **What fills the picture**. Add focus points to change between the two: the picture jumps then, as with two cameras in a studio. No view ever shows a piece of both. If it is the screen, [**Zoom in for me**](#recorded-screens) works as well.
- **Follow the face** aims the camera's view again. Faces on the screen, in a video call for example, do not count.

## Sound

- **Even out loudness** brings quiet and loud voices closer together, and the clip to about −14 LUFS, which is how loud platforms play. It never turns silence up into noise.
- **Background noise** turns down what sounds the same all the time: a fan, hiss, hum, a street. **Reduce** (12 dB) is hardly ever wrong. **Remove** (24 dB) is for loud noise; it may take something from music in the recording. People who talk in the background stay. Once ClipRune has listened to the video, for example because you polished a clip, it says how far the noise is below the voices. From 40 dB on it is hard to hear: publishers of audiobooks [ask for about as much](https://help.acx.com/s/article/acx-audio-submission-requirements).
- **Same sound on both sides** repairs a microphone that is only heard left or right.
- **Music** from your own files (up to 10 minutes and 60 MB each) repeats as long as the clip lasts, and gets quieter while somebody speaks. It returns only in breaks of at least 1.6 seconds, so it does not pump. Only use music that you may publish.
- [**Separate recordings**](#separate-recordings) of a better microphone, instead of what the camera has heard.
- [**Voice-over**](#voice-over) from you, over what is seen.
- [**Bleep words**](#bleep-words) that nobody should hear.
- [**Sound effects**](#sound-effects) by themselves or wherever you want them.
- Volume, and fades at the beginning and the end.

The preview plays exactly the mix that is exported. Tracks and sounds of your own are kept in a library in this browser, which **Device storage** lists. Projects only remember which ones they use, and say so when one is missing.

### Separate recordings

Cameras are far away from whoever talks. If a recorder, a phone or a wireless microphone was on as well, closer to them, its sound can take the place of the camera's.

**Choose or drop the video and the recording together.** Or add the recording later, with **Use a separate recording** in **Sound**, or by dropping it on the editor. ClipRune listens to both on your device and finds out where they go together. Nobody has to clap, and it does not matter what was switched on first.

- **One recording can belong to many videos.** It is looked for in all videos of a project, so it can have been on the whole day. A video can have several recordings, too. Where two microphones were on at the same time, both are heard.
- **Listen before you decide.** The dialog plays the new sound in step with the picture, and changes to **As it was** and back while it goes on.
- **The video's own sound** is off wherever there is a recording, and still there where there is none. **Quieter** lets a little of the room stay, and **As before** keeps all of it.
- **Later or earlier** moves the new sound by hundredths of a second. It is where the camera has heard it, and somebody who stands 30 meters away is heard there almost a tenth of a second after their lips have moved.
- **Same sound on both sides** is for microphones that are only heard left or right. ClipRune ticks it if they are.

**If it does not fit anywhere, ClipRune says so** and leaves the video alone. That happens if the recording is of something else, or if the video has no sound to compare it with. **Place it by hand** then: drag it, or type when it begins. **Look closer** shows both waves from near, and a clap that is seen and heard helps. Music that repeats itself exactly, like a loop from a computer, can be found in the wrong one of its repetitions.

**Use this sound** makes it a part of the video. The picture stays exactly as it is, and so do your clips, cuts and captions. **Undo** and **Device storage** work as with a [voice-over](#voice-over).

Recordings can be of [nearly any kind](#nearly-any-file), also WAV with 32 bits and 192 kHz, or the sound of another video. For a podcast without a video, all of this works as well.

On its own, a sound that you import is a podcast, and one that you drop on a project is music. If it was meant as the sound of the video, the message that follows takes one click to change that. Files with names that recorders give, such as `ZOOM0003.wav`, are never taken for music.

### Voice-over

**Record a voice-over**, in **Sound** or with `V`, plays the selected clip while you talk. Explain what is seen, comment on it, or say again what a bad microphone has spoiled.

- **Press Record and talk.** The clip is silent meanwhile, so that your microphone only hears you. If you wear headphones, say so, and you hear it as well. A countdown gives you time to get ready, and a script scrolls next to the picture if you have one.
- **Go on wherever you like.** Move the playhead and record another take. Drag a take to where it belongs, or delete it. If two of them talk at the same time, the newer one is heard.
- **Or use a file** with your voice, from a phone or another recorder. It begins at the playhead. You can drop it on the dialog.
- **The video's own sound** gets quieter while you talk and comes back in breaks. You decide how much of it is left. It can also stay as it was, or be silent in the whole clip.

Your voice is as loud as fits the video, and steady noise behind it is turned down. The dialog plays what the video will sound like, so listen to it first. **Add to the video** then makes your voice a part of it, and captions, cuts and exports treat it like any other sound. The picture stays exactly as it is.

What can hardly be heard anymore loses its captions. For what you have said instead, the transcript offers new ones, and listens to nothing else for them.

**Undo** brings back the video without your voice, until you close the project. Later, remove the copy of the video in **Device storage** and attach the original again. Your voice is only in the new file, and like any video, it is not part of a backup. **Save the video**, also in **Device storage**, gives it to you.

You lose nothing here either: if you close the dialog or the browser crashes, what you have said is with the [recordings that are in no project yet](#record).

### Bleep words

A beep takes the place of a word, or silence, and captions, titles and texts on the picture show stars instead: "Damn" becomes "D***", and nothing is left of a name. All of it is found in the captions, on your device.

- **Swear words** has two lists, in 14 languages: strong ones, or all of them. A word that is harmless in another language only counts where its own is spoken, so "dick" in a German video stays what it is, which is "thick". The lists have common words and only a few slurs. **Listen to a clip before you post it**, and add what is missing.
- **Names and other words** is for clients, addresses, or a competitor. A star stands for any ending, so "Acme*" finds "Acmes", too.
- **Choose words in the text** shows what is said in the clip. Press a word, or drag across a phrase. In **Tighten**, a switch above the text does the same.
- `B` bleeps the word at the playhead, or the one you have just heard while the video plays. Press it again to hear the word after all. Where nobody has written anything down, it takes four tenths of a second.
- **On the timeline**, a dark band over the waveform shows what is left out. Drag it, or its edges, if a piece of the word can still be heard.

Words that you choose by hand count in every clip that has them. Lists can be different for each clip, with the switch between **All clips** and **This clip** at the top of the tools.

Files with captions and the drafts of posts have the stars as well, unless you switch them off. The transcript itself keeps what was really said: it is only for you, and finding clips and translating work better with it.

**How exact is it?** Most transcripts say when each word is heard. Everything else, such as captions from Whisper or from a file, only says when a whole line is heard, so the time of a word is estimated and more is left out around it. With captions of up to six words, that covered 98% of the longer words in recordings of people who read sentences aloud. In a long sentence without captions of its own it was 94%, and people who talk freely are less even. The list says which times are estimates. ClipRune also listens for pauses then, because no word is said in one.

### Sound effects

**Sounds where something happens** puts them there for you, in all clips or in this one: a whoosh between moments, a swish when the view changes or a picture comes, a pop for texts and emoji, and typing for a text that types itself. Choose what should have one; ClipRune says how many there are in this clip. When several things happen at once, only the most important one is heard. Wherever a flash, fade, zoom or slide can be chosen, **With a whoosh** is right next to it.

**Add your own** from 21 sounds in three groups: some that move (whoosh, riser, drum roll, boom), some that point something out (pop, ding, camera, typing), and some that react (correct, wrong, applause, trombone). Listen to one, then add it at the playhead. Press `W` to add the last one again, also while the video plays, so you can tap along.

- Every sound is on the timeline. Drag it to another moment, or drag its end to make it shorter. The line in it is the moment it is made for, such as the loudest point of a whoosh, and it snaps to where something changes.
- Typing, the clock, crickets and the heartbeat go on for as long as you drag them.
- Each one has a volume of its own, and there is one for all of them. They are as loud as fits the voice of the recording.
- **Add it to every clip** puts it as far from the beginning of each, which is good for a sign-off.
- **Change them by hand** turns the sounds that came by themselves into ones that you can move.
- **A sound of your own** can be up to 30 seconds long. Silence at its beginning is skipped, and it gets as loud as the others.

Sounds belong to a moment of the video, like captions. Trimming or splitting a clip keeps them where they are, and a highlight reel takes along those of its moments. ClipRune makes its sounds by calculation, on your device. No recording is behind them, so nothing has to be licensed or credited.

## B-roll

**Your own pictures and videos** cover parts of a clip while its sound goes on. Choose several at once, drop them, or paste a screenshot. They start at the playhead and appear on the timeline, where they can be moved and stretched.

- **Fill** covers the frame, **Whole** shows all of it on a soft copy of itself, and **Half** shares the frame with the video. Captions then move to where the two meet. In a split screen, it takes the wide view.
- Drag the picture in the preview to choose the visible part.
- **Begins at** chooses the part of a video that is seen. When you drag its left edge on the timeline, the rest of it stays in place.
- A video goes by as fast as it was recorded, whatever your clip leaves out and however fast it plays. If it stays for longer than it lasts, it starts over. Files can have up to 1 GB.
- **Its own sound** lets you hear a video as well: the street, the machine, the person who is talking there. At 100% it is as loud as the voice of your recording, whatever it was in the file. Your video goes on under it. A small loudspeaker on the timeline tells which ones are heard. Only the first five minutes of each count, and nothing of it is transcribed.
- Everything belongs to a moment of your video. Clips that share this moment share what covers it.

Videos that you drop while this tool is open are shown over the clip. At any other time, ClipRune takes them for more of [your material](#several-videos-at-once), and the window that opens offers to show them over the clip instead.

**AI pictures:** **Plan with AI**, in **Let AI make pictures**, reads the captions of the clip and picks up to four moments of 1.5 to 5 seconds, away from the hook and the closing line. An image model draws a picture for each; the descriptions can be edited first. The default is GPT Image 2.6 Sunburst in low quality, which is the cheapest; **AI settings** has other qualities and Nano Banana 2.1. OpenRouter asks for a balance of at least $1.00 for pictures. Look at them before you publish, above all when they seem to show real places.

All pictures and videos stay in this browser and are not in backups. A project that was restored elsewhere says which ones are missing and lets you choose the files again; a video with the same name keeps its part.

## Post

The title, caption and hashtags to publish a clip with. **Draft it** uses the words of the clip and stays on the device; **Write with AI** sends its captions to your model, for one clip or for all that have none yet. A draft begins with the point, not with "So, um, honestly", and its hashtags name what the clip is about. That works best in [the languages that ClipRune knows](#find-clips). ClipRune says where the text fits: YouTube, Instagram, TikTok, LinkedIn and X.

**Cover image** makes a full HD picture of the moment at the playhead, with the title and captions if you like.

## Export

**Export clip** is for the selected one. The arrow next to it also has **Several clips or shapes** and **Only the sound**.

- **One clip:** MP4 (H.264 and AAC) or WebM, in 720p or 1080p. Your post is ready to copy next to the result, and phones can hand the video to another app.
- **Only the sound:** everything that is heard in the video, with its cuts, music and effects, as a file of its own. **MP3** plays everywhere, **M4A** is as clear at the same size, and **WAV** is for going on in another program. There is no limit but 2 GB for a file: a whole episode is fine, and the edited sound of a video can become a podcast. MP3 and M4A files carry the title of the clip, your name or @handle, your cover art, and the [chapters](#chapters). Every browser needs the converter (31 MB, once) for MP3. Search for “mp3” in the command menu to get there directly.
- **Several clips or shapes:** up to 50 clips, each in the shape it was edited in and in up to three more, and in every [language](#other-languages) of the project. A shape changes only what would look wrong: text gets smaller in wide frames, cards and sound waves look for a new place, titles make room for a logo, and a crop that follows faces is aimed again.
- **Save into a folder** writes each video to the disk as soon as it is ready. It needs Chrome or Edge on a computer. No file is ever replaced, and a batch that was cancelled goes on where it stopped.
- **Download as ZIP** has the videos or sounds, captions, posts, the chapters of long clips and a manifest, up to 2 GB.
- **If something looks wrong**, change the **Export method** there. Automatic encodes frame by frame, usually faster than the clip plays. **Compatibility recording** plays the clip in real time and records it; use it if a source makes trouble. It waits while its tab is hidden.
- **Meanwhile, use other tabs.** The title of the tab shows how far the work is. Press **Notify me at the end** once, and a notification tells you when a video, captions or clips are ready. On a phone, stay in the browser.

An export uses the state from the moment it started, whatever you go on editing. An export that has not started always shows the newest state. ClipRune remembers which formats and resolution you like.

## Timeline and keyboard

The timeline has chapters, pictures from the video, the waveform, captions, your texts and pictures, what is seen when, and all clips. The waveform of a video of up to half an hour comes by itself; for a longer one, or on a slow computer, there is a button. Scroll with `Ctrl` or `⌘` to zoom, with Shift to move along. Edges, texts and pictures snap to words, captions and other cuts. With a mouse, a card shows the moment under the pointer and what is said there.

`Space` plays, `J` `K` `L` and the arrows move, `,` and `.` go by single frames, `I` and `O` set the start and the end of a clip, `S` splits, `D` copies, `C` begins a chapter, `T` adds a text, `V` records a voice-over, `B` bleeps a word, `[` and `]` change the clip, and `E` exports. `4` zooms in from the playhead on, and out again; in a split screen, `1` to `3` choose its views. Press `?` for all of them, or `Ctrl` or `⌘` with `K` to find any tool, clip or caption by name.

## Long videos and links

- Videos may be up to **8 GB**, transcriptions up to **4 hours**. Long videos are read piece by piece. Saving a very large one in the browser can fail for lack of space; the editor then goes on working and asks you to download a backup.
- **Paste a link**, in **New project**, downloads a video or sound file (such as `.mp4`, `.webm` or `.mp3`) up to 2 GB. Its host must allow downloads from other sites (CORS). YouTube, TikTok and similar links are web pages and are refused with an explanation: save the file yourself and import it. For your own YouTube videos, YouTube Studio has a download button that keeps more quality.
- **Page links** can go through a **download service that you run yourself**. Add its address in **AI settings** under _Video download service_ (https, or http on this computer). ClipRune asks it `GET <service>?url=<link>` and accepts the video itself or JSON `{"url": "https://host/file.mp4"}` that points to a file. A `Content-Disposition` file name becomes the name of the project. The service must allow requests from browsers (CORS). ClipRune ships no downloader and cannot vouch for what a service does. Only use videos that you own or may use; downloading from a site can break its terms.

## Install it, and work offline

ClipRune stays on your device after the first visit. It opens without a connection, with all your projects.

- **Use it offline**, or **Install or use offline**, in **Menu** shows what works without a connection.
- **Get everything ready** brings the converter for MP4, MP3 and files that your browser cannot read, what finds faces, and the speech model for your language: about 500 MB with Cohere Transcribe, or 100 MB with Whisper Tiny. Otherwise each of them comes with its first use and stays from then on. The same place removes them again.
- **Install app** is in the same menu when the browser offers it. In others, look for “Install” or “Add to Home Screen” in the menu, or in the share menu of an iPhone or iPad.
- An installed ClipRune can be chosen to open video and sound files, and takes those that another app shares with it. They go straight to the studio and not to a server. Which of this works depends on the browser and the system; Chrome and Edge do the most.
- AI models that use your key and link imports always need a connection. ClipRune says so when there is none, and loses nothing.

With a connection, the newest version opens. If its server does not answer within four seconds, the one on your device does.

## Projects and backups

Projects are saved in the browser with every change, and open again after a reload. If the same project is open in two tabs, the second one to save is told, and nothing is overwritten; it can keep a backup of its edits before it loads the newer version.

**Download a backup**, in **Menu**, saves the project as one file with captions, clips, styles, posts and AI history, but without the video, what you put over it, music and your API key. To open it on another device, drop it there or choose **Open project file** in **New project**, and attach the original video. A project can hold 20,000,000 bytes; near that, download the results you want to keep and delete old AI history.
