import { pipeline, env } from "@huggingface/transformers";
import {
  SPEECH_SAMPLE_RATE,
  speechAudioChunks,
  speechAudioWindows,
  speechWindowCount,
  transcribeSpeechWindows,
} from "../lib/speech-windowing";
import {
  MAX_AUDIO_PREPARATION_BYTES,
  MAX_AUDIO_PREPARATION_SECONDS,
} from "../lib/audio-preparation";
import type {
  TranscriptionRequest,
  TranscriptionResponse,
} from "../lib/transcription-protocol";

env.allowLocalModels = false;
let transcriber:
  | Awaited<ReturnType<typeof pipeline<"automatic-speech-recognition">>>
  | undefined;
let busy = false;
let fallbackJobId: string | undefined;
self.onmessage = async (event: MessageEvent<TranscriptionRequest>) => {
  // The owning editor creates one worker per job and terminates it on cancel.
  // Ignore duplicate requests rather than overlapping model initialization/run.
  if (busy) return;
  const request = event.data;
  if (!request || typeof request.jobId !== "string" || !request.jobId) return;
  const { jobId, language } = request;
  const post = (message: TranscriptionResponse) => self.postMessage(message);
  if (fallbackJobId && fallbackJobId !== jobId) return;
  busy = true;
  try {
    if (typeof language !== "string" || !language.trim())
      throw new Error("Choose a spoken language before transcribing.");
    if (request.type === "transcribe-source") {
      if (fallbackJobId === jobId) return;
      if (!(request.source instanceof Blob) || !request.source.size)
        throw new Error("This source has no readable audio.");
      if (request.source.size > MAX_AUDIO_PREPARATION_BYTES)
        throw new Error("Local transcription supports files up to 100 MiB.");
      if (!Number.isFinite(request.duration) || request.duration <= 0)
        throw new Error("This source has no readable audio duration.");
      if (request.duration > MAX_AUDIO_PREPARATION_SECONDS)
        throw new Error(
          "Local transcription supports sources up to 20 minutes.",
        );
      // The source protocol is established separately from incremental decode.
      // Request the existing bounded compatibility path before loading a model.
      fallbackJobId = jobId;
      post({
        type: "needs-audio",
        jobId,
        reason: "Use browser audio preparation.",
      });
      return;
    }
    if (request.type !== "transcribe-audio")
      throw new Error("Unsupported transcription request.");
    fallbackJobId = undefined;
    const { audio } = request;
    if (!(audio instanceof Float32Array) || !audio.length)
      throw new Error("This source has no readable audio samples.");
    if (audio.length > MAX_AUDIO_PREPARATION_SECONDS * SPEECH_SAMPLE_RATE)
      throw new Error(
        "Local transcription supports sources up to 20 minutes. Import captions for a longer recording.",
      );
    if (!transcriber)
      transcriber = await pipeline(
        "automatic-speech-recognition",
        "onnx-community/whisper-tiny",
        {
          dtype: "q8",
          device: "wasm",
          progress_callback: (progress) =>
            post({ type: "progress", jobId, progress }),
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
    post({
      type: "status",
      jobId,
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
          post({
            type: "status",
            jobId,
            message:
              completed < total
                ? `Transcribing audio on your device… window ${completed + 1} of ${total}`
                : "Finishing transcript…",
          }),
      },
    );
    post({ type: "complete", jobId, output });
  } catch (error) {
    post({
      type: "error",
      jobId,
      message: error instanceof Error ? error.message : "Transcription failed.",
    });
  } finally {
    busy = false;
  }
};
