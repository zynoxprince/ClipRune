import { pipeline, env } from "@huggingface/transformers";
import {
  SPEECH_SAMPLE_RATE,
  speechAudioChunks,
  speechAudioWindows,
  speechWindowCount,
  transcribeSpeechWindows,
} from "../lib/speech-windowing";
import { MAX_AUDIO_PREPARATION_SECONDS } from "../lib/audio-preparation";

env.allowLocalModels = false;
let transcriber:
  | Awaited<ReturnType<typeof pipeline<"automatic-speech-recognition">>>
  | undefined;
let busy = false;
self.onmessage = async (
  event: MessageEvent<{ audio: Float32Array; language: string }>,
) => {
  // The owning editor creates one worker per job and terminates it on cancel.
  // Ignore duplicate requests rather than overlapping model initialization/run.
  if (busy) return;
  busy = true;
  try {
    const { audio, language } = event.data;
    if (!(audio instanceof Float32Array) || !audio.length)
      throw new Error("This source has no readable audio samples.");
    if (audio.length > MAX_AUDIO_PREPARATION_SECONDS * SPEECH_SAMPLE_RATE)
      throw new Error(
        "Local transcription supports sources up to 20 minutes. Import captions for a longer recording.",
      );
    if (typeof language !== "string" || !language.trim())
      throw new Error("Choose a spoken language before transcribing.");
    if (!transcriber)
      transcriber = await pipeline(
        "automatic-speech-recognition",
        "onnx-community/whisper-tiny",
        {
          dtype: "q8",
          device: "wasm",
          progress_callback: (progress) =>
            self.postMessage({ type: "progress", progress }),
        },
      );
    const { model, processor, tokenizer } = transcriber;
    if (
      !model ||
      !processor ||
      !tokenizer ||
      !("timestamp_begin" in tokenizer) ||
      typeof tokenizer.timestamp_begin !== "number"
    )
      throw new Error("The speech model did not load the expected components.");
    const total = speechWindowCount(audio.length);
    self.postMessage({
      type: "status",
      message: `Transcribing audio on your device… window 1 of ${total}`,
    });
    const output = await transcribeSpeechWindows(
      speechAudioWindows(speechAudioChunks(audio)),
      {
        model,
        processor,
        tokenizer: {
          timestamp_begin: tokenizer.timestamp_begin,
          all_special_ids: tokenizer.all_special_ids,
          decode: (tokens) => tokenizer.decode(tokens),
        },
      },
      {
        language,
        onWindow: (completed) =>
          self.postMessage({
            type: "status",
            message:
              completed < total
                ? `Transcribing audio on your device… window ${completed + 1} of ${total}`
                : "Finishing transcript…",
          }),
      },
    );
    self.postMessage({ type: "complete", output });
  } catch (error) {
    self.postMessage({
      type: "error",
      message: error instanceof Error ? error.message : "Transcription failed.",
    });
  } finally {
    busy = false;
  }
};
