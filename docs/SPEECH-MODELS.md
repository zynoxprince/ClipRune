# Speech models

ClipRune can transcribe on the device or in the cloud. Both read the sound straight from the video, up to 4 hours and 8 GB.

| Model                                                         | Runs          | Times     | Tells speakers apart | Costs                  |
| ------------------------------------------------------------- | ------------- | --------- | -------------------- | ---------------------- |
| Whisper Tiny                                                  | On the device | Sentences | No                   | Nothing; 44 MB once    |
| Whisper Base                                                  | On the device | Sentences | No                   | Nothing; 80 MB once    |
| ElevenLabs Scribe v2 (`elevenlabs/scribe-v2`)                 | OpenRouter    | Words     | Yes                  | By length of the audio |
| Google Gemini 3.5 Transcribe (`google/gemini-3.5-transcribe`) | OpenRouter    | Words     | Yes, up to eight     | By length of the audio |

**Which one?** With an OpenRouter key, Scribe v2 is the default. Gemini is good when several languages are spoken. The timing of words makes word by word captions exact and lets ClipRune cut single words and "um"s. Without a key, or when the sound must not leave the device, use Whisper: Tiny is quicker, Base recognizes some recordings better and needs about twice the time and more memory.

All of them make mistakes. Whisper in particular can invent words over silence, music or noise, so read captions before you publish them.

## On the device

Whisper runs on the processor in a worker of the browser, one 30-second window at a time. It uses up to four cores if the page is isolated from others (the headers in `next.config.ts` see to that) and one otherwise. The speech engine (14 MB) comes with the app; the models come from Hugging Face the first time:

| Model        | Snapshot                                                                                                        |
| ------------ | --------------------------------------------------------------------------------------------------------------- |
| Whisper Tiny | [`ff417702…`](https://huggingface.co/onnx-community/whisper-tiny/tree/ff4177021cc41f7db950912b73ea4fdf7d01d8e7) |
| Whisper Base | [`1846881b…`](https://huggingface.co/onnx-community/whisper-base/tree/1846881b6b3a3024392c1eea3ad983695bc23925) |

Browsers without a streaming audio decoder have to decode all of the sound at once. There, the limit is 20 minutes and 100 MiB, and ClipRune says so.

## In the cloud

The browser decodes the video, cuts the sound into windows of about two minutes at quiet moments, and sends them to OpenRouter as 16 kHz mono WAV, three at a time and with retries. Only the sound is sent, never the picture. Silent windows are left out. If a window fails for good, everything before it can still be used.

Every answer numbers its speakers anew. So that somebody keeps one number, the browser compares what the voices of a window sound like on average with those before it (`src/lib/voices.ts`: the usual cepstral statistics, taken from moments in which one person talks alone). It decides nothing from less than a second and a half of speech. These numbers are compared within one transcription, in memory, and are gone afterwards: they are not stored, not sent, and cannot tell who somebody is. They are also not good enough to tell people apart that no model has told apart before, so on-device transcripts have no speakers.

Tried with excerpts of five real meetings, it found the right people again in four. In the fifth, where people often said only a word or two, some of these short remarks went to somebody else, and one person got a second number. Joining them takes one press.

## Names that no model knows

With a script, captions are written like it wherever somebody follows it. This happens after the model has answered, in the browser (`follow-script.ts`, `word-likeness.ts`, `script-captions.ts`), so it works with every model and with imported captions, and the script is never sent.

1. **Finding the way.** Words that are the same in both show where somebody is in the script. Rare words say more than common ones. Going on somewhere else costs something, so that remarks, repeated sentences and other orders are possible.
2. **Comparing what is in between.** Letters become sounds, roughly: "ph" is "f", vowels count half. Up to four words that were heard can be one that is written, and the other way round. From a likeness of 0.82 on they are the same word, names from 0.66 or 0.74 on, as names are mostly misheard and other words mostly not.
3. **Leaving the meaning alone.** Numbers, negations, days, months and opposites such as "import" and "export" are never taken for each other, however alike they sound.

What sounds different is offered, and never changed without being asked. In lists of typical mistakes that were made for this, it takes 85 of 88 misheard names for what they are, 64 of 81 other misheard words, and 14 of 109 words that were deliberately changed. How well this fits what a certain model makes of a certain voice was not measured.

A script of an hour is compared in 0.4 seconds, one of four hours in about a second.

### A list of names

Without a script there is nothing around a name to go by. So `names.ts` looks at every one to four words in a row, and compares how they sound with each name. This is where ordinary words get in the way: "nation" sounds like Notion, "button" like Python, "with" like Vite.

- **Sure** is what has the same letters ("clip rune"), or several words that sound at least 0.9 alike and have no everyday word among them ("cooper netties"). Only that is changed without being asked.
- **A question** is everything from 0.74 to 0.86 on, depending on how long it is, how many words it has, and whether the model has written it with a capital like a name. A single word is always a question, as Steven is not Stephen. Names with little to hear, such as Vite or Zoom, are only looked for where there is a name already.
- **Remembered** is what somebody has answered. A spelling that was confirmed is sure from then on, however it sounds ("win" for Nguyen), unless it is an ordinary word. Then new captions ask again, with the answer ticked.
- Capitals say nothing in German, where every noun has one, or in captions that have them everywhere. This is noticed by how many of the different words have one.

With 81 names of products and people, and with how often the 60,000 most frequent English words and their pairs are said, one name leads to 0.2 questions in an hour of speech on average, and to one wrong change without a question in about 2,000 hours. Of 88 ways to mishear these names it finds 68, and is sure about 30 of them. The names and the mistakes are lists that were made for this; no speech model was measured.

Twenty names take 0.4 seconds for an hour of speech. The names stay in the browser's storage and are never sent, not even to a cloud model that would take a list of terms.

## Selection and recovery

The editor keeps language and model choices in the current tab. Starting transcription captures both once. Closing and reopening the transcript dialog shows the active choices; controls are disabled while that job runs. Compatibility audio preparation retains the same selection.

Progress and cancellation remain available on both transcript tabs and in the editor after closing the dialog, with the time that is left for long videos. Stopping early keeps what is there: captions that reach at least a minute can be used as they are. A failure remains visible until dismissed, retried, resolved by importing captions, or cleared by a source/editor change. A delayed error from an old worker cannot replace the current job's state. If captions change while recognition runs, completed speech is downloaded as SRT instead of overwriting the newer edits.

## Loading and reproducibility

`src/lib/speech-models.ts` is the fixed allowlist of model IDs, repositories, revisions, and required asset sizes. Arbitrary model names and URLs are rejected before decoding or downloading. Each job owns a worker, so model allocations cannot survive into a different job through a shared model instance.

Transformers.js 4.3.0 public model, processor, and tokenizer loaders receive the selected immutable revision. Its public remote-path template is also fixed within the dedicated worker: some SDK metadata probes do not forward the loader's revision option. Network verification checks every Hugging Face request, including those probes, for the selected repository and SHA. Browser cache keys therefore include the pinned snapshot. A future model update can require a fresh download even if an older snapshot is cached.

A model can also be brought before it is needed: the worker answers `load-model` with `model-ready` once everything is in the browser's cache (`speech-model-store.ts`). [Working offline](EDITING-TOOLS.md#install-it-and-work-offline) uses this.

The existing overlapping-window processor and attributed token merger are shared by both models. Changing the model does not alter source-time decoding, clip limits, or caption insertion safeguards.

Leading windows containing only exact digital zero are skipped before feature extraction and inference, while still advancing progress and the original source timeline. Once any nonzero sample appears, all subsequent windows use the normal model path, including later silence. There is no loudness threshold: even an arbitrarily quiet nonzero sample keeps inference enabled. This avoids invented captions for completely zero-valued recordings; it is not voice activity detection and does not prevent hallucinations over background noise. Model files still load before processing.

## Evidence and limits

Matched scratch comparisons used one public-domain JFK recording, its delayed version, five repetitions totaling 55 seconds, and an all-zero control. Both models recognized the single recording correctly. Base handled the repeated recording better in this particular test. Browser WASM and native Node execution produced different Tiny errors; these backend differences are a reason to verify the actual browser flow.

In a fresh-browser, single-thread WASM comparison, mean warm inference for the 55-second repeated input was about 10.45 seconds for Tiny and 20.38 seconds for Base. These measurements exclude model loading and source decoding. They are not a broad accuracy study, multilingual benchmark, or prediction for another device. Both unguarded models emitted the word “you” for the all-zero control; Base is not a silence detector or a timing repair.

The exact-zero guard was then checked with real native AAC decoding and both models. A 55-second silence file decoded to 880,000 exact-zero samples, returned no text or segments, and made no feature or inference calls. In a 66-second fixture with speech delayed to roughly 55 seconds, two leading windows were skipped and the remaining output exactly matched an independently run copy of the captured final PCM window with its source-time offset restored. The models still assigned coarse segment timing around leading silence, identically in that control. Skipping arbitrary later zero windows was rejected because pending overlap tokens can merge repeated phrases across long silent gaps.

Real native app checks also verify each model's captions reach the editor, with one waveform before completion and no fallback. See [the verification script](TRANSCRIPTION-VERIFICATION.md) for source, cache, reporting, and timing details:

```sh
node scripts/verify-transcription.mjs \
  --source=/absolute/path/to/english-speech.mp4 \
  --model=base \
  --require-native=true
```

The models are downloaded from the ONNX community conversions. Original OpenAI Whisper and OpenAI Hugging Face distribution notices are retained separately from the Transformers.js software license; see [third-party notices](../public/licenses/NOTICE.txt). Model weights and test recordings are not committed to the source repository.
