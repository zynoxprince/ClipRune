# Editing tools

Tools added on top of clip finding and captions. Each works on the selected clip unless noted.

## Tighten: filler words and pauses

Open the **Tighten** tab. It needs word-level timing, which comes from cloud transcription with Scribe v2 or Gemini 3.5 Transcribe (on-device Whisper only times whole sentences).

- **Remove filler words** cuts "um", "uh", "er", "hmm" and similar hesitations, together with the silence around them. Real words such as "like" are never touched.
- **Shorten long pauses** cuts gaps longer than a chosen threshold, leaving a short natural breath, and trims dead air at the clip's edges.
- Cuts sit between words, so speech is not clipped. Each cut can be restored individually; restoring one switches the clip to manual mode.
- Cuts are stored in source time. Preview jumps over them and captions, framing and B-roll stay in sync. Moving the clip's edges recomputes the automatic cuts.
- Export encodes each kept range with the normal encoder and joins the parts without re-encoding. Compatibility recording skips cut ranges while it plays in real time.

## Captions that pop

In **Captions**, **Make captions pop** adds:

- **Highlight key words**: each caption's most important word is coloured with your accent. **Quick pick** runs on your device (numbers, strong claims, rare words); **Pick with AI** asks your chosen OpenRouter model and validates that every highlighted word really occurs in the caption.
- **Add emoji**: at most one matching emoji every few captions, with a small pop-in.
- Two new styles: **Impact** (all caps, heavy outline) and **Word pop** (one large word at a time).
- When a transcript came from cloud transcription, **Word highlight** and **Word pop** use the real timing of each word. Edited or imported captions use an even split.

Highlights are stored per caption and matched by word text, so editing a caption never leaves a stale highlight on the wrong word.

## Long videos and link import

- **Cloud transcription** (Scribe v2 or Gemini 3.5 Transcribe) accepts sources up to **4 hours** and **8 GB**. Audio is decoded incrementally (timing-corrected AAC from MP4, or any codec the browser can decode), cut into two-minute windows at quiet moments, and sent three at a time with retries. Peak JavaScript memory stayed under about 75 MB for a 24-minute video. On-device Whisper keeps its 20 minute / 100 MiB limit.
- Cost scales with audio length; each window is billed by your OpenRouter account.
- Importing and attaching videos accepts files up to **8 GB**. The video is read lazily, but saving it in browser storage can fail for very large files; the editor then keeps working and asks you to back up.
- Sources over 500 MiB export without the corrected-timing native AAC path.
- **Import link** downloads a direct video file (`.mp4`, `.mov`, `.webm`) up to 2 GB. The host must allow downloads from other sites (CORS). YouTube, TikTok and similar links are web pages and are refused with an explanation; save the file yourself and upload it.
- **Page links such as YouTube** can be imported through a **download service that you run yourself**. Add its address under _Video download service_ in AI settings (https, or http on this computer). ClipRune then asks it `GET <service>?url=<link>` and accepts either the video itself or JSON `{"url": "https://host/file.mp4"}` pointing at a direct file; a `Content-Disposition` filename names the project. The service must allow browser requests (CORS). ClipRune ships no downloader and cannot vouch for what a service does. Use only videos you own or have permission to use; downloading from a site can break its terms. For your own YouTube uploads, YouTube Studio's Download button is the official route and keeps the original quality.

## Speaker-aware framing

See [Face framing](FACE-FRAMING.md#following-the-active-speaker). Speaker tags (S1, S2) appear in the transcript when the cloud model labels voices.

## AI B-roll

In the **B-roll** tab, **Plan with AI** reads the clip's captions and picks up to four moments (1.5 to 5 seconds, away from the hook and the closing line) where something concrete is described. An image model on OpenRouter then generates a vertical picture for each through the `/images` endpoint. The default is `openai/gpt-image-2.6-sunburst` at **low** quality (cheapest and fastest); in **AI settings** you can raise the quality to medium or high, or switch to `google/gemini-nano-banana-2.1` (Nano Banana 2.1, which has no quality setting). The picture is shown over the video with soft fades and a slow push-in while the audio continues.

- Prompts are editable; **Regenerate**, **Remove** and **Generate missing** work per cutaway.
- Pictures are cached in this browser (separate from project data) and are not in backups. The prompts are, so a restored project can regenerate them.
- OpenRouter requires at least $1.00 of balance for image output. Image generation is billed to your account.
- Generated images are AI output. Check them before publishing, especially for claims about real places or people.
